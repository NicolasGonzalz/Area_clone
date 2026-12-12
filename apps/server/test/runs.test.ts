// Historique des exécutions (#36) de bout en bout : runs écrits par le moteur du worker, lus par HTTP.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { jobs, runs, runSteps, workflowNodes, workflows } from "../src/db/schema.js";
import { contractSchemas } from "../src/api/contract.js";
import { createSession } from "../src/auth/sessions.js";
import { createJobHandler } from "../src/engine/run.js";
import { processNextJob } from "../src/worker/jobs.js";
import { buildTestApp } from "./helpers/app.js";
import { seedWorkflow, type SeededWorkflow } from "./helpers/seed.js";
import { createTestService } from "./helpers/test-service.js";

let app: FastifyInstance;
beforeAll(async () => {
  app = await buildTestApp({ services: [createTestService().service] });
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const seeds: SeededWorkflow[] = [];
afterEach(async () => {
  await Promise.all(seeds.splice(0).map((seed) => seed.cleanup()));
});

const ajv = new Ajv({ strict: true });
ajvFormats.default(ajv);
for (const schema of contractSchemas) ajv.addSchema(schema);
const matchesContract = (name: string, value: unknown) => {
  const validate = ajv.getSchema(name)!;
  const valid = validate(value);
  if (!valid) console.error(name, validate.errors);
  return valid;
};

/** Un workflow activé avec son propriétaire connecté (session mobile). */
async function ownedWorkflow() {
  const seed = await seedWorkflow();
  seeds.push(seed);
  await db.update(workflows).set({ enabled: true }).where(eq(workflows.id, seed.workflowId));
  const { token } = await createSession(db, seed.userId);
  return { ...seed, headers: { authorization: `Bearer ${token}` } };
}

/** Un job mis en file puis exécuté par le vrai moteur, avec le service de test. */
async function execute(workflowId: string, payload: Record<string, unknown>) {
  const testService = createTestService();
  await db.insert(jobs).values({ workflowId, payload });
  expect(await processNextJob(createJobHandler({ registry: [testService.service] }))).toBe(true);
}

/** Un run inséré directement, à la date voulue (texte Postgres, à la microseconde). */
async function insertRun(workflowId: string, startedAt: string, status: "running" | "success" | "failed" = "success") {
  const [job] = await db.insert(jobs).values({ workflowId, payload: {}, status: "done" }).returning({ id: jobs.id });
  const [run] = await db.insert(runs).values({
    workflowId, jobId: job!.id, status, startedAt: sql`${startedAt}::timestamptz`,
    finishedAt: status === "running" ? null : sql`${startedAt}::timestamptz + interval '1 second'`,
  }).returning({ id: runs.id });
  return run!.id;
}

const list = (headers: Record<string, string>, workflowId: string, query = "") =>
  app.inject({ method: "GET", url: `/workflows/${workflowId}/runs${query}`, headers });
const detail = (headers: Record<string, string>, runId: string) => app.inject({ method: "GET", url: `/runs/${runId}`, headers });

describe("GET /workflows/{id}/runs", () => {
  it("liste les runs du plus récent au plus ancien, au format Run du contrat", async () => {
    const owner = await ownedWorkflow();
    const older = await insertRun(owner.workflowId, "2026-12-10T08:00:00.000001Z", "failed");
    const newer = await insertRun(owner.workflowId, "2026-12-11T08:00:00Z", "running");

    const response = await list(owner.headers, owner.workflowId);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.map((run: { id: string }) => run.id)).toEqual([newer, older]);
    expect(body[0]).toEqual({
      id: newer, workflow_id: owner.workflowId, status: "running", started_at: "2026-12-11T08:00:00.000000Z", finished_at: null,
    });
    expect(body[1]).toMatchObject({ status: "failed", finished_at: "2026-12-10T08:00:01.000001Z" });
    for (const run of body) expect(matchesContract("Run", run)).toBe(true);
  });

  it("pagine avec limit et before, sans sauter deux runs démarrés dans la même milliseconde", async () => {
    const owner = await ownedWorkflow();
    // Même milliseconde, microsecondes différentes : un Date JavaScript ne les distinguerait pas.
    const ids = [];
    for (const micro of ["003", "002", "001"]) ids.push(await insertRun(owner.workflowId, `2026-12-11T08:00:00.123${micro}Z`));

    const first = (await list(owner.headers, owner.workflowId, "?limit=1")).json();
    expect(first.map((run: { id: string }) => run.id)).toEqual([ids[0]]);
    expect(first[0].started_at).toBe("2026-12-11T08:00:00.123003Z");
    const second = (await list(owner.headers, owner.workflowId, `?limit=1&before=${encodeURIComponent(first[0].started_at)}`)).json();
    expect(second.map((run: { id: string }) => run.id)).toEqual([ids[1]]);
    const rest = (await list(owner.headers, owner.workflowId, `?before=${encodeURIComponent(second[0].started_at)}`)).json();
    expect(rest.map((run: { id: string }) => run.id)).toEqual([ids[2]]);
  });

  it("renvoie au plus 20 runs sans limit", async () => {
    const owner = await ownedWorkflow();
    for (let day = 1; day <= 22; day += 1) await insertRun(owner.workflowId, `2026-11-${String(day).padStart(2, "0")}T08:00:00Z`);
    const body = (await list(owner.headers, owner.workflowId)).json();
    expect(body).toHaveLength(20);
    expect(body[0].started_at).toBe("2026-11-22T08:00:00.000000Z");
  });

  it("refuse une limite hors de 1 à 100 et une date invalide (400)", async () => {
    const owner = await ownedWorkflow();
    for (const query of ["?limit=0", "?limit=101", "?limit=abc", "?before=hier", "?before=0000-01-01T00:00:00Z"]) {
      const response = await list(owner.headers, owner.workflowId, query);
      expect(response.statusCode, query).toBe(400);
      expect(matchesContract("Error", response.json())).toBe(true);
    }
  });

  it("le workflow d'un autre utilisateur est introuvable (404), comme un workflow inconnu", async () => {
    const owner = await ownedWorkflow();
    const stranger = await ownedWorkflow();
    await insertRun(owner.workflowId, "2026-12-11T08:00:00Z");
    for (const id of [owner.workflowId, "00000000-0000-4000-8000-000000000000"]) {
      const response = await list(stranger.headers, id);
      expect(response.statusCode).toBe(404);
      expect(response.json().error).toBe("not_found");
    }
  });

  it("exige une session (401)", async () => {
    const owner = await ownedWorkflow();
    expect((await list({}, owner.workflowId)).statusCode).toBe(401);
  });
});

describe("GET /runs/{id}", () => {
  it("renvoie les étapes exécutées par le moteur, dans l'ordre, au format RunDetail du contrat", async () => {
    const owner = await ownedWorkflow();
    await db.insert(workflowNodes).values([
      { workflowId: owner.workflowId, key: "node_1", position: 2, kind: "reaction", service: "test", type: "echo", config: { text: "Reçu : {{ trigger.text }}" } },
      { workflowId: owner.workflowId, key: "check", position: 3, kind: "condition", config: { ref: "trigger.number", operator: "greater_than", value: "10" } },
      { workflowId: owner.workflowId, key: "big", position: 4, kind: "reaction", branch: "then", service: "test", type: "echo", config: { text: "grand" } },
      { workflowId: owner.workflowId, key: "small", position: 5, kind: "reaction", branch: "else", service: "test", type: "fail", config: { code: "boom" } },
    ]);
    await execute(owner.workflowId, { text: "alerte", number: 3 });
    const [runId] = (await list(owner.headers, owner.workflowId)).json().map((run: { id: string }) => run.id);

    const response = await detail(owner.headers, runId);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(matchesContract("RunDetail", body)).toBe(true);
    expect(body).toMatchObject({ id: runId, workflow_id: owner.workflowId, status: "failed" });
    expect(body.finished_at).not.toBeNull();
    expect(body.steps).toEqual([
      { node_key: "node_1", service: "test", type: "echo", status: "success", input: { text: "Reçu : alerte" }, output: { text: "Reçu : alerte" }, error: null },
      { node_key: "check", service: null, type: null, status: "success", input: { ref: "trigger.number", operator: "greater_than", value: "10" }, output: { branch: "else", value: 3 }, error: null },
      { node_key: "small", service: "test", type: "fail", status: "failed", input: { code: "boom" }, output: null, error: "boom" },
    ]);
  });

  it("le run d'un autre utilisateur est introuvable (404), comme un run inconnu", async () => {
    const owner = await ownedWorkflow();
    const stranger = await ownedWorkflow();
    const runId = await insertRun(owner.workflowId, "2026-12-11T08:00:00Z");
    for (const id of [runId, "00000000-0000-4000-8000-000000000000"]) {
      const response = await detail(stranger.headers, id);
      expect(response.statusCode).toBe(404);
      expect(matchesContract("Error", response.json())).toBe(true);
    }
    expect((await detail({}, runId)).statusCode).toBe(401);
    expect((await detail(owner.headers, "pas-un-uuid")).statusCode).toBe(400);
  });

  it("un run sans étape (en cours) renvoie une liste vide", async () => {
    const owner = await ownedWorkflow();
    const runId = await insertRun(owner.workflowId, "2026-12-11T08:00:00Z", "running");
    const body = (await detail(owner.headers, runId)).json();
    expect(body).toMatchObject({ status: "running", finished_at: null, steps: [] });
    expect(matchesContract("RunDetail", body)).toBe(true);
    expect(await db.select().from(runSteps).where(eq(runSteps.runId, runId))).toEqual([]);
  });
});
