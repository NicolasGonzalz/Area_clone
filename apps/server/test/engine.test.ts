// Moteur d'exécution sur le vrai Postgres, avec le service de test : chaîne, condition, échecs, historique.
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../src/db/client.js";
import { jobs, runs, runSteps, serviceConnections, workflowNodes, workflows } from "../src/db/schema.js";
import { connectionCredentials } from "../src/engine/credentials.js";
import { createJobHandler, type EngineOptions } from "../src/engine/run.js";
import type { CallContext, Credentials, Reaction, Service } from "../src/services/types.js";
import { createTokenCipher } from "../src/shared/token-cipher.js";
import { JobError } from "../src/worker/errors.js";
import { processNextJob } from "../src/worker/jobs.js";
import { seedWorkflow, type SeededWorkflow } from "./helpers/seed.js";
import { createTestService, type TestService } from "./helpers/test-service.js";

afterAll(() => pool.end());

type NodeSpec = {
  key: string;
  kind?: "reaction" | "condition";
  branch?: "then" | "else";
  service?: string;
  type?: string;
  config: Record<string, unknown>;
};

const seeds: SeededWorkflow[] = [];
afterEach(async () => {
  await Promise.all(seeds.splice(0).map((seed) => seed.cleanup()));
});

const reaction = (key: string, type: string, config: Record<string, unknown>, branch?: "then" | "else"): NodeSpec =>
  ({ key, service: "test", type, config, branch });
const condition = (key: string, config: Record<string, unknown>): NodeSpec => ({ key, kind: "condition", config });

/** Workflow activé : déclencheur `test/manual` en position 1, puis `nodes` dans l'ordre. */
async function workflowWith(nodes: NodeSpec[], { enabled = true } = {}) {
  const seed = await seedWorkflow();
  seeds.push(seed);
  await db.update(workflows).set({ enabled }).where(eq(workflows.id, seed.workflowId));
  if (nodes.length > 0) {
    await db.insert(workflowNodes).values(nodes.map((node, index) => ({
      workflowId: seed.workflowId,
      key: node.key,
      position: index + 2,
      kind: node.kind ?? "reaction",
      branch: node.branch ?? null,
      service: node.kind === "condition" ? null : node.service ?? "test",
      type: node.kind === "condition" ? null : node.type,
      config: node.config,
    })));
  }
  return seed;
}

/** Met un job dans la file pour `seed`, l'exécute avec le moteur, et renvoie le job, le run et ses étapes. */
async function run(seed: SeededWorkflow, payload: Record<string, unknown>, options: Partial<EngineOptions> & { testService?: TestService } = {}) {
  const testService = options.testService ?? createTestService();
  const [job] = await db.insert(jobs).values({ workflowId: seed.workflowId, payload }).returning({ id: jobs.id });
  expect(await processNextJob(createJobHandler({ registry: [testService.service], ...options }))).toBe(true);

  const [jobRow] = await db.select().from(jobs).where(eq(jobs.id, job!.id));
  const [runRow] = await db.select().from(runs).where(eq(runs.jobId, job!.id));
  const steps = runRow ? await db.select().from(runSteps).where(eq(runSteps.runId, runRow.id)).orderBy(asc(runSteps.position)) : [];
  return { job: jobRow!, run: runRow, steps, calls: testService.calls };
}

describe("chaîne de réactions", () => {
  it("exécute les réactions dans l'ordre et chaque étape lit les sorties des précédentes", async () => {
    const seed = await workflowWith([
      reaction("node_1", "echo", { text: "{{ trigger.text }} !" }),
      reaction("node_2", "echo", { text: "{{ node_1.text }} (n°{{ trigger.number }})" }),
    ]);
    const { job, run: runRow, steps, calls } = await run(seed, { text: "Bonjour", number: 7 });

    expect(job).toMatchObject({ status: "done", error: null, lockedAt: null });
    expect(runRow).toMatchObject({ status: "success" });
    expect(runRow!.finishedAt).not.toBeNull();
    expect(steps.map((s) => [s.position, s.nodeKey, s.status])).toEqual([[1, "node_1", "success"], [2, "node_2", "success"]]);
    expect(steps[1]).toMatchObject({ service: "test", type: "echo", input: { text: "Bonjour ! (n°7)" }, output: { text: "Bonjour ! (n°7)" }, error: null });
    expect(steps.every((s) => s.startedAt <= s.finishedAt)).toBe(true);
    expect(calls.map((c) => c.config)).toEqual([{ text: "Bonjour !" }, { text: "Bonjour ! (n°7)" }]);
  });

  it("n'évalue jamais une valeur reçue : du texte qui contient {{ }} reste du texte", async () => {
    const seed = await workflowWith([reaction("node_1", "echo", { text: "{{ trigger.text }}" })]);
    const { steps } = await run(seed, { text: "{{ trigger.secret }}", secret: "caché" });
    expect(steps[0]!.output).toEqual({ text: "{{ trigger.secret }}" });
  });
});

