// ENG-RETRY de bout en bout sur le vrai Postgres : politique, reprise d'un run sans refaire les effets, dead letter,
// worker tué, rejeu par l'API. Le service de ce fichier compte chaque effet et la clé d'idempotence reçue.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../src/db/client.js";
import { jobs, runSteps, runs, workflowNodes, workflows } from "../src/db/schema.js";
import { createSession } from "../src/auth/sessions.js";
import { createJobHandler } from "../src/engine/run.js";
import type { CallContext, Reaction, Service } from "../src/services/types.js";
import { JobError } from "../src/worker/errors.js";
import { failInterruptedJobs, processNextJob } from "../src/worker/jobs.js";
import {
  DEFAULT_RETRY_POLICY, describePolicy, isTransient, NO_RETRY, retryDelayMs, retryPolicyFromEnv, shouldRetry, type RetryPolicy,
} from "../src/worker/retry.js";
import { deactivateWorkflow } from "../src/workflows/store.js";
import { buildTestApp } from "./helpers/app.js";
import { seedWorkflow, type SeededWorkflow } from "./helpers/seed.js";

afterAll(() => pool.end());

describe("politique de retry", () => {
  it("attentes croissantes, plafonnées", () => {
    const policy: RetryPolicy = { maxAttempts: 5, baseDelayMs: 1000, multiplier: 3, maxDelayMs: 5000 };
    expect([1, 2, 3, 4].map((attempts) => retryDelayMs(policy, attempts))).toEqual([1000, 3000, 5000, 5000]);
    expect(describePolicy(DEFAULT_RETRY_POLICY)).toBe("4 tentatives au plus, attente avant chaque nouvel essai : 30 s, 1 min, 2 min");
    expect(describePolicy(NO_RETRY)).toBe("aucun nouvel essai");
  });

  it("ne réessaie que les erreurs passagères, et un nombre borné de fois", () => {
    for (const code of ["service_timeout", "interrupted", "discord_unreachable", "weather_unavailable", "github_rate_limited", "database_error"]) {
      expect(isTransient(code), code).toBe(true);
    }
    for (const code of ["missing_value", "invalid_config", "discord_channel_not_owned", "weather_not_configured", "github_unauthorized", "internal_error"]) {
      expect(isTransient(code), code).toBe(false);
    }
    expect(shouldRetry(DEFAULT_RETRY_POLICY, "service_timeout", 3)).toBe(true);
    expect(shouldRetry(DEFAULT_RETRY_POLICY, "service_timeout", 4)).toBe(false);
  });

  it("se règle par l'environnement, et refuse une valeur invalide", () => {
    expect(retryPolicyFromEnv({})).toEqual(DEFAULT_RETRY_POLICY);
    expect(retryPolicyFromEnv({ RETRY_MAX_ATTEMPTS: "2", RETRY_BASE_DELAY_MS: "5000", RETRY_MULTIPLIER: "1.5", RETRY_MAX_DELAY_MS: "60000" }))
      .toEqual({ maxAttempts: 2, baseDelayMs: 5000, multiplier: 1.5, maxDelayMs: 60_000 });
    for (const env of [{ RETRY_MAX_ATTEMPTS: "0" }, { RETRY_MAX_ATTEMPTS: "deux" }, { RETRY_MULTIPLIER: "0.5" },
      { RETRY_BASE_DELAY_MS: "10000", RETRY_MAX_DELAY_MS: "1000" }]) {
      expect(() => retryPolicyFromEnv(env), JSON.stringify(env)).toThrow();
    }
  });
});

// ===== Avec la base =====

/** Service à effets comptés. `flaky` échoue avec `failure.code` tant que `failure.code` est défini. */
function effectService() {
  const effects: { node: string; key: string | undefined }[] = [];
  const failure: { code?: string } = {};
  const params = z.strictObject({ label: z.string() });
  const effect: Reaction<typeof params> = {
    type: "effect", name: { fr: "e", en: "e" }, description: { fr: "e", en: "e" }, params,
    outputs: [{ key: "done", type: "string", description: { fr: "d", en: "d" } }],
    async execute(config, { idempotencyKey }: CallContext) {
      effects.push({ node: config.label, key: idempotencyKey });
      return { done: config.label };
    },
  };
  const flaky: Reaction<typeof params> = {
    ...effect, type: "flaky",
    async execute(config, context) {
      if (failure.code) throw new JobError(failure.code);
      return effect.execute(config, context);
    },
  };
  const service: Service = { id: "fx", name: { fr: "fx", en: "fx" }, auth: "api_key", actions: [], reactions: [effect, flaky] };
  return { service, effects, failure };
}

const seeds: SeededWorkflow[] = [];
afterEach(async () => {
  await Promise.all(seeds.splice(0).map((seed) => seed.cleanup()));
});

