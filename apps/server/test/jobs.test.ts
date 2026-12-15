// File de jobs sur le vrai Postgres : prise concurrente, voies, fin de job, erreurs, jobs interrompus, purge.
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { PgInsertValue } from "drizzle-orm/pg-core";
import { db, pool } from "../src/db/client.js";
import { jobs, runs, serviceConnections, triggerEvents } from "../src/db/schema.js";
import { describeError, JobError } from "../src/worker/errors.js";
import {
  claimNextJob, extendLock, failInterruptedJobs, finishJob, processNextJob, purgeOldEvents, runJobLanes, type JobHandler,
} from "../src/worker/jobs.js";
import { every } from "../src/worker/periodic.js";
import { seedWorkflow, type SeededWorkflow } from "./helpers/seed.js";

let seed: SeededWorkflow;
beforeEach(async () => { seed = await seedWorkflow(); });
afterEach(() => seed.cleanup());
afterAll(() => pool.end());

const MINUTE = 60_000;
const jobsOfWorkflow = () => db.select().from(jobs).where(eq(jobs.workflowId, seed.workflowId));
const jobById = async (id: string) => (await db.select().from(jobs).where(eq(jobs.id, id)))[0]!;

// PgInsertValue accepte aussi du SQL (ex. `now() - interval '11 minutes'`) pour les dates.
async function insertJobs(count: number, values: Partial<PgInsertValue<typeof jobs>> = {}) {
  const rows = Array.from({ length: count }, () => ({ workflowId: seed.workflowId, payload: {}, ...values }));
  return db.insert(jobs).values(rows).returning({ id: jobs.id });
}

async function insertRunningJobWithRun() {
  const claimId = randomUUID();
  const [job] = await insertJobs(1, { status: "running", lockedAt: sql`now()`, attempts: 1, claimId });
  const [run] = await db.insert(runs).values({ workflowId: seed.workflowId, jobId: job!.id, status: "running" })
    .returning({ id: runs.id });
  return { job: { id: job!.id, claimId }, runId: run!.id };
}

/** Attend qu'une condition sur la base devienne vraie (2 s maximum). */
async function waitUntil(condition: () => Promise<boolean>) {
  for (let elapsed = 0; elapsed < 2000; elapsed += 20) {
    if (await condition()) return;
    await sleep(20);
  }
  throw new Error("condition jamais atteinte");
}

/** Fait tourner les voies jusqu'à ce que tous les jobs du workflow de test soient terminés. */
async function runLanesUntilAllFinished(handler: JobHandler, concurrency: number) {
  const stop = new AbortController();
  const errors: unknown[] = [];
  const lanes = runJobLanes(handler, { concurrency, idleMs: 10, signal: stop.signal, onError: (error) => errors.push(error) });
  await waitUntil(async () => (await jobsOfWorkflow()).every((job) => job.status === "done" || job.status === "failed"));
  stop.abort();
  await lanes;
  expect(errors).toEqual([]);
}

describe("prise des jobs", () => {
  it("8 voies en parallèle traitent chaque job exactement une fois", async () => {
    await insertJobs(40);
    const seen = new Map<string, number>();
    await runLanesUntilAllFinished(async (job) => {
      seen.set(job.id, (seen.get(job.id) ?? 0) + 1);
      await sleep(5); // laisse les autres voies tenter le même job
    }, 8);

    expect(seen.size).toBe(40);
    expect([...seen.values()].every((count) => count === 1)).toBe(true);
    const rows = await jobsOfWorkflow();
    expect(rows.every((job) => job.status === "done" && job.attempts === 1 && job.lockedAt === null)).toBe(true);
  });

  it("exécute vraiment `concurrency` jobs en même temps", async () => {
    await insertJobs(4);
    let inFlight = 0;
    // Chaque job attend que les 4 soient en cours : avec moins de 4 voies, ils échoueraient tous.
    await runLanesUntilAllFinished(async () => {
      inFlight++;
      for (let waited = 0; inFlight < 4; waited += 5) {
        if (waited > 1000) throw new JobError("not_parallel");
        await sleep(5);
      }
    }, 4);

    expect((await jobsOfWorkflow()).every((job) => job.status === "done")).toBe(true);
  });

  it("un job lent n'empêche pas les autres voies de prendre un nouveau job", async () => {
    const [slow] = await insertJobs(1);
    let releaseSlow!: () => void;
    const slowReleased = new Promise<void>((resolve) => { releaseSlow = resolve; });
    const stop = new AbortController();
    const lanes = runJobLanes(async (job) => {
      if (job.id === slow!.id) await slowReleased;
    }, { concurrency: 2, idleMs: 10, signal: stop.signal, onError: () => undefined });

    await waitUntil(async () => (await jobById(slow!.id)).status === "running");
    const [late] = await insertJobs(1); // arrive pendant que le job lent tourne
    await waitUntil(async () => (await jobById(late!.id)).status === "done");
    expect((await jobById(slow!.id)).status).toBe("running");

    releaseSlow();
    stop.abort();
    await lanes;
    expect((await jobById(slow!.id)).status).toBe("done");
  });

  it("à l'arrêt, chaque voie termine son job en cours et n'en prend plus", async () => {
    await insertJobs(20);
    const stop = new AbortController();
    let started = 0;
    await runJobLanes(async () => {
      started++;
      stop.abort();
      await sleep(20);
    }, { concurrency: 4, idleMs: 10, signal: stop.signal, onError: () => undefined });

    const rows = await jobsOfWorkflow();
    expect(started).toBeGreaterThan(0);
    expect(started).toBeLessThanOrEqual(4);
    expect(rows.filter((job) => job.status === "done")).toHaveLength(started);
    expect(rows.filter((job) => job.status === "pending")).toHaveLength(20 - started);
  });

  it("ne prend pas un job prévu plus tard", async () => {
    await insertJobs(1, { runAt: sql`now() + interval '1 hour'` });
    expect(await claimNextJob()).toBeNull();
  });

  it("prend d'abord le job le plus ancien", async () => {
    const [recent] = await insertJobs(1, { runAt: sql`now() - interval '1 minute'` });
    const [old] = await insertJobs(1, { runAt: sql`now() - interval '1 hour'` });

    expect((await claimNextJob())!.id).toBe(old!.id);
    expect((await claimNextJob())!.id).toBe(recent!.id);
  });

  it("passe le job pris à running avant de rendre la main", async () => {
    const [inserted] = await insertJobs(1);
    const job = await claimNextJob();

    expect(job).toMatchObject({ id: inserted!.id, attempts: 1 });
    const row = await jobById(inserted!.id);
    expect(row.status).toBe("running");
    expect(row.lockedAt).not.toBeNull();
  });

  it("processNextJob renvoie false quand la file est vide", async () => {
    expect(await processNextJob(async () => undefined)).toBe(false);
  });
});

