// Dead letter (ENG-RETRY, doc/eng-retry.md) : les jobs en échec définitif, gardés en base avec leur payload, leur
// dernier code d'erreur, leur nombre de tentatives et leur run. Consultables, et rejouables une fois la cause corrigée.
//
// Pas de table à part : un job `failed` EST la dead letter. Seuls les jobs annulés par une désactivation
// (`workflow_disabled`) n'en font pas partie : ils n'ont pas échoué, on les a arrêtés.
import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { jobs, runs, workflows } from "../db/schema.js";

export type DeadLetter = {
  job_id: string;
  workflow_id: string;
  workflow_name: string;
  error: string;
  attempts: number;
  created_at: string;
  failed_at: string | null;
  run_id: string | null;
};

/** Le dernier run d'un job (un seul en pratique : un job réessayé reprend le sien). */
const lastRunOf = (jobId: typeof jobs.id) => sql<string | null>`(
  SELECT ${runs.id} FROM ${runs} WHERE ${runs.jobId} = ${jobId} ORDER BY ${runs.startedAt} DESC LIMIT 1)`;
const lastRunEnd = (jobId: typeof jobs.id) => sql<Date | null>`(
  SELECT ${runs.finishedAt} FROM ${runs} WHERE ${runs.jobId} = ${jobId} ORDER BY ${runs.startedAt} DESC LIMIT 1)`;

const deadLetterFilter = and(eq(jobs.status, "failed"), ne(jobs.error, "workflow_disabled"));

/** Les jobs en dead letter des workflows de cet utilisateur, du plus récent au plus ancien (100 au plus). */
export async function listDeadLetters(executor: Executor, userId: string): Promise<DeadLetter[]> {
  const rows = await executor.select({
    jobId: jobs.id, workflowId: workflows.id, workflowName: workflows.name, error: jobs.error, attempts: jobs.attempts,
    createdAt: jobs.createdAt, runId: lastRunOf(jobs.id), failedAt: lastRunEnd(jobs.id).mapWith((value) => value && new Date(value)),
  })
    .from(jobs)
    .innerJoin(workflows, eq(workflows.id, jobs.workflowId))
    .where(and(eq(workflows.userId, userId), deadLetterFilter))
    .orderBy(desc(jobs.createdAt))
    .limit(100);
  return rows.map((row) => ({
    job_id: row.jobId,
    workflow_id: row.workflowId,
    workflow_name: row.workflowName,
    error: row.error ?? "job_error",
    attempts: row.attempts,
    created_at: row.createdAt.toISOString(),
    failed_at: row.failedAt ? row.failedAt.toISOString() : null,
    run_id: row.runId,
  }));
}

export type ReplayResult =
  | { status: "replayed"; jobId: string; runId: string | null }
  | { status: "not_found" }
  | { status: "workflow_disabled" };

/**
 * Remet un job de la dead letter dans la file, comme neuf (tentatives à zéro, sans délai). Son run est rouvert : la
 * reprise saute les étapes déjà réussies, donc rejouer n'a pas leurs effets une seconde fois. Le workflow doit être
 * activé. À appeler dans une transaction.
 */
export async function replayDeadLetter(executor: Executor, userId: string, jobId: string): Promise<ReplayResult> {
  const [job] = await executor.select({ id: jobs.id, enabled: workflows.enabled })
    .from(jobs)
    .innerJoin(workflows, eq(workflows.id, jobs.workflowId))
    .where(and(eq(jobs.id, jobId), eq(workflows.userId, userId), deadLetterFilter))
    .for("update", { of: jobs });
  if (!job) return { status: "not_found" };
  if (!job.enabled) return { status: "workflow_disabled" };

  await executor.update(jobs)
    .set({ status: "pending", attempts: 0, error: null, lockedAt: null, runAt: sql`now()` })
    .where(eq(jobs.id, jobId));
  const [run] = await executor.select({ id: runs.id }).from(runs)
    .where(eq(runs.jobId, jobId)).orderBy(desc(runs.startedAt)).limit(1);
  if (run) await executor.update(runs).set({ status: "running", finishedAt: null }).where(eq(runs.id, run.id));
  return { status: "replayed", jobId, runId: run?.id ?? null };
}