/** Workflow activé : node_1 (effet), node_2 (échoue tant qu'on le veut), node_3 (effet). Un job en file. */
async function threeStepJob() {
  const seed = await seedWorkflow();
  seeds.push(seed);
  await db.update(workflows).set({ enabled: true }).where(eq(workflows.id, seed.workflowId));
  await db.insert(workflowNodes).values(["effect", "flaky", "effect"].map((type, index) => ({
    workflowId: seed.workflowId, key: `node_${index + 1}`, position: index + 2, kind: "reaction" as const,
    service: "fx", type, config: { label: `node_${index + 1}` },
  })));
  const [job] = await db.insert(jobs).values({ workflowId: seed.workflowId, payload: {} }).returning({ id: jobs.id });
  return { seed, jobId: job!.id };
}

const jobOf = async (id: string) => (await db.select().from(jobs).where(eq(jobs.id, id)))[0]!;
const runsOf = (jobId: string) => db.select().from(runs).where(eq(runs.jobId, jobId));
const stepsOf = async (runId: string) => (await db.select().from(runSteps).where(eq(runSteps.runId, runId)).orderBy(asc(runSteps.position)))
  .map((step) => [step.nodeKey, step.status, step.error]);
const makeDue = (id: string) => db.update(jobs).set({ runAt: sql`now() - interval '1 second'` }).where(eq(jobs.id, id));
const secondsUntil = async (id: string) =>
  (await db.select({ s: sql<number>`extract(epoch from (${jobs.runAt} - now()))::float` }).from(jobs).where(eq(jobs.id, id)))[0]!.s;

const policy: RetryPolicy = { maxAttempts: 3, baseDelayMs: 60_000, multiplier: 2, maxDelayMs: 600_000 };