describe("erreurs d'un job", () => {
  async function failWith(thrown: unknown) {
    const [inserted] = await insertJobs(1);
    expect(await processNextJob(async () => { throw thrown; })).toBe(true); // le worker continue
    return jobById(inserted!.id);
  }

  it("une JobError garde son code", async () => {
    expect(await failWith(new JobError("gmail_unreachable"))).toMatchObject({ status: "failed", error: "gmail_unreachable", lockedAt: null });
  });

  it("une autre erreur devient internal_error, sans son message", async () => {
    const row = await failWith(new Error("GET https://api.example.com?token=SECRET failed"));
    expect(row.error).toBe("internal_error");
  });

  it("une erreur de requête devient database_error, sans la requête ni ses paramètres", async () => {
    const [inserted] = await insertJobs(1);
    await processNextJob(async () => {
      // Viole la clé étrangère : Drizzle lève une erreur dont le message contient le jeton.
      await db.insert(serviceConnections).values({ userId: randomUUID(), service: "gmail", accessToken: "ya29.SECRET", scopes: [] });
    });

    const row = await jobById(inserted!.id);
    expect(row.error).toBe("database_error");
  });

  it("une valeur levée qui n'est pas une Error devient internal_error", async () => {
    expect((await failWith("not an error")).error).toBe("internal_error");
  });

  it("retire le caractère NUL et tronque à 1000 caractères", async () => {
    expect((await failWith(new JobError("bad\u0000code"))).error).toBe("badcode");
    expect((await failWith(new JobError("x".repeat(5000)))).error).toHaveLength(1000);
  });

  it("une JobError sans code devient job_error, sans faire planter l'enregistrement", async () => {
    expect((await failWith(new JobError(undefined as unknown as string))).error).toBe("job_error");
    expect((await failWith(new JobError(""))).error).toBe("job_error");
    expect((await failWith(new JobError("\u0000"))).error).toBe("job_error");
    expect((await failWith(new JobError(42 as unknown as string))).error).toBe("job_error");
  });

  it("le log d'une JobError suit la même règle que le code stocké", () => {
    expect(describeError(new JobError("gmail_unreachable"))).toBe("gmail_unreachable");
    expect(describeError(new JobError(42 as unknown as string))).toBe("job_error");
  });

  it("un job qui échoue ferme son run resté running", async () => {
    const [inserted] = await insertJobs(1);
    await processNextJob(async (job) => {
      await db.insert(runs).values({ workflowId: job.workflowId, jobId: job.id, status: "running" }); // le moteur a commencé
      throw new JobError("node_failed");
    });

    const [run] = await db.select().from(runs).where(eq(runs.jobId, inserted!.id));
    expect(run!.status).toBe("failed");
    expect(run!.finishedAt).not.toBeNull();
  });
});

