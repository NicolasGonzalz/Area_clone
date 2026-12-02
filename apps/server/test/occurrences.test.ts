// recordOccurrence sur le vrai Postgres : la dédup doit tenir même avec des appels concurrents.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { jobs, triggerEvents } from "../src/db/schema.js";
import { recordOccurrence } from "../src/triggers/occurrences.js";
import { seedWorkflow, type SeededWorkflow } from "./helpers/seed.js";

let seed: SeededWorkflow;
beforeEach(async () => { seed = await seedWorkflow(); });
afterEach(() => seed.cleanup());
afterAll(() => pool.end());

const target = () => ({ nodeId: seed.triggerNodeId, workflowId: seed.workflowId });
const jobsOfWorkflow = () => db.select().from(jobs).where(eq(jobs.workflowId, seed.workflowId));
const eventsOfNode = () => db.select().from(triggerEvents).where(eq(triggerEvents.nodeId, seed.triggerNodeId));

describe("recordOccurrence", () => {
  it("crée un job avec les sorties du déclencheur comme payload", async () => {
    const jobId = await recordOccurrence(db, target(), { externalId: "issue-1", output: { title: "Bug", number: 1 } });

    expect(jobId).not.toBeNull();
    const [job] = await jobsOfWorkflow();
    expect(job).toMatchObject({ id: jobId, status: "pending", payload: { title: "Bug", number: 1 } });
  });

  it("la même occurrence vue deux fois ne crée qu'un job", async () => {
    const occurrence = { externalId: "issue-1", output: {} };
    const first = await recordOccurrence(db, target(), occurrence);
    const second = await recordOccurrence(db, target(), occurrence);

    expect(first).not.toBeNull();
    expect(second).toBeNull();
    expect(await jobsOfWorkflow()).toHaveLength(1);
    expect(await eventsOfNode()).toHaveLength(1);
  });

  it("8 appels simultanés pour la même occurrence ne créent qu'un job", async () => {
    const occurrence = { externalId: `msg-${randomUUID()}`, output: {} };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => recordOccurrence(db, target(), occurrence)),
    );

    expect(results.filter((id) => id !== null)).toHaveLength(1);
    expect(await jobsOfWorkflow()).toHaveLength(1);
  });

  it("deux occurrences différentes créent deux jobs", async () => {
    await recordOccurrence(db, target(), { externalId: "issue-1", output: {} });
    await recordOccurrence(db, target(), { externalId: "issue-2", output: {} });

    expect(await jobsOfWorkflow()).toHaveLength(2);
  });

  it("s'annule avec la transaction de l'appelant", async () => {
    await db.transaction(async (tx) => {
      await recordOccurrence(tx, target(), { externalId: "issue-1", output: {} });
      tx.rollback(); // par exemple : la mise à jour du curseur échoue
    }).catch(() => undefined);

    expect(await eventsOfNode()).toHaveLength(0);
    expect(await jobsOfWorkflow()).toHaveLength(0);
  });

  it("n'enregistre pas l'événement si le job ne peut pas être créé", async () => {
    const unknownWorkflow = { nodeId: seed.triggerNodeId, workflowId: randomUUID() }; // viole la clé étrangère
    await expect(recordOccurrence(db, unknownWorkflow, { externalId: "issue-1", output: {} })).rejects.toThrow();

    // Sinon l'occurrence serait marquée « déjà vue » sans avoir jamais été exécutée.
    expect(await eventsOfNode()).toHaveLength(0);
  });
});
