// File de jobs dans Postgres, sans broker (doc/schema-db.md, section 5).
//
// Un job passe par : pending -> running -> done | failed.
// La prise utilise FOR UPDATE SKIP LOCKED : plusieurs workers peuvent tourner en même temps,
// chacun saute les lignes verrouillées par les autres, et aucun job n'est pris deux fois
// (prouvé dans poc/persistence : 0 job traité deux fois, contre 1 998 pour le contrôle naïf).
//
// La transaction de prise est courte : elle passe le job à `running` puis valide AVANT l'exécution.
// Aucune transaction ne reste donc ouverte pendant les appels aux services (jusqu'à 10 s chacun).
// En contrepartie, un worker tué laisse son job en `running` : failInterruptedJobs le rattrape.
import { and, asc, eq, inArray, lte, lt, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import type { Executor, Transaction } from "../db/executor.js";
import { jobs, runs, triggerEvents } from "../db/schema.js";

export type ClaimedJob = {
  id: string;
  workflowId: string;
  payload: unknown;
  /** Numéro de cette tentative, à partir de 1. */
  attempts: number;
};

export type JobOutcome = { status: "done" } | { status: "failed"; error: string };

/** Exécute un job. Lève une erreur si le job échoue. */
export type JobHandler = (job: ClaimedJob) => Promise<void>;

/** Longueur maximale gardée pour le message d'erreur d'un job. */
const MAX_ERROR_LENGTH = 1000;

/** Prend le prochain job dû, ou renvoie null si la file est vide. */
export async function claimNextJob(executor: Executor = db): Promise<ClaimedJob | null> {
  return executor.transaction(async (tx) => {
    const [next] = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.status, "pending"), lte(jobs.runAt, sql`now()`)))
      .orderBy(asc(jobs.runAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!next) return null;

    const [claimed] = await tx
      .update(jobs)
      .set({ status: "running", lockedAt: sql`now()`, attempts: sql`${jobs.attempts} + 1` })
      .where(eq(jobs.id, next.id))
      .returning({ id: jobs.id, workflowId: jobs.workflowId, payload: jobs.payload, attempts: jobs.attempts });
    return claimed ?? null;
  });
}

/**
 * Termine un job pris par ce worker. `alsoInTransaction` permet au moteur de clore son run
 * dans la même transaction : le job et son run changent d'état ensemble, ou pas du tout.
 * Renvoie false si le job n'était plus `running` (déjà marqué interrompu) : rien n'est modifié.
 */
export async function finishJob(
  jobId: string,
  outcome: JobOutcome,
  alsoInTransaction?: (tx: Transaction) => Promise<void>,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(jobs)
      .set({
        status: outcome.status,
        lockedAt: null,
        error: outcome.status === "failed" ? outcome.error.slice(0, MAX_ERROR_LENGTH) : null,
      })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, "running")))
      .returning({ id: jobs.id });
    if (updated.length === 0) return false;
    await alsoInTransaction?.(tx);
    return true;
  });
}

/**
 * Prend un job, l'exécute et enregistre le résultat. Renvoie false si la file était vide.
 * Une erreur du job est enregistrée sur le job et n'est pas relancée : un job en échec
 * ne doit pas arrêter le worker. Une erreur de la base, elle, remonte.
 */
export async function processNextJob(handler: JobHandler): Promise<boolean> {
  const job = await claimNextJob();
  if (!job) return false;

  let outcome: JobOutcome;
  try {
    await handler(job);
    outcome = { status: "done" };
  } catch (error) {
    // Seul le message est gardé : jamais l'objet d'erreur complet, qui peut contenir une requête et ses en-têtes.
    outcome = { status: "failed", error: error instanceof Error ? error.message : "unknown_error" };
  }
  await finishJob(job.id, outcome);
  return true;
}

/**
 * Traite les jobs dus avec `concurrency` jobs en parallèle, jusqu'à ce que la file soit vide
 * ou que l'arrêt soit demandé. Un job commencé est toujours terminé avant de rendre la main.
 */
export async function drainJobs(handler: JobHandler, concurrency: number, signal: AbortSignal): Promise<void> {
  const lane = async () => {
    while (!signal.aborted && (await processNextJob(handler))) {
      // on enchaîne tant qu'il reste des jobs
    }
  };
  await Promise.all(Array.from({ length: concurrency }, lane));
}

/**
 * Marque `failed` (`interrupted`) les jobs `running` depuis plus de `lockTimeoutMs`, et leur run avec eux.
 * Cas visé : le worker a été tué pendant le job. Le seuil doit dépasser la durée maximale d'un job,
 * pour ne jamais toucher au job d'un worker vivant. Renvoie le nombre de jobs marqués.
 */
export async function failInterruptedJobs(lockTimeoutMs: number): Promise<number> {
  return db.transaction(async (tx) => {
    const interrupted = await tx
      .update(jobs)
      .set({ status: "failed", lockedAt: null, error: "interrupted" })
      .where(and(
        eq(jobs.status, "running"),
        lt(jobs.lockedAt, sql`now() - ${lockTimeoutMs} * interval '1 millisecond'`),
      ))
      .returning({ id: jobs.id });
    if (interrupted.length === 0) return 0;

    await tx
      .update(runs)
      .set({ status: "failed", finishedAt: sql`now()` })
      .where(and(eq(runs.status, "running"), inArray(runs.jobId, interrupted.map((job) => job.id))));
    return interrupted.length;
  });
}

/**
 * Supprime les occurrences enregistrées il y a plus de `retentionDays` jours.
 * Les jobs et les runs restent : leur `event_id` passe à NULL (ON DELETE SET NULL).
 */
export async function purgeOldEvents(retentionDays: number): Promise<number> {
  const deleted = await db
    .delete(triggerEvents)
    .where(lt(triggerEvents.receivedAt, sql`now() - ${retentionDays} * interval '1 day'`))
    .returning({ id: triggerEvents.id });
  return deleted.length;
}
