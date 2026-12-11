// Moteur d'exécution (#34, #105, #106) : exécute le workflow d'un job pris dans la file.
//
// Parcours : nœuds par `position`. Le déclencheur fournit `trigger` (le payload du job). Chaque réaction reçoit
// sa config avec les `{{ }}` résolus, revalidée par le schéma du nœud, puis est appelée via callService (10 s).
// La condition choisit une branche ; seuls les nœuds de cette branche sont exécutés ensuite. Le run s'arrête à
// la première étape en échec. Chaque nœud exécuté écrit une ligne `run_steps`, dans l'ordre d'exécution.
// Le run est clos dans la même transaction que le job (closeInTransaction, voir src/worker/jobs.ts).
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import type { Transaction } from "../db/executor.js";
import { runs, runSteps, serviceConnections, workflowNodes, workflows } from "../db/schema.js";
import { callService } from "../services/call.js";
import type { Credentials, NodeOutput, Reaction, Service } from "../services/types.js";
import { storable } from "../shared/text.js";
import { JobError, toStoredError } from "../worker/errors.js";
import { extendLock, type ClaimedJob, type JobHandler, type JobResult } from "../worker/jobs.js";
import { evaluateCondition } from "./condition.js";
import { resolveConfig, type RunValues } from "../workflows/references.js";

export type EngineOptions = {
  /** Services disponibles : le registre en production, le service de test dans les tests. */
  registry: readonly Service[];
  /** Identifiants de l'utilisateur pour un service. Par défaut, voir defaultCredentials. */
  credentialsFor?: (userId: string, service: Service) => Promise<Credentials>;
  /**
   * Vérifications propres à un service, avant chaque appel : lever une JobError refuse l'appel.
   * C'est ici que se branchera la vérification « ce salon Discord appartient bien à l'utilisateur » (#128).
   */
  authorize?: (check: NodeCheck) => Promise<void>;
  /** Délai de chaque appel à un service (10 s par défaut). */
  timeoutMs?: number;
};

export type NodeCheck = { userId: string; service: string; type: string; config: unknown };

/**
 * Identifiants par défaut : rien pour un service à clé globale ; pour un service OAuth2, le jeton de la
 * connexion active de l'utilisateur, ou null s'il n'en a pas (le service échoue alors avec son propre code).
 * Le jeton sera déchiffré ici quand SEC-CRYPTO (#95) le chiffrera en base.
 */
export async function defaultCredentials(userId: string, service: Service): Promise<Credentials> {
  if (service.auth === "api_key") return null;
  const [connection] = await db
    .select({ accessToken: serviceConnections.accessToken })
    .from(serviceConnections)
    .where(and(eq(serviceConnections.userId, userId), eq(serviceConnections.service, service.id), eq(serviceConnections.status, "active")));
  return connection ? { accessToken: connection.accessToken } : null;
}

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
  const { registry, credentialsFor = defaultCredentials, authorize, timeoutMs } = options;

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

    const [run] = await db.insert(runs)
      .values({ workflowId: job.workflowId, jobId: job.id, status: "running" })
      .returning({ id: runs.id });
    const runId = run!.id;

    let position = 0;
    async function record(step: Step) {
      position += 1;
      await db.insert(runSteps).values({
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
          const output = asNodeOutput(await callService((signal) => reaction.execute(config, { credentials, signal }), { timeoutMs }));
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