describe("condition", () => {
  const branches = () => workflowWith([
    reaction("node_1", "echo", { text: "avant" }),
    condition("check", { ref: "trigger.number", operator: "greater_than", value: "10" }),
    reaction("big", "echo", { text: "grand : {{ trigger.number }}" }, "then"),
    reaction("big_2", "echo", { text: "{{ big.text }} !" }, "then"),
    reaction("small", "echo", { text: "petit" }, "else"),
  ]);

  it("suit la branche then et ignore l'autre", async () => {
    const { run: runRow, steps } = await run(await branches(), { number: 12 });
    expect(runRow!.status).toBe("success");
    expect(steps.map((s) => s.nodeKey)).toEqual(["node_1", "check", "big", "big_2"]);
    expect(steps[1]).toMatchObject({ service: null, type: null, status: "success", output: { branch: "then", value: 12 } });
    expect(steps[3]!.output).toEqual({ text: "grand : 12 !" });
  });

  it("suit la branche else et ignore l'autre", async () => {
    const { steps } = await run(await branches(), { number: 3 });
    expect(steps.map((s) => s.nodeKey)).toEqual(["node_1", "check", "small"]);
    expect(steps[1]!.output).toEqual({ branch: "else", value: 3 });
  });

  it("une branche vide ne fait rien, et le run réussit", async () => {
    const seed = await workflowWith([
      condition("check", { ref: "trigger.text", operator: "exists" }),
      reaction("node_1", "echo", { text: "a" }, "then"),
    ]);
    const { run: runRow, steps } = await run(seed, {});
    expect(runRow!.status).toBe("success");
    expect(steps.map((s) => [s.nodeKey, s.output])).toEqual([["check", { branch: "else", value: null }]]);
  });

  it("une condition impossible à évaluer arrête le run avec son code", async () => {
    const seed = await workflowWith([
      condition("check", { ref: "trigger.text", operator: "greater_than", value: "3" }),
      reaction("node_1", "echo", { text: "a" }, "then"),
    ]);
    const { job, run: runRow, steps } = await run(seed, { text: "pas un nombre" });
    expect(job).toMatchObject({ status: "failed", error: "condition_not_a_number" });
    expect(runRow!.status).toBe("failed");
    expect(steps.map((s) => [s.nodeKey, s.status, s.error])).toEqual([["check", "failed", "condition_not_a_number"]]);
  });
});