describe("reprise d'un run après un échec passager", () => {
  it("remet le job dans la file avec un délai, puis reprend le run sans refaire l'effet déjà fait", async () => {
    const fx = effectService();
    const handler = createJobHandler({ registry: [fx.service] });
    const { jobId } = await threeStepJob();

    fx.failure.code = "fx_unreachable";
    const reports: unknown[] = [];
    expect(await processNextJob(handler, policy, (failure) => reports.push(failure))).toBe(true);
    expect(reports).toEqual([{ jobId, attempts: 1, error: "fx_unreachable", next: "retry", delayMs: 60_000 }]);
    let job = await jobOf(jobId);
    expect(job).toMatchObject({ status: "pending", attempts: 1, error: "fx_unreachable", lockedAt: null });
    expect(await secondsUntil(jobId)).toBeGreaterThan(55); // 1 min avant le 2e essai
    const [run] = await runsOf(jobId);
    expect(run!.status).toBe("running"); // le run attend la tentative suivante

    // Deuxième essai, encore en panne : attente doublée.
    await makeDue(jobId);
    await processNextJob(handler, policy);
    expect(await secondsUntil(jobId)).toBeGreaterThan(115);

    // Le service revient : le run reprend au nœud en échec.
    fx.failure.code = undefined;
    await makeDue(jobId);
    await processNextJob(handler, policy);
    job = await jobOf(jobId);
    expect(job).toMatchObject({ status: "done", attempts: 3, error: null });
    expect(await runsOf(jobId)).toHaveLength(1); // toujours le même run
    expect((await runsOf(jobId))[0]!.status).toBe("success");
    expect(await stepsOf(run!.id)).toEqual([
      ["node_1", "success", null],
      ["node_2", "failed", "fx_unreachable"],
      ["node_2", "failed", "fx_unreachable"],
      ["node_2", "success", null],
      ["node_3", "success", null],
    ]);
    // node_1 n'a eu son effet qu'une fois, malgré trois tentatives.
    expect(fx.effects.map((effect) => effect.node)).toEqual(["node_1", "node_2", "node_3"]);
  });

  it("chaque nœud reçoit une clé d'idempotence stable (run + nœud)", async () => {
    const fx = effectService();
    const { jobId } = await threeStepJob();
    await processNextJob(createJobHandler({ registry: [fx.service] }), policy);
    const [run] = await runsOf(jobId);
    expect(fx.effects.map((effect) => effect.key)).toEqual([`${run!.id}:node_1`, `${run!.id}:node_2`, `${run!.id}:node_3`]);
  });

  it("tentatives épuisées : dead letter (job failed, run failed), avec la dernière erreur", async () => {
    const fx = effectService();
    const handler = createJobHandler({ registry: [fx.service] });
    const { jobId } = await threeStepJob();
    fx.failure.code = "service_timeout";
    for (let attempt = 0; attempt < policy.maxAttempts; attempt++) {
      await makeDue(jobId);
      await processNextJob(handler, policy);
    }
    expect(await jobOf(jobId)).toMatchObject({ status: "failed", attempts: 3, error: "service_timeout" });
    expect((await runsOf(jobId))[0]!.status).toBe("failed");
    expect(await processNextJob(handler, policy)).toBe(false); // plus rien dans la file
  });

  it("une erreur qui ne se corrige pas seule part en dead letter tout de suite, sans nouvel essai", async () => {
    const fx = effectService();
    const { jobId } = await threeStepJob();
    fx.failure.code = "weather_not_configured";
    const reports: unknown[] = [];
    await processNextJob(createJobHandler({ registry: [fx.service] }), policy, (failure) => reports.push(failure));
    expect(reports).toEqual([{ jobId, attempts: 1, error: "weather_not_configured", next: "dead_letter" }]);
    expect(await jobOf(jobId)).toMatchObject({ status: "failed", attempts: 1, error: "weather_not_configured" });
  });

  it("worker tué en plein run : le job est remis dans la file, puis repris sans refaire les étapes faites", async () => {
    const fx = effectService();
    const { jobId, seed } = await threeStepJob();
    // État laissé par un worker tué après node_1 : job `running` au bail périmé, run ouvert, node_1 enregistré.
    await db.update(jobs).set({ status: "running", attempts: 1, lockedAt: sql`now() - interval '1 hour'` }).where(eq(jobs.id, jobId));
    const [run] = await db.insert(runs).values({ workflowId: seed.workflowId, jobId, status: "running" }).returning({ id: runs.id });
    await db.insert(runSteps).values({
      runId: run!.id, nodeKey: "node_1", service: "fx", type: "effect", position: 1, status: "success",
      input: { label: "node_1" }, output: { done: "node_1" }, startedAt: new Date(), finishedAt: new Date(),
    });

    expect(await failInterruptedJobs(60_000, policy)).toBeGreaterThanOrEqual(1);
    expect(await jobOf(jobId)).toMatchObject({ status: "pending", error: "interrupted" });
    await makeDue(jobId);
    await processNextJob(createJobHandler({ registry: [fx.service] }), policy);

    expect(await jobOf(jobId)).toMatchObject({ status: "done" });
    expect(fx.effects.map((effect) => effect.node)).toEqual(["node_2", "node_3"]); // node_1 n'est pas refait
    expect(await stepsOf(run!.id)).toEqual([["node_1", "success", null], ["node_2", "success", null], ["node_3", "success", null]]);
  });

  it("désactiver le workflow pendant l'attente d'un nouvel essai annule le job et clôt son run", async () => {
    const fx = effectService();
    const { jobId, seed } = await threeStepJob();
    fx.failure.code = "fx_unreachable";
    await processNextJob(createJobHandler({ registry: [fx.service] }), policy);
    expect((await runsOf(jobId))[0]!.status).toBe("running");
    await db.transaction((tx) => deactivateWorkflow(tx, seed.workflowId));
    expect(await jobOf(jobId)).toMatchObject({ status: "failed", error: "workflow_disabled" });
    const [run] = await runsOf(jobId);
    expect(run!.status).toBe("failed");
    expect(run!.finishedAt).not.toBeNull();
  });

  it("un nœud modifié entre deux essais (même clé, autre type) est réexécuté, pas réutilisé", async () => {
    const fx = effectService();
    const handler = createJobHandler({ registry: [fx.service] });
    const { jobId, seed } = await threeStepJob();
    fx.failure.code = "fx_unreachable";
    await processNextJob(handler, policy); // node_1 réussi, node_2 en échec
    // node_1 change de type sous la même clé (workflow modifié avant un rejeu).
    await db.update(workflowNodes).set({ type: "flaky" })
      .where(sql`${workflowNodes.workflowId} = ${seed.workflowId} AND ${workflowNodes.key} = 'node_1'`);
    fx.failure.code = undefined;
    await makeDue(jobId);
    await processNextJob(handler, policy);
    expect(await jobOf(jobId)).toMatchObject({ status: "done" });
    expect(fx.effects.map((effect) => effect.node)).toEqual(["node_1", "node_1", "node_2", "node_3"]);
  });

  it("un worker qui a perdu le job (bail repris ailleurs) n'écrit plus d'étape ni ne clôt le job", async () => {
    const params = z.strictObject({ label: z.string() });
    const ref: { jobId?: string } = {};
    const stolen: Reaction<typeof params> = {
      type: "effect", name: { fr: "e", en: "e" }, description: { fr: "e", en: "e" }, params, outputs: [],
      async execute() {
        // Pendant l'appel, un autre worker reprend le job (bail expiré) : la prise de celui-ci n'est plus la bonne.
        await db.update(jobs).set({ claimId: sql`gen_random_uuid()` }).where(eq(jobs.id, ref.jobId!));
        return {};
      },
    };
    const service: Service = { id: "fx", name: { fr: "fx", en: "fx" }, auth: "api_key", actions: [], reactions: [stolen] };
    const { jobId } = await threeStepJob();
    ref.jobId = jobId;
    await processNextJob(createJobHandler({ registry: [service] }), policy);

    const [run] = await runsOf(jobId);
    expect(await stepsOf(run!.id)).toEqual([]); // aucune étape écrite par le worker évincé
    expect(await jobOf(jobId)).toMatchObject({ status: "running" }); // le job reste à l'autre prise
  });

  it("sans politique de retry, un job interrompu part en dead letter (comportement d'avant)", async () => {
    const { jobId } = await threeStepJob();
    await db.update(jobs).set({ status: "running", attempts: 1, lockedAt: sql`now() - interval '1 hour'` }).where(eq(jobs.id, jobId));
    await failInterruptedJobs(60_000);
    expect(await jobOf(jobId)).toMatchObject({ status: "failed", error: "interrupted" });
  });
});

