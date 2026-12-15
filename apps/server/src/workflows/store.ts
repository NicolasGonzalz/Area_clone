// Lecture et écriture des workflows. Un workflow = une ligne `workflows` + une ligne `workflow_nodes` par nœud :
// le déclencheur (position 1), les étapes, puis la condition et ses branches `then` et `else`.
// Toutes les fonctions filtrent par utilisateur : le workflow d'un autre est introuvable, comme s'il n'existait pas.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { jobs, runs, triggerStates, workflowNodes, workflows } from "../db/schema.js";
import { removeSubscriptions, type RemovedSubscription } from "../triggers/webhooks.js";
import type { ConditionInput, ConditionOperator, NodeConfig, ReactionInput, WorkflowInput } from "./types.js";

type WorkflowRow = typeof workflows.$inferSelect;
type NodeRow = typeof workflowNodes.$inferSelect;
type NodeValues = Omit<typeof workflowNodes.$inferInsert, "id" | "workflowId">;

/** Ce que la base stocke dans `config` pour la condition. */
type ConditionConfig = { ref: string; operator: ConditionOperator; value?: string };

/** Le workflow du contrat, traduit en lignes `workflow_nodes` (positions 1, 2, 3… dans l'ordre d'exécution). */
function toNodeValues(input: WorkflowInput): NodeValues[] {
  const reaction = (step: ReactionInput, branch: "then" | "else" | null) => ({
    key: step.key, kind: "reaction" as const, branch, service: step.service, type: step.type, config: step.config,
  });
  const nodes: Omit<NodeValues, "position">[] = [
    { key: "trigger", kind: "trigger", branch: null, ...input.trigger },
    ...input.steps.map((step) => reaction(step, null)),
  ];
  const { condition } = input;
  if (condition) {
    const config: ConditionConfig = { ref: condition.ref, operator: condition.operator, value: condition.value };
    nodes.push(
      { key: condition.key, kind: "condition", branch: null, service: null, type: null, config },
      ...condition.then.map((step) => reaction(step, "then")),
      ...condition.else.map((step) => reaction(step, "else")),
    );
  }
  return nodes.map((node, index) => ({ ...node, position: index + 1 }));
}

function toReaction(node: NodeRow): ReactionInput {
  return { key: node.key, service: node.service!, type: node.type!, config: node.config as NodeConfig };
}

/** Les lignes de la base, retraduites dans la forme `Workflow` du contrat. */
function toWorkflow(workflow: WorkflowRow, nodes: NodeRow[]) {
  const ordered = [...nodes].sort((a, b) => a.position - b.position);
  const trigger = ordered.find((node) => node.kind === "trigger");
  if (!trigger) throw new Error(`Workflow sans déclencheur : ${workflow.id}`); // impossible : la base l'exige
  const conditionNode = ordered.find((node) => node.kind === "condition");
  const reactions = ordered.filter((node) => node.kind === "reaction");

  let condition: ConditionInput | undefined;
  if (conditionNode) {
    const config = conditionNode.config as ConditionConfig;
    condition = {
      key: conditionNode.key, ref: config.ref, operator: config.operator,
      ...(config.value === undefined ? {} : { value: config.value }),
      then: reactions.filter((node) => node.branch === "then").map(toReaction),
      else: reactions.filter((node) => node.branch === "else").map(toReaction),
    };
  }
  return {
    id: workflow.id,
    name: workflow.name,
    enabled: workflow.enabled,
    created_at: workflow.createdAt.toISOString(),
    trigger: { service: trigger.service!, type: trigger.type!, config: trigger.config as NodeConfig },
    steps: reactions.filter((node) => node.branch === null).map(toReaction),
    ...(condition ? { condition } : {}),
  };
}

export type Workflow = ReturnType<typeof toWorkflow>;

/**
 * Dernier échec du déclencheur (poll en erreur), ou null : `WorkflowSummary.trigger_error` du contrat. L'état n'existe
 * que pour un workflow activé en polling ; il est supprimé à la désactivation, l'erreur avec lui.
 */
export type TriggerError = { code: string; at: string } | null;

const toTriggerError = (code: string | null, at: Date | null): TriggerError =>
  code === null || at === null ? null : { code, at: at.toISOString() };

export async function listWorkflows(executor: Executor, userId: string) {
  const rows = await executor
    .select({
      workflow: workflows, service: workflowNodes.service, type: workflowNodes.type,
      lastError: triggerStates.lastError, lastErrorAt: triggerStates.lastErrorAt,
    })
    .from(workflows)
    .innerJoin(workflowNodes, and(eq(workflowNodes.workflowId, workflows.id), eq(workflowNodes.kind, "trigger")))
    .leftJoin(triggerStates, eq(triggerStates.nodeId, workflowNodes.id))
    .where(eq(workflows.userId, userId))
    .orderBy(desc(workflows.createdAt));
  return rows.map(({ workflow, service, type, lastError, lastErrorAt }) => ({
    id: workflow.id,
    name: workflow.name,
    enabled: workflow.enabled,
    created_at: workflow.createdAt.toISOString(),
    trigger: { service: service!, type: type! },
    trigger_error: toTriggerError(lastError, lastErrorAt),
  }));
}

/** Le dernier échec du déclencheur de ce workflow (voir TriggerError). */
export async function findTriggerError(executor: Executor, workflowId: string): Promise<TriggerError> {
  const [state] = await executor
    .select({ lastError: triggerStates.lastError, lastErrorAt: triggerStates.lastErrorAt })
    .from(triggerStates)
    .innerJoin(workflowNodes, eq(workflowNodes.id, triggerStates.nodeId))
    .where(and(eq(workflowNodes.workflowId, workflowId), eq(workflowNodes.kind, "trigger")));
  return state ? toTriggerError(state.lastError, state.lastErrorAt) : null;
}