describe("fin d'un job", () => {
  it("le moteur ferme son run dans la même transaction que le job", async () => {
    const [inserted] = await insertJobs(1);
    await processNextJob(async (job) => {
      const [run] = await db.insert(runs).values({ workflowId: job.workflowId, jobId: job.id, status: "running" }).returning({ id: runs.id });
      return {
        outcome: { status: "done" },
        closeInTransaction: async (tx) => {
          await tx.update(runs).set({ status: "success", finishedAt: sql`now()` }).where(eq(runs.id, run!.id));
        },
      };
    });

    expect((await jobById(inserted!.id)).status).toBe("done");
    const [run] = await db.select().from(runs).where(eq(runs.jobId, inserted!.id));
    expect(run!.status).toBe("success");
  });

  it("si la fermeture du run échoue, rien n'est validé dans cette transaction", async () => {
    const { job, runId } = await insertRunningJobWithRun();

    await expect(finishJob(job, { status: "done" }, async (tx) => {
      await tx.update(runs).set({ status: "success", finishedAt: sql`now()` }).where(eq(runs.id, runId));
      throw new Error("run_update_failed");
    })).rejects.toThrow("run_update_failed");

    expect((await jobById(job.id)).status).toBe("running");
    const [run] = await db.select().from(runs).where(eq(runs.id, runId));
    expect(run!.status).toBe("running");
  });

  it("processNextJob passe le job failed si la fermeture du run échoue", async () => {
    const [inserted] = await insertJobs(1);
    await processNextJob(async () => ({
      outcome: { status: "done" },
      closeInTransaction: async () => { throw new JobError("close_failed"); },
    }));

    expect(await jobById(inserted!.id)).toMatchObject({ status: "failed", error: "close_failed", lockedAt: null });
  });

  it("ne réécrit pas un job qui n'est plus running, et n'appelle pas la fermeture du run", async () => {
    const [inserted] = await insertJobs(1, { status: "failed", error: "interrupted", attempts: 1 });
    let called = false;

    expect(await finishJob({ id: inserted!.id, claimId: randomUUID() }, { status: "done" }, async () => { called = true; })).toBe(false);
    expect(called).toBe(false);
    expect(await jobById(inserted!.id)).toMatchObject({ status: "failed", error: "interrupted" });
  });

  it("ne réécrit pas un job repris depuis par une autre prise, même avec le même numéro de tentative (rejeu)", async () => {
    // Prise actuelle : tentative 1 après un rejeu depuis la dead letter. L'ancienne prise avait aussi la tentative 1.
    const [inserted] = await insertJobs(1, { status: "running", lockedAt: sql`now()`, attempts: 1, claimId: randomUUID() });

    expect(await finishJob({ id: inserted!.id, claimId: randomUUID() }, { status: "done" })).toBe(false);
    expect(await extendLock({ id: inserted!.id, claimId: randomUUID() })).toBe(false);
    expect((await jobById(inserted!.id)).status).toBe("running");
  });
});

describe("jobs interrompus", () => {
  it("marque failed un job running depuis trop longtemps, et son run avec lui", async () => {
    const [stale] = await insertJobs(1, { status: "running", lockedAt: sql`now() - interval '11 minutes'` });
    const [alive] = await insertJobs(1, { status: "running", lockedAt: sql`now() - interval '1 minute'` });
    await db.insert(runs).values({ workflowId: seed.workflowId, jobId: stale!.id, status: "running" });

    expect(await failInterruptedJobs(10 * MINUTE)).toBe(1);

    expect(await jobById(stale!.id)).toMatchObject({ status: "failed", error: "interrupted", lockedAt: null });
    expect((await jobById(alive!.id)).status).toBe("running"); // worker vivant : intact
    const [run] = await db.select().from(runs).where(eq(runs.jobId, stale!.id));
    expect(run!.status).toBe("failed");
    expect(run!.finishedAt).not.toBeNull();
  });
});

describe("purge des occurrences", () => {
  it("supprime les occurrences anciennes et garde leurs jobs", async () => {
    const [old] = await db.insert(triggerEvents)
      .values({ nodeId: seed.triggerNodeId, externalId: "old", receivedAt: sql`now() - interval '31 days'` })
      .returning({ id: triggerEvents.id });
    await db.insert(triggerEvents).values({ nodeId: seed.triggerNodeId, externalId: "recent" });
    await insertJobs(1, { eventId: old!.id });

    expect(await purgeOldEvents(30)).toBe(1);

    const events = await db.select().from(triggerEvents).where(eq(triggerEvents.nodeId, seed.triggerNodeId));
    expect(events.map((event) => event.externalId)).toEqual(["recent"]);
    const [job] = await jobsOfWorkflow();
    expect(job!.eventId).toBeNull();
  });
});

describe("every", () => {
  it("n'exécute la tâche qu'une fois par intervalle", async () => {
    let clock = 0;
    let runsCount = 0;
    const task = every(MINUTE, async () => { runsCount++; }, () => clock);

    await task();          // t = 0 : premier appel, exécuté
    clock = MINUTE - 1;
    await task();          // trop tôt
    clock = MINUTE;
    await task();          // intervalle écoulé

    expect(runsCount).toBe(2);
  });
});
