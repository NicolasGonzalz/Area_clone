// De bout en bout : un workflow validé et enregistré par le code de l'api (src/workflows), activé, détecté par le
// polling, puis exécuté par le moteur. Prouve que le worker lit exactement ce que l'api écrit.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { asc, eq, sql } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { jobs, runs, runSteps, triggerStates, users, workflowNodes, workflows } from "../src/db/schema.js";
import { createJobHandler } from "../src/engine/run.js";
import { processNextJob } from "../src/worker/jobs.js";
import { createPoller } from "../src/worker/polling.js";
import { createWorkflow } from "../src/workflows/store.js";
import type { WorkflowInput } from "../src/workflows/types.js";
import { validateWorkflow } from "../src/workflows/validate.js";
import { createTestService } from "./helpers/test-service.js";

afterAll(() => pool.end());

const userIds: string[] = [];
afterEach(async () => {
  for (const id of userIds.splice(0)) await db.delete(users).where(eq(users.id, id));
});

async function user() {
  const [created] = await db.insert(users)
    .values({ email: `flow-${randomUUID()}@area.test`, passwordHash: "x", termsAcceptedAt: new Date(), termsVersion: "test" })
    .returning({ id: users.id });
  userIds.push(created!.id);
  return created!.id;
}

const echo = (key: string, text: string) => ({ key, service: "test", type: "echo", config: { text } });

/** Comme l'activation de l'api : état de polling au curseur NULL, puis `enabled`. */
async function activate(workflowId: string) {
  const [trigger] = await db.select({ id: workflowNodes.id }).from(workflowNodes)
    .where(sql`${workflowNodes.workflowId} = ${workflowId} AND ${workflowNodes.kind} = 'trigger'`);
  await db.insert(triggerStates).values({ nodeId: trigger!.id });
  await db.update(workflows).set({ enabled: true }).where(eq(workflows.id, workflowId));
  return trigger!.id;
}

describe("workflow de l'api exécuté par le worker", () => {
  it("chaîne, condition et branches : chaque occurrence suit la bonne branche", async () => {
    const testService = createTestService();
    const registry = [testService.service];
    const input: WorkflowInput = {
      name: "Alerte",
      trigger: { service: "test", type: "manual", config: {} },
      steps: [echo("node_1", "Reçu : {{ trigger.text }}")],
      condition: {
        key: "check", ref: "trigger.number", operator: "greater_than", value: "10",
        then: [echo("big", "{{ node_1.text }} (grand)"), echo("big_2", "{{ big.text }} !")],
        else: [echo("small", "{{ node_1.text }} (petit)")],
      },
    };
    // Accepté par la validation de l'api, avec le même catalogue que le worker.
    expect(validateWorkflow(input, registry)).toEqual([]);
    const workflow = await createWorkflow(db, await user(), input);
    const triggerNodeId = await activate(workflow.id);

    const poller = createPoller({ registry, defaultIntervalMs: 60_000, log: () => undefined });
    const handler = createJobHandler({ registry });
    const makeDue = () => db.update(triggerStates).set({ nextPollAt: sql`now() - interval '1 second'` })
      .where(eq(triggerStates.nodeId, triggerNodeId));

    await poller.pollDue(); // baseline à l'activation
    testService.emit(
      { externalId: "a", output: { text: "alerte", number: 42 } },
      { externalId: "b", output: { text: "info", number: 3 } },
    );
    await makeDue();
    await poller.pollDue();
    while (await processNextJob(handler)) { /* exécute les deux jobs */ }

    const jobRows = await db.select().from(jobs).where(eq(jobs.workflowId, workflow.id)).orderBy(asc(jobs.createdAt));
    expect(jobRows.map((job) => job.status)).toEqual(["done", "done"]);
    const stepsOf = async (jobId: string) => {
      const [runRow] = await db.select().from(runs).where(eq(runs.jobId, jobId));
      expect(runRow!.status).toBe("success");
      const steps = await db.select().from(runSteps).where(eq(runSteps.runId, runRow!.id)).orderBy(asc(runSteps.position));
      return steps.map((step) => [step.nodeKey, step.output]);
    };
    expect(await stepsOf(jobRows[0]!.id)).toEqual([
      ["node_1", { text: "Reçu : alerte" }],
      ["check", { branch: "then", value: 42 }],
      ["big", { text: "Reçu : alerte (grand)" }],
      ["big_2", { text: "Reçu : alerte (grand) !" }],
    ]);
    expect(await stepsOf(jobRows[1]!.id)).toEqual([
      ["node_1", { text: "Reçu : info" }],
      ["check", { branch: "else", value: 3 }],
      ["small", { text: "Reçu : info (petit)" }],
    ]);
  });

  it("toute valeur de greater_than acceptée par l'api est comparable par le moteur", async () => {
    const testService = createTestService();
    const registry = [testService.service];
    for (const value of [" 10 ", "1e1", "-2.5"]) {
      const input: WorkflowInput = {
        name: "Seuil", trigger: { service: "test", type: "manual", config: {} }, steps: [],
        condition: { key: "check", ref: "trigger.number", operator: "greater_than", value, then: [echo("node_1", "ok")], else: [] },
      };
      expect(validateWorkflow(input, registry), value).toEqual([]);
      const workflow = await createWorkflow(db, await user(), input);
      await db.update(workflows).set({ enabled: true }).where(eq(workflows.id, workflow.id));
      await db.insert(jobs).values({ workflowId: workflow.id, payload: { text: "x", number: 12 } });
      await processNextJob(createJobHandler({ registry }));
      const [job] = await db.select().from(jobs).where(eq(jobs.workflowId, workflow.id));
      expect(job!.status, value).toBe("done");
    }
  });
});
