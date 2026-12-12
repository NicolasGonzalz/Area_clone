// Lecture de l'historique des exécutions (#36) : les runs écrits par le moteur du worker, lus par les clients.
// Chaque fonction filtre par utilisateur : le run d'un autre est introuvable, comme s'il n'existait pas.
import { and, desc, eq, sql } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { runs, runSteps, workflows } from "../db/schema.js";

/** Nombre de runs renvoyés sans `limit`. */
export const DEFAULT_RUNS_LIMIT = 20;

/**
 * Date en texte ISO 8601 UTC, à la microseconde (la précision de Postgres). Un `Date` JavaScript s'arrête à la
 * milliseconde : deux runs démarrés dans la même milliseconde auraient la même date, et la page suivante
 * (`before` = date du dernier run reçu) sauterait le second.
 */
const isoMicros = (column: typeof runs.startedAt | typeof runs.finishedAt) =>
  sql<string | null>`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const runColumns = {
  id: runs.id,
  workflow_id: runs.workflowId,
  status: runs.status,
  started_at: isoMicros(runs.startedAt).mapWith(String),
  finished_at: isoMicros(runs.finishedAt),
};

export type RunSummary = { id: string; workflow_id: string; status: "running" | "success" | "failed";
  started_at: string; finished_at: string | null };

/**
 * Les runs d'un workflow de cet utilisateur, du plus récent au plus ancien, ou null si le workflow est introuvable.
 * `before` : ne renvoie que les runs démarrés strictement avant (page suivante).
 */
export async function listRuns(executor: Executor, userId: string, workflowId: string,
  { limit = DEFAULT_RUNS_LIMIT, before }: { limit?: number; before?: string } = {}): Promise<RunSummary[] | null> {
  const [workflow] = await executor.select({ id: workflows.id }).from(workflows)
    .where(and(eq(workflows.id, workflowId), eq(workflows.userId, userId)));
  if (!workflow) return null;

  return executor.select(runColumns).from(runs)
    .where(and(
      eq(runs.workflowId, workflowId),
      // Comparé par Postgres sur la valeur reçue, sans passer par un Date JavaScript (millisecondes).
      before === undefined ? undefined : sql`${runs.startedAt} < ${before}::timestamptz`,
    ))
    .orderBy(desc(runs.startedAt), desc(runs.id))
    .limit(limit);
}

export type RunStepView = {
  node_key: string; service: string | null; type: string | null; status: "success" | "failed";
  input: unknown; output: unknown; error: string | null;
};

/** Le run de cet utilisateur avec ses étapes dans l'ordre d'exécution, ou null s'il est introuvable. */
export async function findRun(executor: Executor, userId: string, runId: string):
  Promise<(RunSummary & { steps: RunStepView[] }) | null> {
  const [run] = await executor.select(runColumns).from(runs)
    .innerJoin(workflows, eq(workflows.id, runs.workflowId))
    .where(and(eq(runs.id, runId), eq(workflows.userId, userId)));
  if (!run) return null;

  const steps = await executor.select({
    node_key: runSteps.nodeKey, service: runSteps.service, type: runSteps.type, status: runSteps.status,
    input: runSteps.input, output: runSteps.output, error: runSteps.error,
  }).from(runSteps).where(eq(runSteps.runId, runId)).orderBy(runSteps.position);
  return { ...run, steps };
}
