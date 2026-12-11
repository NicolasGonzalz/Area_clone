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
import { setTimeout as sleep } from "node:timers/promises";
import { and, asc, eq, inArray, lte, lt, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import type { Transaction } from "../db/executor.js";
import { jobs, runs, triggerEvents } from "../db/schema.js";
import { toStoredError } from "./errors.js";

export type ClaimedJob = {
  id: string;
  workflowId: string;
  payload: unknown;
  /** Numéro de cette tentative, à partir de 1. Identifie la prise : voir finishJob. */
  attempts: number;
};

/** `error` est un code sûr à stocker (voir errors.ts). */
export type JobOutcome = { status: "done" } | { status: "failed"; error: string };

/**
 * Ce que renvoie l'exécution d'un job. `closeInTransaction` permet au moteur de clore son run
 * dans la même transaction que le job : les deux changent d'état ensemble, ou pas du tout.
 */
export type JobResult = { outcome: JobOutcome; closeInTransaction?: (tx: Transaction) => Promise<void> };

/**
 * Exécute un job. Ne rien renvoyer vaut un succès. Lever une erreur vaut un échec : une JobError
 * garde son code, toute autre erreur devient `internal_error` (voir errors.ts).
 */
export type JobHandler = (job: ClaimedJob) => Promise<JobResult | void>;

/** Prend le prochain job dû, ou renvoie null si la file est vide. */
export async function claimNextJob(): Promise<ClaimedJob | null> {
  return db.transaction(async (tx) => {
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
 * Termine un job pris par ce worker. Renvoie false, sans rien modifier, si cette prise n'est plus
 * la bonne : le job n'est plus `running` (marqué interrompu entre-temps), ou il a été repris depuis
 * (`attempts` a changé, cas d'un futur retry). Un worker en retard n'écrase donc jamais un autre.
 *
 * Un job qui échoue ferme aussi son run s'il est resté `running` (le moteur a levé une erreur
 * avant de le clore) : pas de run éternellement « en cours » dans l'historique.
 */
export async function finishJob(
  job: Pick<ClaimedJob, "id" | "attempts">,
  outcome: JobOutcome,
  closeInTransaction?: (tx: Transaction) => Promise<void>,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(jobs)
      .set({ status: outcome.status, lockedAt: null, error: outcome.status === "failed" ? outcome.error : null })
      .where(and(eq(jobs.id, job.id), eq(jobs.status, "running"), eq(jobs.attempts, job.attempts)))
      .returning({ id: jobs.id });
    if (updated.length === 0) return false;

    await closeInTransaction?.(tx);
    if (outcome.status === "failed") {
      await tx
        .update(runs)
        .set({ status: "failed", finishedAt: sql`now()` })
        .where(and(eq(runs.jobId, job.id), eq(runs.status, "running")));
    }
    return true;
  });
}

/**
 * Renouvelle le bail d'un job en cours (`locked_at = now()`), seulement si cette prise est toujours la bonne.
 * Le moteur l'appelle avant chaque nœud : un run long n'est jamais pris pour un worker mort, et un job déjà
 * marqué interrompu (ou repris par une autre tentative) s'arrête au lieu d'appeler d'autres services.
 */
export async function extendLock(job: Pick<ClaimedJob, "id" | "attempts">): Promise<boolean> {
  const renewed = await db.update(jobs)
    .set({ lockedAt: sql`now()` })
    .where(and(eq(jobs.id, job.id), eq(jobs.status, "running"), eq(jobs.attempts, job.attempts)))
    .returning({ id: jobs.id });
  return renewed.length > 0;
}

/**
 * Prend un job, l'exécute et enregistre le résultat. Renvoie false si la file était vide.
 * Une erreur du job est enregistrée sur le job et ne remonte pas. Une erreur de la base remonte.
 */
export async function processNextJob(handler: JobHandler): Promise<boolean> {
  const job = await claimNextJob();
  if (!job) return false;

  let result: JobResult;
  try {
    result = (await handler(job)) ?? { outcome: { status: "done" } };
  } catch (error) {
    result = { outcome: { status: "failed", error: toStoredError(error) } };
  }

  try {
    await finishJob(job, result.outcome, result.closeInTransaction);
  } catch (error) {
    // La clôture du run a échoué : le job ne doit pas rester `running` pour autant.
    if (!result.closeInTransaction) throw error;
    await finishJob(job, { status: "failed", error: toStoredError(error) });
  }
  return true;
}

export type JobLanesOptions = {
  /** Nombre de jobs exécutés en parallèle. */
  concurrency: number;
  /** Pause d'une voie quand la file est vide, ou après une erreur de la base. */
  idleMs: number;
  /** Arrêt demandé : chaque voie termine son job en cours, puis s'arrête. */
  signal: AbortSignal;
  /** Erreur de la base (claim ou fin de job) : journalisée, la voie réessaie après une pause. */
  onError: (error: unknown) => void;
};

/**
 * Fait tourner `concurrency` voies indépendantes jusqu'à l'arrêt. Chaque voie enchaîne les jobs,
 * et attend `idleMs` quand la file est vide. Une voie occupée par un job lent ne retarde donc
 * pas les autres : un job qui arrive est pris par la première voie libre.
 * Une erreur de la base n'arrête ni la voie ni le worker : les jobs en cours des autres voies
 * se terminent normalement, et la voie réessaie après une pause.
 */
export async function runJobLanes(handler: JobHandler, options: JobLanesOptions): Promise<void> {
  const { concurrency, idleMs, signal, onError } = options;
  const lane = async () => {
    while (!signal.aborted) {
      let processed = false;
      try {
        processed = await processNextJob(handler);
      } catch (error) {
        onError(error);
      }
      if (!processed) await sleep(idleMs, undefined, { signal }).catch(() => undefined); // réveillée par l'arrêt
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
