// File de jobs sur le vrai Postgres : prise concurrente, échec d'un job, jobs interrompus, purge.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { PgInsertValue } from "drizzle-orm/pg-core";
import { db, pool } from "../src/db/client.js";
import { jobs, runs, triggerEvents } from "../src/db/schema.js";
import {
  claimNextJob, drainJobs, failInterruptedJobs, finishJob, processNextJob, purgeOldEvents, type ClaimedJob,
} from "../src/worker/jobs.js";
import { every } from "../src/worker/periodic.js";
import { seedWorkflow, type SeededWorkflow } from "./helpers/seed.js";

let seed: SeededWorkflow;
beforeEach(async () => { seed = await seedWorkflow(); });
afterEach(() => seed.cleanup());
afterAll(() => pool.end());

const MINUTE = 60_000;
const jobsOfWorkflow = () => db.select().from(jobs).where(eq(jobs.workflowId, seed.workflowId));

// PgInsertValue accepte aussi du SQL (ex. `now() - interval '11 minutes'`) pour les dates.
async function insertJobs(count: number, values: Partial<PgInsertValue<typeof jobs>> = {}) {
  const rows = Array.from({ length: count }, () => ({ workflowId: seed.workflowId, payload: {}, ...values }));
  return db.insert(jobs).values(rows).returning({ id: jobs.id });
}

describe("prise des jobs", () => {
  it("8 workers en parallèle traitent chaque job exactement une fois", async () => {
    await insertJobs(40);
    const seen = new Map<string, number>();
    const handler = async (job: ClaimedJob) => {
      seen.set(job.id, (seen.get(job.id) ?? 0) + 1);
      await new Promise((resolve) => setTimeout(resolve, 5)); // laisse les autres workers tenter le même job
    };

    await drainJobs(handler, 8, new AbortController().signal);

    expect(seen.size).toBe(40);
    expect([...seen.values()].every((count) => count === 1)).toBe(true);
    const rows = await jobsOfWorkflow();
    expect(rows.every((job) => job.status === "done" && job.attempts === 1 && job.lockedAt === null)).toBe(true);
  });

  it("ne prend pas un job prévu plus tard", async () => {
    await insertJobs(1, { runAt: sql`now() + interval '1 hour'` });
    expect(await claimNextJob()).toBeNull();
  });

  it("passe le job pris à running avant de rendre la main", async () => {
    const [inserted] = await insertJobs(1);
    const job = await claimNextJob();

    expect(job).toMatchObject({ id: inserted!.id, attempts: 1 });
    const [row] = await jobsOfWorkflow();
    expect(row!.status).toBe("running");
    expect(row!.lockedAt).not.toBeNull();
  });
});

describe("fin d'un job", () => {
  it("un job qui lève une erreur passe failed avec son message, sans arrêter le worker", async () => {
    await insertJobs(1);

    const processed = await processNextJob(async () => { throw new Error("gmail_unreachable"); });

    expect(processed).toBe(true);
    const [row] = await jobsOfWorkflow();
    expect(row).toMatchObject({ status: "failed", error: "gmail_unreachable", lockedAt: null });
  });

  it("renvoie false quand la file est vide", async () => {
    expect(await processNextJob(async () => undefined)).toBe(false);
  });

  it("ne réécrit pas un job qui n'est plus running", async () => {
    const [inserted] = await insertJobs(1, { status: "failed", error: "interrupted" });
    expect(await finishJob(inserted!.id, { status: "done" })).toBe(false);
    const [row] = await jobsOfWorkflow();
    expect(row).toMatchObject({ status: "failed", error: "interrupted" });
  });
});

describe("jobs interrompus", () => {
  it("marque failed un job running depuis trop longtemps, et son run avec lui", async () => {
    const [stale] = await insertJobs(1, { status: "running", lockedAt: sql`now() - interval '11 minutes'` });
    const [alive] = await insertJobs(1, { status: "running", lockedAt: sql`now() - interval '1 minute'` });
    await db.insert(runs).values({ workflowId: seed.workflowId, jobId: stale!.id, status: "running" });

    expect(await failInterruptedJobs(10 * MINUTE)).toBe(1);

    const rows = await jobsOfWorkflow();
    expect(rows.find((job) => job.id === stale!.id)).toMatchObject({ status: "failed", error: "interrupted", lockedAt: null });
    expect(rows.find((job) => job.id === alive!.id)).toMatchObject({ status: "running" }); // worker vivant : intact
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
