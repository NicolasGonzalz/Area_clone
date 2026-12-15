// Moteur d'exécution (#34, #105, #106) : exécute le workflow d'un job pris dans la file.
//
// Parcours : nœuds par `position`. Le déclencheur fournit `trigger` (le payload du job). Chaque réaction reçoit
// sa config avec les `{{ }}` résolus, revalidée par le schéma du nœud, puis est appelée via callService (10 s).
// La condition choisit une branche ; seuls les nœuds de cette branche sont exécutés ensuite. Le run s'arrête à
// la première étape en échec. Chaque nœud exécuté écrit une ligne `run_steps`, dans l'ordre d'exécution.
// Le run est clos dans la même transaction que le job (closeInTransaction, voir src/worker/jobs.ts).
//
// Reprise (ENG-RETRY, doc/eng-retry.md) : un job réessayé (échec passager, worker tué) ou rejoué depuis la dead letter
// reprend SON run, resté ouvert. Les étapes déjà réussies ne sont pas réexécutées : leurs sorties enregistrées sont
// réutilisées. Une réaction qui a eu son effet ne l'a donc pas une seconde fois. Il reste une fenêtre : le service a
// agi, mais le worker meurt avant d'enregistrer l'étape. Pour elle, chaque appel reçoit une clé d'idempotence stable
// (`idempotencyKey`, la même à chaque tentative), que le service transmet au tiers quand il le peut (nonce Discord).
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import type { Transaction } from "../db/executor.js";
import { jobs, runs, runSteps, workflowNodes, workflows } from "../db/schema.js";
import { callService } from "../services/call.js";
import type { NodeOutput, Reaction, Service } from "../services/types.js";
import { noUserCredentials, type CredentialsLookup } from "./credentials.js";
import { storable } from "../shared/text.js";
import { JobError, toStoredError } from "../worker/errors.js";
import { extendLock, sameClaim, type ClaimedJob, type JobHandler, type JobResult } from "../worker/jobs.js";
import { evaluateCondition } from "./condition.js";
import { resolveConfig, type RunValues } from "../workflows/references.js";

export type EngineOptions = {
  /** Services disponibles : le registre en production, le service de test dans les tests. */
  registry: readonly Service[];
  /**
   * Identifiants de l'utilisateur pour un service. Le worker branche connectionCredentials (jeton déchiffré) ;
   * par défaut noUserCredentials, qui suffit aux services à clé globale (src/engine/credentials.ts).
   */
  credentialsFor?: CredentialsLookup;
  /**
   * Vérifications propres à un service, avant chaque appel : lever une JobError refuse l'appel.
   * Le worker y branche la vérification « ce salon Discord est sur le serveur de l'utilisateur » (#128,
   * src/engine/authorize.ts).
   */
  authorize?: (check: NodeCheck) => Promise<void>;
  /** Délai de chaque appel à un service (10 s par défaut). */
  timeoutMs?: number;
};

export type NodeCheck = { userId: string; service: string; type: string; config: unknown };

type Step = {
  nodeId: string | null;
  nodeKey: string;
  service: string | null;
  type: string | null;
  input: unknown;
  startedAt: Date;
} & ({ status: "success"; output: unknown } | { status: "failed"; error: string });

const isSimpleValue = (item: unknown) =>
  typeof item === "string" || typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item));

/**
 * Une sortie de service doit être un objet de valeurs simples (texte, nombre, booléen) : c'est ce que lisent
 * les `{{ }}`. Les textes sont rendus stockables (NUL, UTF-16 isolé) : ce qui suit les reçoit déjà propres.
 */
function asNodeOutput(value: unknown): NodeOutput {
  const valid = value !== null && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(isSimpleValue);
  if (!valid) throw new JobError("invalid_output");
  return storable(value) as NodeOutput;
}

/** Le payload du job (sorties du déclencheur) : seules ses valeurs simples sont lisibles par les `{{ }}`. */
function triggerValues(payload: unknown): NodeOutput {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return {};
  return storable(Object.fromEntries(Object.entries(payload).filter(([, item]) => isSimpleValue(item)))) as NodeOutput;
}

