// recordOccurrence sur le vrai Postgres : la dédup doit tenir même avec des appels concurrents.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq, TransactionRollbackError } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { jobs, triggerEvents } from "../src/db/schema.js";
import type { Occurrence } from "../src/services/types.js";
import { recordOccurrence } from "../src/triggers/occurrences.js";
import { seedWorkflow, type SeededWorkflow } from "./helpers/seed.js";

let seed: SeededWorkflow;
beforeEach(async () => { seed = await seedWorkflow(); });
afterEach(() => seed.cleanup());
afterAll(() => pool.end());

const record = (occurrence: Occurrence, executor = db as Parameters<typeof recordOccurrence>[0]) =>
  recordOccurrence(executor, seed.triggerNodeId, occurrence);
const jobsOfWorkflow = () => db.select().from(jobs).where(eq(jobs.workflowId, seed.workflowId));
const eventsOfNode = () => db.select().from(triggerEvents).where(eq(triggerEvents.nodeId, seed.triggerNodeId));

describe("recordOccurrence", () => {
  it("crée un job pour le workflow du nœud, avec les sorties du déclencheur comme payload", async () => {
    const jobId = await record({ externalId: "issue-1", output: { title: "Bug", number: 1 } });

    expect(jobId).not.toBeNull();
    const [job] = await jobsOfWorkflow();
    expect(job).toMatchObject({ id: jobId, workflowId: seed.workflowId, status: "pending", payload: { title: "Bug", number: 1 } });
  });

  it("la même occurrence vue deux fois ne crée qu'un job", async () => {
    const occurrence = { externalId: "issue-1", output: {} };
    const first = await record(occurrence);
    const second = await record(occurrence);

    expect(first).not.toBeNull();
    expect(second).toBeNull();
    expect(await jobsOfWorkflow()).toHaveLength(1);
    expect(await eventsOfNode()).toHaveLength(1);
  });

  it("8 appels simultanés pour la même occurrence ne créent qu'un job", async () => {
    const occurrence = { externalId: `msg-${randomUUID()}`, output: {} };
    const results = await Promise.all(Array.from({ length: 8 }, () => record(occurrence)));

    expect(results.filter((id) => id !== null)).toHaveLength(1);
    expect(await jobsOfWorkflow()).toHaveLength(1);
  });

  it("deux occurrences différentes créent deux jobs", async () => {
    await record({ externalId: "issue-1", output: {} });
    await record({ externalId: "issue-2", output: {} });

    expect(await jobsOfWorkflow()).toHaveLength(2);
  });

  it("est validée avec la transaction de l'appelant", async () => {
    const jobId = await db.transaction((tx) => record({ externalId: "issue-1", output: {} }, tx));

    expect(jobId).not.toBeNull();
    expect(await jobsOfWorkflow()).toHaveLength(1);
  });

  it("est annulée avec la transaction de l'appelant", async () => {
    let jobId: string | null = null;
    await expect(db.transaction(async (tx) => {
      jobId = await record({ externalId: "issue-1", output: {} }, tx);
      tx.rollback(); // par exemple : la mise à jour du curseur échoue
    })).rejects.toThrow(TransactionRollbackError); // et non une erreur de recordOccurrence

    expect(jobId).not.toBeNull();
    expect(await eventsOfNode()).toHaveLength(0);
    expect(await jobsOfWorkflow()).toHaveLength(0);
  });

  it("n'enregistre pas l'événement si le job ne peut pas être créé", async () => {
    // Un payload qui ne se convertit pas en JSON fait échouer l'INSERT du job, après celui de l'événement.
    const unserializable = { externalId: "issue-1", output: { big: 1n } as unknown as Occurrence["output"] };
    await expect(record(unserializable)).rejects.toThrow();

    // Sinon l'occurrence serait marquée « déjà vue » sans avoir jamais été exécutée.
    expect(await eventsOfNode()).toHaveLength(0);
  });

  it("refuse un nœud qui n'est pas un déclencheur connu", async () => {
    await expect(recordOccurrence(db, randomUUID(), { externalId: "issue-1", output: {} })).rejects.toThrow(/inconnu/);
    expect(await eventsOfNode()).toHaveLength(0);
  });

  it("retire les caractères NUL, que Postgres refuse", async () => {
    const jobId = await record({ externalId: "mail-\u00001", output: { subject: "a\u0000b", size: 3 } });

    expect(jobId).not.toBeNull();
    const [event] = await eventsOfNode();
    expect(event!.externalId).toBe("mail-1");
    const [job] = await jobsOfWorkflow();
    expect(job!.payload).toEqual({ subject: "ab", size: 3 });
  });
});