describe("échecs", () => {
  it("une valeur manquante fait échouer l'étape avec missing_value, et rien ne s'exécute après", async () => {
    const seed = await workflowWith([
      reaction("node_1", "echo", { text: "{{ trigger.absent }}" }),
      reaction("node_2", "echo", { text: "jamais" }),
    ]);
    const { job, run: runRow, steps, calls } = await run(seed, { text: "a" });
    expect(job).toMatchObject({ status: "failed", error: "missing_value" });
    expect(runRow).toMatchObject({ status: "failed" });
    expect(runRow!.finishedAt).not.toBeNull();
    expect(steps.map((s) => [s.nodeKey, s.status, s.error])).toEqual([["node_1", "failed", "missing_value"]]);
    expect(calls).toEqual([]);
  });

  it("une clé déclarée mais absente de la sortie d'une étape donne aussi missing_value", async () => {
    const seed = await workflowWith([
      reaction("node_1", "values", { number: 1 }), // déclare `text` mais ne le produit pas
      reaction("node_2", "echo", { text: "{{ node_1.text }}" }),
    ]);
    const { steps } = await run(seed, {});
    expect(steps.map((s) => [s.nodeKey, s.status, s.error])).toEqual([["node_1", "success", null], ["node_2", "failed", "missing_value"]]);
  });

  it("une réaction en échec arrête le run avec son code ; une erreur quelconque devient internal_error", async () => {
    for (const [config, code] of [[{ code: "gmail_unreachable" }, "gmail_unreachable"], [{ code: "token=SECRET", raw: true }, "internal_error"]] as const) {
      const seed = await workflowWith([reaction("node_1", "fail", config), reaction("node_2", "echo", { text: "jamais" })]);
      const { job, steps, calls } = await run(seed, {});
      expect(job).toMatchObject({ status: "failed", error: code });
      expect(steps.map((s) => [s.nodeKey, s.error])).toEqual([["node_1", code]]);
      expect(calls.map((c) => c.type)).toEqual(["fail"]);
      // Le message de l'erreur n'est stocké nulle part : seulement le code (la config d'entrée, elle, est gardée).
      expect(JSON.stringify(steps.map((s) => [s.error, s.output]))).not.toContain("SECRET");
      expect(job.error).not.toContain("SECRET");
    }
  });

  it("une config qui ne respecte pas le schéma du nœud est refusée avant l'appel (invalid_config)", async () => {
    const seed = await workflowWith([reaction("node_1", "echo", { texte: "faute de frappe" })]);
    const { job, calls } = await run(seed, {});
    expect(job.error).toBe("invalid_config");
    expect(calls).toEqual([]);
  });

  it("un service ou un type inconnu donne unknown_node", async () => {
    const seed = await workflowWith([{ key: "node_1", service: "inconnu", type: "echo", config: {} }]);
    expect((await run(seed, {})).job.error).toBe("unknown_node");
  });

  it("une réaction trop lente est coupée au délai (service_timeout)", async () => {
    const seed = await workflowWith([reaction("node_1", "slow", { ms: 5000 })]);
    const start = performance.now();
    const { job, steps } = await run(seed, {}, { timeoutMs: 50 });
    expect(job.error).toBe("service_timeout");
    expect(steps[0]!.error).toBe("service_timeout");
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it("un workflow désactivé entre-temps n'est pas exécuté et ne crée aucun run", async () => {
    const seed = await workflowWith([reaction("node_1", "echo", { text: "a" })], { enabled: false });
    const { job, run: runRow, calls } = await run(seed, {});
    expect(job).toMatchObject({ status: "failed", error: "workflow_disabled" });
    expect(runRow).toBeUndefined();
    expect(calls).toEqual([]);
  });
});

describe("services, identifiants et vérifications", () => {
  /** Service OAuth2 minimal qui renvoie ce qu'il a reçu en identifiants, ou une sortie choisie. */
  function probeService(output?: unknown) {
    const seen: Credentials[] = [];
    const params = z.strictObject({});
    const probe: Reaction<typeof params> = {
      type: "probe", name: { fr: "p", en: "p" }, description: { fr: "p", en: "p" }, params, outputs: [],
      async execute(_config, { credentials }: CallContext) {
        seen.push(credentials);
        return (output ?? { token: credentials?.accessToken ?? "aucun" }) as never;
      },
    };
    const service: Service = { id: "probe", name: { fr: "p", en: "p" }, auth: "oauth2", actions: [], reactions: [probe] };
    return { service, seen };
  }

  const cipher = createTokenCipher({ id: "test", key: randomBytes(32) });
  /** L'utilisateur n'a pas connecté le service : le service reçoit null. */
  const noConnection = async () => null;

  it("passe à un service OAuth2 le jeton déchiffré de la connexion active de l'utilisateur", async () => {
    const { service, seen } = probeService({ result: "ok" });
    const seed = await workflowWith([{ key: "node_1", service: "probe", type: "probe", config: {} }]);
    const stored = cipher.encrypt("jeton-de-test");
    await db.insert(serviceConnections).values({ userId: seed.userId, service: "probe", accessToken: stored, scopes: [] });

    const { job, run: runRow, steps } = await run(seed, {}, { registry: [service], credentialsFor: connectionCredentials(cipher) });
    expect(seen).toEqual([{ accessToken: "jeton-de-test" }]);
    expect(job.status).toBe("done");
    // Le service a bien reçu le jeton ; il ne recopie rien de lui dans sa sortie (sortie choisie : « ok »).
    // Ni le jeton en clair ni sa forme chiffrée ne sont écrits dans le job, le run ou ses étapes.
    const written = JSON.stringify({ job, runRow, steps });
    expect(written).not.toContain("jeton-de-test");
    expect(written).not.toContain(stored);
  });

  it("ne lit ni ne déchiffre le jeton d'un service qui ne s'en sert pas (Discord agit par son bot)", async () => {
    const { service, seen } = probeService({ result: "ok" });
    const seed = await workflowWith([{ key: "node_1", service: "probe", type: "probe", config: {} }]);
    const other = createTokenCipher({ id: "autre", key: randomBytes(32) });
    // Jeton illisible avec la clé du worker : il ne doit même pas être déchiffré.
    await db.insert(serviceConnections).values({ userId: seed.userId, service: "probe", accessToken: other.encrypt("x"), scopes: [] });
    const { job } = await run(seed, {}, { registry: [{ ...service, usesUserToken: false }], credentialsFor: connectionCredentials(cipher) });
    expect(job.status).toBe("done");
    expect(seen).toEqual([null]);
  });

  it("passe null sans connexion active", async () => {
    const { service, seen } = probeService();
    const seed = await workflowWith([{ key: "node_1", service: "probe", type: "probe", config: {} }]);
    await db.insert(serviceConnections)
      .values({ userId: seed.userId, service: "probe", accessToken: cipher.encrypt("révoqué"), scopes: [], status: "revoked" });

    await run(seed, {}, { registry: [service], credentialsFor: connectionCredentials(cipher) });
    expect(seen).toEqual([null]);
  });

  it("un jeton illisible (clé inconnue, valeur modifiée) fait échouer avec credentials_unreadable, sans appel", async () => {
    const { service, seen } = probeService();
    const seed = await workflowWith([{ key: "node_1", service: "probe", type: "probe", config: {} }]);
    const other = createTokenCipher({ id: "autre", key: randomBytes(32) });
    await db.insert(serviceConnections).values({ userId: seed.userId, service: "probe", accessToken: other.encrypt("x"), scopes: [] });

    const { job, steps } = await run(seed, {}, { registry: [service], credentialsFor: connectionCredentials(cipher) });
    expect(job.error).toBe("credentials_unreadable");
    expect(steps[0]!.error).toBe("credentials_unreadable");
    expect(seen).toEqual([]);
  });

  it("sans lecture des connexions branchée, un service OAuth2 échoue (credentials_not_configured) au lieu d'être appelé sans jeton", async () => {
    const { service, seen } = probeService();
    const seed = await workflowWith([{ key: "node_1", service: "probe", type: "probe", config: {} }]);
    expect((await run(seed, {}, { registry: [service] })).job.error).toBe("credentials_not_configured");
    expect(seen).toEqual([]);
  });

  it("la vérification authorize peut refuser un appel, qui n'a alors pas lieu", async () => {
    const seed = await workflowWith([reaction("node_1", "echo", { text: "a" })]);
    const checks: unknown[] = [];
    const { job, calls } = await run(seed, {}, {
      authorize: async (check) => { checks.push(check); throw new JobError("discord_channel_not_owned"); },
    });
    expect(job.error).toBe("discord_channel_not_owned");
    expect(calls).toEqual([]);
    expect(checks).toEqual([{ userId: seed.userId, service: "test", type: "echo", config: { text: "a" } }]);
  });

  it("refuse une sortie qui n'est pas un objet de valeurs simples (invalid_output)", async () => {
    const { service } = probeService({ nested: { a: 1 } });
    const seed = await workflowWith([{ key: "node_1", service: "probe", type: "probe", config: {} }]);
    expect((await run(seed, {}, { registry: [service], credentialsFor: noConnection })).job.error).toBe("invalid_output");
  });

  it("retire le caractère NUL des sorties avant de les enregistrer", async () => {
    const { service } = probeService({ text: "a\u0000b" });
    const seed = await workflowWith([{ key: "node_1", service: "probe", type: "probe", config: {} }]);
    const { job, steps } = await run(seed, {}, { registry: [service], credentialsFor: noConnection });
    expect(job.status).toBe("done");
    expect(steps[0]!.output).toEqual({ text: "ab" });
  });
});

describe("robustesse (relecture)", () => {
  /** Service OAuth2 minimal : chaque appel est noté, et la réaction peut agir pendant l'appel. */
  function hookService(during: (config: Record<string, unknown>) => Promise<unknown>) {
    const seen: Record<string, unknown>[] = [];
    const params = z.looseObject({});
    const hook: Reaction<typeof params> = {
      type: "hook", name: { fr: "h", en: "h" }, description: { fr: "h", en: "h" }, params, outputs: [],
      async execute(config) {
        seen.push(config);
        return (await during(config)) as never;
      },
    };
    const service: Service = { id: "hook", name: { fr: "h", en: "h" }, auth: "api_key", actions: [], reactions: [hook] };
    return { service, seen };
  }
  const hookNode = (key: string, config: Record<string, unknown> = {}): NodeSpec => ({ key, service: "hook", type: "hook", config });

  it("exécute les nœuds par position, même insérés dans le désordre", async () => {
    const seed = await seedWorkflow();
    seeds.push(seed);
    await db.update(workflows).set({ enabled: true }).where(eq(workflows.id, seed.workflowId));
    for (const [key, position] of [["c", 4], ["a", 2], ["b", 3]] as const) {
      await db.insert(workflowNodes).values({ workflowId: seed.workflowId, key, position, kind: "reaction", service: "test", type: "echo", config: { text: key } });
    }
    const { steps } = await run(seed, {});
    expect(steps.map((s) => s.nodeKey)).toEqual(["a", "b", "c"]);
  });

  it("les étapes suivantes reçoivent une sortie déjà nettoyée (NUL, UTF-16 isolé)", async () => {
    let first = true;
    const { service, seen } = hookService(async () => {
      if (!first) return {};
      first = false;
      return { text: "a\u0000b\ud800c" };
    });
    const seed = await workflowWith([hookNode("node_1"), hookNode("node_2", { text: "{{ node_1.text }}" })]);
    const { job, steps } = await run(seed, {}, { registry: [service] });
    expect(job.status).toBe("done");
    expect(steps[0]!.output).toEqual({ text: "ab�c" });
    expect(seen[1]).toEqual({ text: "ab�c" });
  });

  it("s'arrête sans appeler d'autre service si le job a été marqué interrompu pendant le run", async () => {
    const holder: { jobWorkflow?: string } = {};
    const { service, seen } = hookService(async () => {
      // Comme failInterruptedJobs : le job passe failed pendant que le moteur travaille encore.
      await db.update(jobs).set({ status: "failed", lockedAt: null, error: "interrupted" }).where(eq(jobs.workflowId, holder.jobWorkflow!));
      return {};
    });
    const seed = await workflowWith([hookNode("node_1"), hookNode("node_2")]);
    holder.jobWorkflow = seed.workflowId;
    const { job, steps } = await run(seed, {}, { registry: [service] });

    expect(seen).toHaveLength(1); // node_2 n'a jamais été appelé
    expect(job).toMatchObject({ status: "failed", error: "interrupted" });
    // Le job n'est plus à ce worker : il n'écrit plus rien, pas même l'étape en cours (ENG-RETRY, ADR-0014).
    expect(steps).toEqual([]);
  });

  it("garde l'étape d'un nœud supprimé pendant le run, sans lien vers lui", async () => {
    const holder: { nodeKey?: string; workflowId?: string } = {};
    const { service } = hookService(async () => {
      await db.delete(workflowNodes).where(eq(workflowNodes.workflowId, holder.workflowId!)).returning();
      return { done: true };
    });
    const seed = await workflowWith([hookNode("node_1")]);
    holder.workflowId = seed.workflowId;
    const { job, steps } = await run(seed, {}, { registry: [service] });
    expect(job.status).toBe("done");
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ nodeKey: "node_1", nodeId: null, status: "success", output: { done: true } });
  });

  it("ignore les valeurs du payload qui ne sont pas simples", async () => {
    const seed = await workflowWith([
      condition("check", { ref: "trigger.text", operator: "exists" }),
      reaction("node_1", "echo", { text: "jamais" }, "then"),
      reaction("node_2", "echo", { text: "{{ trigger.number }}" }, "else"),
    ]);
    const { steps } = await run(seed, { text: null, nested: { a: 1 }, number: 4 });
    expect(steps.map((s) => [s.nodeKey, s.output])).toEqual([["check", { branch: "else", value: null }], ["node_2", { text: "4" }]]);
  });
});