export function createJobHandler(options: EngineOptions): JobHandler {
  const { registry, credentialsFor = noUserCredentials, authorize, timeoutMs } = options;

  function findReaction(serviceId: string | null, type: string | null): { service: Service; reaction: Reaction } {
    const service = registry.find((s) => s.id === serviceId);
    const reaction = service?.reactions.find((r) => r.type === type);
    if (!service || !reaction) throw new JobError("unknown_node");
    return { service, reaction };
  }

  return async function runJob(job: ClaimedJob): Promise<JobResult> {
    const [workflow] = await db
      .select({ userId: workflows.userId, enabled: workflows.enabled })
      .from(workflows)
      .where(eq(workflows.id, job.workflowId));
    if (!workflow) throw new JobError("workflow_not_found");
    // Désactivé entre la détection et l'exécution : le job n'est pas exécuté, et aucun run n'est créé.
    if (!workflow.enabled) throw new JobError("workflow_disabled");

    const nodes = await db.select().from(workflowNodes)
      .where(eq(workflowNodes.workflowId, job.workflowId))
      .orderBy(asc(workflowNodes.position));

    // Une tentative précédente de ce job a laissé son run ouvert : on le reprend, sinon on en crée un.
    const [previous] = await db.select({ id: runs.id }).from(runs)
      .where(and(eq(runs.jobId, job.id), eq(runs.status, "running")))
      .orderBy(desc(runs.startedAt))
      .limit(1);
    const runId = previous?.id ?? (await db.insert(runs)
      .values({ workflowId: job.workflowId, jobId: job.id, status: "running" })
      .returning({ id: runs.id }))[0]!.id;

    // Étapes déjà réussies de ce run (clé du nœud -> service, type, sortie) : elles ne sont pas réexécutées.
    const doneSteps = new Map<string, { service: string | null; type: string | null; output: unknown }>();
    let position = 0;
    if (previous) {
      const steps = await db.select({
        nodeKey: runSteps.nodeKey, status: runSteps.status, service: runSteps.service, type: runSteps.type,
        output: runSteps.output, position: runSteps.position,
      }).from(runSteps).where(eq(runSteps.runId, runId)).orderBy(asc(runSteps.position));
      for (const step of steps) if (step.status === "success") doneSteps.set(step.nodeKey, step);
      position = steps.at(-1)?.position ?? 0; // les étapes de cette tentative s'ajoutent à la suite
    }
    /**
     * La sortie enregistrée de ce nœud, s'il a déjà réussi dans ce run ET qu'il est toujours le même nœud (même
     * service, même type ; une condition a une branche valide). Un workflow modifié avant un rejeu (une condition
     * devenue réaction sous la même clé…) fait réexécuter le nœud au lieu de réutiliser une sortie qui ne lui va plus.
     */
    const reusableOutput = (node: (typeof nodes)[number]): unknown => {
      const done = doneSteps.get(node.key);
      if (!done || done.service !== node.service || done.type !== node.type) return undefined;
      if (node.kind !== "condition") return done.output ?? undefined;
      const branch = (done.output as { branch?: unknown } | null)?.branch;
      return branch === "then" || branch === "else" ? done.output : undefined;
    };

    /**
     * Écrit l'étape, seulement si cette prise du job est toujours la bonne (ligne du job verrouillée le temps de
     * l'écriture). Un worker qui a perdu le job (bail expiré, job repris ailleurs) n'écrit plus rien : sinon il
     * écrirait dans un run qu'une autre tentative est en train de reprendre.
     */
    async function record(step: Step) {
      position += 1;
      await db.transaction(async (tx) => {
        const [mine] = await tx.select({ id: jobs.id }).from(jobs).where(sameClaim(job)).for("update");
        if (!mine) throw new JobError("interrupted");
        await insertStep(tx, step);
      });
    }

    async function insertStep(tx: Transaction, step: Step) {
      await tx.insert(runSteps).values({
        runId,
        // Le nœud a pu être supprimé pendant le run (workflow désactivé puis modifié) : l'étape est gardée,
        // sans lien vers lui, plutôt que perdue sur la clé étrangère.
        nodeId: step.nodeId === null ? null : sql`(SELECT id FROM workflow_nodes WHERE id = ${step.nodeId})`,
        nodeKey: step.nodeKey,
        service: step.service,
        type: step.type,
        position,
        status: step.status,
        input: storable(step.input),
        output: step.status === "success" ? storable(step.output) : null,
        error: step.status === "failed" ? step.error : null,
        startedAt: step.startedAt,
        finishedAt: new Date(),
      });
    }

    const closeRun = (status: "success" | "failed") => async (tx: Transaction) => {
      await tx.update(runs).set({ status, finishedAt: sql`now()` }).where(eq(runs.id, runId));
    };
    const failRun = (error: string): JobResult => ({ outcome: { status: "failed", error }, closeInTransaction: closeRun("failed") });

    const values: RunValues = new Map([["trigger", triggerValues(job.payload)]]);
    let chosenBranch: "then" | "else" | undefined;

    for (const node of nodes) {
      if (node.kind === "trigger") continue;
      // Une réaction de branche ne s'exécute que si la condition a choisi sa branche.
      if (node.kind === "reaction" && node.branch !== null && node.branch !== chosenBranch) continue;
      // Déjà réussie lors d'une tentative précédente : sa sortie est réutilisée, le service n'est pas rappelé.
      const reused = reusableOutput(node);
      if (reused !== undefined) {
        if (node.kind === "condition") chosenBranch = (reused as { branch: "then" | "else" }).branch;
        else values.set(node.key, reused as NodeOutput);
        continue;
      }
      // Bail renouvelé avant chaque nœud. S'il ne l'est pas, le job a été marqué interrompu ou repris :
      // on s'arrête sans appeler d'autre service (finishJob ne touchera plus ni le job ni le run).
      if (!(await extendLock(job))) throw new JobError("interrupted");

      const startedAt = new Date();
      const base = { nodeId: node.id, nodeKey: node.key, service: node.service, type: node.type, startedAt };
      let step: Step;

      if (node.kind === "condition") {
        try {
          const result = evaluateCondition(node.config, values);
          chosenBranch = result.branch;
          step = { ...base, input: node.config, status: "success", output: { branch: result.branch, value: result.actual } };
        } catch (error) {
          step = { ...base, input: node.config, status: "failed", error: toStoredError(error) };
        }
      } else {
        let input: unknown = node.config;
        try {
          const { service, reaction } = findReaction(node.service, node.type);
          input = resolveConfig(node.config, values);
          // Revalidée après résolution : une valeur insérée par `{{ }}` doit respecter le schéma du nœud.
          const parsed = reaction.params.safeParse(input);
          if (!parsed.success) throw new JobError("invalid_config");
          const config = parsed.data;
          await authorize?.({ userId: workflow.userId, service: service.id, type: reaction.type, config });
          const credentials = await credentialsFor(workflow.userId, service);
          // Même clé à chaque tentative de ce nœud dans ce run : le tiers peut reconnaître un appel déjà fait.
          const idempotencyKey = `${runId}:${node.key}`;
          const output = asNodeOutput(await callService(
            (signal) => reaction.execute(config, { credentials, signal, idempotencyKey }), { timeoutMs },
          ));
          values.set(node.key, output);
          step = { ...base, input, status: "success", output };
        } catch (error) {
          step = { ...base, input, status: "failed", error: toStoredError(error) };
        }
      }

      // Hors du try : une erreur de la base en écrivant l'étape n'est pas maquillée en échec de l'étape.
      // Elle remonte, et finishJob clôt le job et le run en échec (database_error).
      await record(step);
      if (step.status === "failed") return failRun(step.error);
    }

    return { outcome: { status: "done" }, closeInTransaction: closeRun("success") };
  };
}