/** Le workflow de cet utilisateur, ou null s'il n'existe pas ou appartient à un autre. */
export async function findWorkflow(executor: Executor, userId: string, workflowId: string): Promise<Workflow | null> {
  const [workflow] = await executor.select().from(workflows)
    .where(and(eq(workflows.id, workflowId), eq(workflows.userId, userId)));
  if (!workflow) return null;
  const nodes = await executor.select().from(workflowNodes).where(eq(workflowNodes.workflowId, workflow.id));
  return toWorkflow(workflow, nodes);
}

export async function createWorkflow(executor: Executor, userId: string, input: WorkflowInput): Promise<Workflow> {
  const [workflow] = await executor.insert(workflows).values({ userId, name: input.name }).returning();
  const nodes = await executor.insert(workflowNodes)
    .values(toNodeValues(input).map((node) => ({ ...node, workflowId: workflow!.id })))
    .returning();
  return toWorkflow(workflow!, nodes);
}

/**
 * Remplace le contenu d'un workflow. Les nœuds sont mis à jour par `key` : un nœud gardé garde son id,
 * donc son curseur, ses événements et son historique. À appeler dans une transaction.
 */
export async function replaceWorkflow(executor: Executor, workflowId: string, input: WorkflowInput): Promise<void> {
  await executor.update(workflows).set({ name: input.name }).where(eq(workflows.id, workflowId));
  const existing = await executor.select({ id: workflowNodes.id, key: workflowNodes.key })
    .from(workflowNodes).where(eq(workflowNodes.workflowId, workflowId));
  const idByKey = new Map(existing.map((node) => [node.key, node.id]));
  const values = toNodeValues(input);

  // Positions uniques par workflow : on les passe d'abord en négatif, sinon déplacer une étape sur la place
  // d'une autre violerait la contrainte au milieu de la mise à jour. Le déclencheur reste en position 1.
  await executor.update(workflowNodes).set({ position: sql`-${workflowNodes.position}` })
    .where(and(eq(workflowNodes.workflowId, workflowId), sql`${workflowNodes.kind} <> 'trigger'`));

  const kept = new Set(values.map((node) => node.key));
  const removed = existing.filter((node) => !kept.has(node.key)).map((node) => node.id);
  if (removed.length > 0) await executor.delete(workflowNodes).where(inArray(workflowNodes.id, removed));

  // La condition est écrite en dernier : si l'ancienne condition devient une réaction, elle doit l'être
  // avant que la nouvelle existe (au plus une condition par workflow, vérifié à chaque écriture).
  const conditionLast = [...values].sort((a, b) => Number(a.kind === "condition") - Number(b.kind === "condition"));
  for (const node of conditionLast) {
    const id = idByKey.get(node.key);
    if (id) await executor.update(workflowNodes).set(node).where(eq(workflowNodes.id, id));
    else await executor.insert(workflowNodes).values({ ...node, workflowId });
  }
}

export async function deleteWorkflow(executor: Executor, workflowId: string): Promise<void> {
  await executor.delete(workflows).where(eq(workflows.id, workflowId));
}
/**
 * Active un workflow. Déclencheur en polling : son curseur part vide, donc le premier poll du worker
 * sert de point de départ et ne déclenche rien (activer ne rejoue pas l'historique du service).
 * À appeler dans une transaction, sur un workflow désactivé et verrouillé.
 */
export async function activateWorkflow(executor: Executor, workflowId: string,
  mode: "polling" | "webhook" = "polling"): Promise<void> {
  // Déclencheur webhook : pas de curseur, c'est le service qui prévient (abonnement enregistré par l'appelant).
  if (mode === "polling") {
    const [trigger] = await executor.select({ id: workflowNodes.id }).from(workflowNodes)
      .where(and(eq(workflowNodes.workflowId, workflowId), eq(workflowNodes.kind, "trigger")));
    await executor.insert(triggerStates).values({ nodeId: trigger!.id });
  }
  await executor.update(workflows).set({ enabled: true }).where(eq(workflows.id, workflowId));
}

/**
 * Désactive un workflow : son curseur est supprimé (une réactivation repart d'un nouveau point de départ),
 * et ses jobs pas encore pris ne s'exécuteront pas. Ils passent `failed` plutôt que d'être supprimés : un job
 * déjà retenté a des runs, effacés avec lui. Un job en cours se termine normalement.
 * Son abonnement webhook est supprimé de la base (un envoi reçu ensuite répond 404) et renvoyé : à l'appelant de
 * le supprimer aussi chez le service, après la transaction.
 * À appeler dans une transaction, sur un workflow activé et verrouillé.
 */
export async function deactivateWorkflow(executor: Executor, workflowId: string): Promise<RemovedSubscription[]> {
  const nodeIds = executor.select({ id: workflowNodes.id }).from(workflowNodes).where(eq(workflowNodes.workflowId, workflowId));
  await executor.delete(triggerStates).where(inArray(triggerStates.nodeId, nodeIds));
  const removed = await removeSubscriptions(executor, workflowId);
  const cancelled = await executor.update(jobs).set({ status: "failed", error: "workflow_disabled" })
    .where(and(eq(jobs.workflowId, workflowId), eq(jobs.status, "pending")))
    .returning({ id: jobs.id });
  // Un job qui attendait un nouvel essai (ENG-RETRY) avait gardé son run ouvert : il est clos avec lui.
  if (cancelled.length > 0) {
    await executor.update(runs).set({ status: "failed", finishedAt: sql`now()` })
      .where(and(inArray(runs.jobId, cancelled.map((job) => job.id)), eq(runs.status, "running")));
  }
  await executor.update(workflows).set({ enabled: false }).where(eq(workflows.id, workflowId));
  return removed;
}