describe("dead letter par l'API (GET /dead-letters, POST /dead-letters/{jobId}/replay)", () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildTestApp();
  });
  afterAll(() => app.close());

  const headersOf = async (userId: string) => ({ authorization: `Bearer ${(await createSession(db, userId)).token}` });

  it("liste le job épuisé ; une fois la cause corrigée, le rejeu le termine sans refaire node_1", async () => {
    const fx = effectService();
    const handler = createJobHandler({ registry: [fx.service] });
    const { jobId, seed } = await threeStepJob();
    const headers = await headersOf(seed.userId);
    fx.failure.code = "fx_unavailable";
    for (let attempt = 0; attempt < policy.maxAttempts; attempt++) {
      await makeDue(jobId);
      await processNextJob(handler, policy);
    }

    const list = await app.inject({ method: "GET", url: "/dead-letters", headers });
    expect(list.statusCode).toBe(200);
    const [dead] = list.json();
    const [run] = await runsOf(jobId);
    expect(dead).toMatchObject({ job_id: jobId, workflow_id: seed.workflowId, workflow_name: "test", error: "fx_unavailable", attempts: 3, run_id: run!.id });
    expect(dead.failed_at).not.toBeNull();

    // La cause est corrigée, puis le job est rejoué.
    fx.failure.code = undefined;
    const replay = await app.inject({ method: "POST", url: `/dead-letters/${jobId}/replay`, headers });
    expect(replay.statusCode).toBe(202);
    expect(replay.json()).toEqual({ job_id: jobId, run_id: run!.id });
    expect(await jobOf(jobId)).toMatchObject({ status: "pending", attempts: 0, error: null });
    expect((await runsOf(jobId))[0]!.status).toBe("running");

    await processNextJob(handler, policy);
    expect(await jobOf(jobId)).toMatchObject({ status: "done" });
    expect((await runsOf(jobId))[0]!.status).toBe("success");
    expect(fx.effects.map((effect) => effect.node)).toEqual(["node_1", "node_2", "node_3"]); // node_1 une seule fois
    expect((await app.inject({ method: "GET", url: "/dead-letters", headers })).json()).toEqual([]);
  });

  it("le job d'un autre utilisateur, un job réussi ou inconnu : 404 ; workflow désactivé : 422", async () => {
    const fx = effectService();
    const { jobId, seed } = await threeStepJob();
    fx.failure.code = "missing_value";
    await processNextJob(createJobHandler({ registry: [fx.service] }), policy);

    const stranger = await seedWorkflow();
    seeds.push(stranger);
    const strangerHeaders = await headersOf(stranger.userId);
    expect((await app.inject({ method: "GET", url: "/dead-letters", headers: strangerHeaders })).json()).toEqual([]);
    expect((await app.inject({ method: "POST", url: `/dead-letters/${jobId}/replay`, headers: strangerHeaders })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/dead-letters/${randomUUID()}/replay`, headers: await headersOf(seed.userId) })).statusCode).toBe(404);

    await db.update(workflows).set({ enabled: false }).where(eq(workflows.id, seed.workflowId));
    const disabled = await app.inject({ method: "POST", url: `/dead-letters/${jobId}/replay`, headers: await headersOf(seed.userId) });
    expect(disabled.statusCode).toBe(422);
    expect(disabled.json().error).toBe("workflow_disabled");
    expect(await jobOf(jobId)).toMatchObject({ status: "failed" });
  });

  it("un job annulé par une désactivation n'est pas une dead letter", async () => {
    const { jobId, seed } = await threeStepJob();
    await db.update(jobs).set({ status: "failed", error: "workflow_disabled" }).where(eq(jobs.id, jobId));
    expect((await app.inject({ method: "GET", url: "/dead-letters", headers: await headersOf(seed.userId) })).json()).toEqual([]);
  });

  it("exige une session (401)", async () => {
    expect((await app.inject({ method: "GET", url: "/dead-letters" })).statusCode).toBe(401);
  });
});
