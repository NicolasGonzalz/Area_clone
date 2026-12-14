// Polling des déclencheurs (#104) sur le vrai Postgres, avec des services scriptés et le service de test.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../src/db/client.js";
import { jobs, runs, runSteps, triggerStates, workflowNodes, workflows } from "../src/db/schema.js";
import { createJobHandler } from "../src/engine/run.js";
import type { CallContext, Occurrence, PollingAction, Service } from "../src/services/types.js";
import { JobError } from "../src/worker/errors.js";
import { processNextJob } from "../src/worker/jobs.js";
import { createPoller, type PollerOptions } from "../src/worker/polling.js";
import { seedWorkflow, type SeededWorkflow } from "./helpers/seed.js";
import { createTestService } from "./helpers/test-service.js";

afterAll(() => pool.end());

const seeds: SeededWorkflow[] = [];
afterEach(async () => {
  await Promise.all(seeds.splice(0).map((seed) => seed.cleanup()));
});

type PollResult = { cursor: unknown; occurrences: Occurrence[] };
type Script = (cursor: unknown, context: CallContext) => Promise<PollResult>;

/** Service dont le déclencheur `scripted` fait ce que le test décide, et compte ses appels. */
function scripted(script: Script, { pollIntervalMs }: { pollIntervalMs?: number } = {}) {
  const calls: unknown[] = [];
  const params = z.strictObject({ name: z.string().optional() });
  const action: PollingAction<typeof params> = {
    mode: "polling", type: "scripted", pollIntervalMs, params, outputs: [],
    name: { fr: "s", en: "s" }, description: { fr: "s", en: "s" },
    async poll(_config, cursor, context) {
      calls.push(cursor);
      return script(cursor, context);
    },
  };
  const service: Service = { id: "scripted", name: { fr: "s", en: "s" }, auth: "api_key", actions: [action], reactions: [] };
  return { service, calls };
}

/** Workflow activé dont le déclencheur est `service/type`, avec un état de polling dû. */
async function dueTrigger({ service = "scripted", type = "scripted", cursor = null as unknown, enabled = true, config = {} as unknown } = {}) {
  const seed = await seedWorkflow();
  seeds.push(seed);
  await db.update(workflows).set({ enabled }).where(eq(workflows.id, seed.workflowId));
  await db.update(workflowNodes).set({ service, type, config }).where(eq(workflowNodes.id, seed.triggerNodeId));
  await db.insert(triggerStates).values({ nodeId: seed.triggerNodeId, cursor, nextPollAt: sql`now() - interval '1 second'` });
  return seed;
}

async function stateOf(seed: SeededWorkflow) {
  const [state] = await db
    // Lu en texte puis décodé : Drizzle relirait un curseur texte comme du JSON (voir src/worker/polling.ts).
    .select({ cursorText: sql<string | null>`${triggerStates.cursor}::text`, inSeconds: sql<number>`extract(epoch from (${triggerStates.nextPollAt} - now()))::float` })
    .from(triggerStates)
    .where(eq(triggerStates.nodeId, seed.triggerNodeId));
  return state && { cursor: state.cursorText === null ? null : JSON.parse(state.cursorText) as unknown, inSeconds: state.inSeconds };
}

const jobsOf = (seed: SeededWorkflow) =>
  db.select().from(jobs).where(eq(jobs.workflowId, seed.workflowId)).orderBy(asc(jobs.createdAt));

function poller(registry: Service[], options: Partial<PollerOptions> = {}) {
  const logs: string[] = [];
  const instance = createPoller({ registry, defaultIntervalMs: 60_000, log: (message) => logs.push(message), ...options });
  return { ...instance, logs };
}

const occurrence = (id: string, text = `texte ${id}`): Occurrence => ({ externalId: id, output: { text } });

describe("baseline et occurrences", () => {
  it("le premier poll garde le curseur et ignore les occurrences", async () => {
    const { service } = scripted(async () => ({ cursor: "5", occurrences: [occurrence("ancien")] }));
    const seed = await dueTrigger();

    expect(await poller([service]).pollDue()).toBe(1);
    expect((await stateOf(seed))!.cursor).toBe("5");
    expect(await jobsOf(seed)).toEqual([]);
  });

  it("les polls suivants créent un job par occurrence, avec ses sorties, et avancent le curseur", async () => {
    const { service, calls } = scripted(async () => ({ cursor: "7", occurrences: [occurrence("a"), occurrence("b")] }));
    const seed = await dueTrigger({ cursor: "5" });

    await poller([service]).pollDue();

    expect(calls).toEqual(["5"]);
    expect((await stateOf(seed))!.cursor).toBe("7");
    expect((await jobsOf(seed)).map((job) => job.payload)).toEqual([{ text: "texte a" }, { text: "texte b" }]);
  });

  it("une occurrence revue au poll suivant ne crée pas un second job", async () => {
    const { service } = scripted(async () => ({ cursor: "6", occurrences: [occurrence("a")] }));
    const seed = await dueTrigger({ cursor: "5" });
    const { pollDue } = poller([service]);

    await pollDue();
    await db.update(triggerStates).set({ nextPollAt: sql`now() - interval '1 second'` }).where(eq(triggerStates.nodeId, seed.triggerNodeId));
    await pollDue();

    expect(await jobsOf(seed)).toHaveLength(1);
  });

  it("repolle après l'intervalle de l'action, ou celui par défaut", async () => {
    const quick = scripted(async () => ({ cursor: "1", occurrences: [] }), { pollIntervalMs: 15_000 });
    const seed = await dueTrigger({ cursor: "0" });
    await poller([quick.service]).pollDue();
    expect((await stateOf(seed))!.inSeconds).toBeGreaterThan(13);
    expect((await stateOf(seed))!.inSeconds).toBeLessThan(16);

    const defaults = scripted(async () => ({ cursor: "1", occurrences: [] }));
    const other = await dueTrigger({ cursor: "0" });
    await poller([defaults.service]).pollDue();
    expect((await stateOf(other))!.inSeconds).toBeGreaterThan(58);
  });
});

describe("quels nœuds sont pollés", () => {
  it("ne polle ni un workflow désactivé, ni un nœud pas encore dû", async () => {
    const { service, calls } = scripted(async () => ({ cursor: "1", occurrences: [] }));
    await dueTrigger({ enabled: false });
    const later = await dueTrigger();
    await db.update(triggerStates).set({ nextPollAt: sql`now() + interval '1 minute'` }).where(eq(triggerStates.nodeId, later.triggerNodeId));

    expect(await poller([service]).pollDue()).toBe(0);
    expect(calls).toEqual([]);
  });

  it("deux workers en même temps ne pollent jamais le même nœud", async () => {
    const { service, calls } = scripted(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { cursor: "1", occurrences: [] };
    });
    for (let i = 0; i < 6; i++) await dueTrigger({ cursor: "0" });

    const first = poller([service], { batchSize: 6 });
    const second = poller([service], { batchSize: 6 });
    const [a, b] = await Promise.all([first.pollDue(), second.pollDue()]);

    expect(a + b).toBe(6);
    expect(calls).toHaveLength(6);
  });

  it("pose un bail pendant l'appel : le nœud n'est plus dû tant qu'il est pollé", async () => {
    let inSecondsDuringPoll: number | undefined;
    const ref: { seed?: SeededWorkflow } = {};
    const { service } = scripted(async () => {
      inSecondsDuringPoll = (await stateOf(ref.seed!))!.inSeconds;
      return { cursor: "1", occurrences: [] };
    });
    ref.seed = await dueTrigger({ cursor: "0" });

    await poller([service], { leaseMs: 120_000 }).pollDue();
    expect(inSecondsDuringPoll).toBeGreaterThan(110);
  });
});

describe("curseurs", () => {
  it("garde exact un curseur texte qui ressemble à un grand nombre (identifiant Discord)", async () => {
    const { service, calls } = scripted(async () => ({ cursor: "1579927550434480299", occurrences: [occurrence("a")] }));
    const seed = await dueTrigger({ cursor: "1579927550434480233" });

    await poller([service]).pollDue();

    expect(calls).toEqual(["1579927550434480233"]); // le service reçoit le texte, pas un nombre arrondi
    expect((await stateOf(seed))!.cursor).toBe("1579927550434480299");
    expect(await jobsOf(seed)).toHaveLength(1); // et le curseur inchangé est bien reconnu
  });

  it("accepte aussi un curseur nombre ou objet", async () => {
    for (const [before, after] of [[0, 3], [{ page: "a" }, { page: "b" }]] as const) {
      const { service, calls } = scripted(async () => ({ cursor: after, occurrences: [occurrence("x")] }));
      const seed = await dueTrigger({ cursor: before });
      await poller([service]).pollDue();
      expect(calls).toEqual([before]);
      expect((await stateOf(seed))!.cursor).toEqual(after);
      expect(await jobsOf(seed)).toHaveLength(1);
    }
  });
});

describe("échecs", () => {
  it("un service en échec garde le curseur, repolle plus tard, et n'empêche pas les autres nœuds", async () => {
    const failing = scripted(async () => { throw new JobError("weather_unavailable"); });
    const working = createTestService();
    const broken = await dueTrigger({ cursor: "5" });
    const ok = await dueTrigger({ service: "test", type: "manual", cursor: 0 });
    working.emit(occurrence("x"));

    const { pollDue, logs } = poller([{ ...failing.service }, working.service]);
    expect(await pollDue()).toBe(2);

    expect(await stateOf(broken)).toMatchObject({ cursor: "5" });
    expect((await stateOf(broken))!.inSeconds).toBeGreaterThan(58);
    expect(await jobsOf(broken)).toEqual([]);
    expect(await jobsOf(ok)).toHaveLength(1);
    expect(logs.join("\n")).toContain("weather_unavailable");
  });

  it("un service trop lent est coupé au délai, sans bloquer le tour", async () => {
    const hanging = scripted((_cursor, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const seed = await dueTrigger({ cursor: "5" });
    const start = performance.now();
    const { pollDue, logs } = poller([hanging.service], { timeoutMs: 50 });

    await pollDue();
    expect(performance.now() - start).toBeLessThan(2000);
    expect(logs.join("\n")).toContain("service_timeout");
    expect((await stateOf(seed))!.cursor).toBe("5");
  });

  it("un service inconnu ou une config invalide ne sont pas appelés, et le nœud attend une heure", async () => {
    const { service, calls } = scripted(async () => ({ cursor: "1", occurrences: [] }));
    const unknown = await dueTrigger({ service: "disparu" });
    const invalid = await dueTrigger({ config: { name: 42 } });

    const { pollDue, logs } = poller([service]);
    await pollDue();

    expect(calls).toEqual([]);
    expect((await stateOf(unknown))!.inSeconds).toBeGreaterThan(3500);
    expect((await stateOf(invalid))!.inSeconds).toBeGreaterThan(3500);
    expect(logs.join("\n")).toMatch(/unknown_node[\s\S]*invalid_config|invalid_config[\s\S]*unknown_node/);
  });

  it("une vérification authorize refusée empêche l'appel au service", async () => {
    const { service, calls } = scripted(async () => ({ cursor: "1", occurrences: [] }));
    const seed = await dueTrigger({ cursor: "5" });
    const { pollDue, logs } = poller([service], { authorize: async () => { throw new JobError("discord_channel_not_owned"); } });

    await pollDue();
    expect(calls).toEqual([]);
    expect(logs.join("\n")).toContain("discord_channel_not_owned");
    // Refus qui ne se corrige pas seul : repollé dans 10 minutes, pas à l'intervalle (1 minute ici).
    expect((await stateOf(seed))!.inSeconds).toBeGreaterThan(9 * 60);
  });

  it("une panne passagère est repollée à l'intervalle normal", async () => {
    const { service } = scripted(async () => { throw new JobError("discord_unreachable"); });
    const seed = await dueTrigger({ cursor: "5" });
    await poller([service]).pollDue();
    const { inSeconds } = (await stateOf(seed))!;
    expect(inSeconds).toBeGreaterThan(50);
    expect(inSeconds).toBeLessThan(70);
  });

  it("n'écrit rien si le curseur a changé pendant le poll", async () => {
    const ref: { seed?: SeededWorkflow } = {};
    const { service } = scripted(async () => {
      await db.update(triggerStates).set({ cursor: "ailleurs" }).where(eq(triggerStates.nodeId, ref.seed!.triggerNodeId));
      return { cursor: "6", occurrences: [occurrence("a")] };
    });
    const seed = ref.seed = await dueTrigger({ cursor: "5" });

    await poller([service]).pollDue();
    expect((await stateOf(seed))!.cursor).toBe("ailleurs");
    expect(await jobsOf(seed)).toEqual([]);
  });

  it("n'écrit rien si le workflow est désactivé pendant le poll (état supprimé)", async () => {
    const ref: { seed?: SeededWorkflow } = {};
    const { service } = scripted(async () => {
      await db.delete(triggerStates).where(eq(triggerStates.nodeId, ref.seed!.triggerNodeId));
      return { cursor: "6", occurrences: [occurrence("a")] };
    });
    const seed = ref.seed = await dueTrigger({ cursor: "5" });

    await poller([service]).pollDue();
    expect(await jobsOf(seed)).toEqual([]);
  });
});

describe("de bout en bout", () => {
  it("occurrence détectée → job → moteur → run réussi", async () => {
    const testService = createTestService();
    const seed = await dueTrigger({ service: "test", type: "manual" });
    await db.insert(workflowNodes).values({
      workflowId: seed.workflowId, key: "node_1", position: 2, kind: "reaction", service: "test", type: "echo",
      config: { text: "Reçu : {{ trigger.text }}" },
    });
    const { pollDue } = poller([testService.service]);

    await pollDue(); // baseline
    testService.emit({ externalId: "m1", output: { text: "bonjour", number: 1 } });
    await db.update(triggerStates).set({ nextPollAt: sql`now() - interval '1 second'` }).where(eq(triggerStates.nodeId, seed.triggerNodeId));
    await pollDue();
    expect(await processNextJob(createJobHandler({ registry: [testService.service] }))).toBe(true);

    const [job] = await jobsOf(seed);
    const [runRow] = await db.select().from(runs).where(eq(runs.jobId, job!.id));
    const steps = await db.select().from(runSteps).where(eq(runSteps.runId, runRow!.id));
    expect(job!.status).toBe("done");
    expect(runRow!.status).toBe("success");
    expect(steps.map((s) => s.output)).toEqual([{ text: "Reçu : bonjour" }]);
    expect(testService.calls).toEqual([{ type: "echo", config: { text: "Reçu : bonjour" } }]);
  });
});

describe("robustesse (relecture)", () => {
  it("saute un nœud verrouillé par un autre worker au lieu de l'attendre (SKIP LOCKED)", async () => {
    const { service, calls } = scripted(async () => ({ cursor: "1", occurrences: [] }));
    const locked = await dueTrigger({ cursor: "0" });
    await dueTrigger({ cursor: "0" });

    const client = await pool.connect(); // un autre worker garde la première ligne verrouillée
    try {
      await client.query("BEGIN");
      await client.query("SELECT 1 FROM trigger_states WHERE node_id = $1 FOR UPDATE", [locked.triggerNodeId]);
      const start = performance.now();
      expect(await poller([service], { batchSize: 1 }).pollDue()).toBe(1);
      expect(performance.now() - start).toBeLessThan(1000);
      expect(calls).toHaveLength(1);
      expect((await stateOf(locked))!.cursor).toBe("0"); // pas touché
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("refuse un curseur absent renvoyé par un service (sinon chaque poll serait un premier poll)", async () => {
    const { service } = scripted(async () => ({ cursor: null, occurrences: [occurrence("a")] }));
    const seed = await dueTrigger({ cursor: "5" });
    const { pollDue, logs } = poller([service]);

    await pollDue();
    expect(logs.join("\n")).toContain("invalid_cursor");
    expect((await stateOf(seed))!.cursor).toBe("5");
    expect(await jobsOf(seed)).toEqual([]);
  });

  it("un poll en retard n'écrit rien si le workflow a été désactivé puis réactivé pendant l'appel", async () => {
    const ref: { seed?: SeededWorkflow } = {};
    const { service } = scripted(async () => {
      // Désactivation puis réactivation : l'état est supprimé puis recréé au curseur NULL, dû tout de suite.
      await db.delete(triggerStates).where(eq(triggerStates.nodeId, ref.seed!.triggerNodeId));
      await db.insert(triggerStates).values({ nodeId: ref.seed!.triggerNodeId, nextPollAt: sql`now() - interval '1 second'` });
      return { cursor: "ancien-baseline", occurrences: [occurrence("a")] };
    });
    ref.seed = await dueTrigger();

    await poller([service]).pollDue();
    const state = await stateOf(ref.seed);
    expect(state!.cursor).toBeNull(); // le nouvel état n'a pas reçu le baseline de l'ancien poll
    expect(state!.inSeconds).toBeLessThan(0); // et reste dû pour son propre premier poll
    expect(await jobsOf(ref.seed)).toEqual([]);
  });

  it("garde l'ordre des occurrences d'un même poll dans la file", async () => {
    const { service } = scripted(async () => ({ cursor: "9", occurrences: ["a", "b", "c", "d"].map((id) => occurrence(id)) }));
    const seed = await dueTrigger({ cursor: "5" });

    await poller([service]).pollDue();
    const rows = await db.select().from(jobs).where(eq(jobs.workflowId, seed.workflowId)).orderBy(asc(jobs.runAt));
    expect(rows.map((job) => (job.payload as { text: string }).text)).toEqual(["texte a", "texte b", "texte c", "texte d"]);
    // Heures distinctes à la microseconde (comptées en base : une Date JavaScript s'arrête à la milliseconde).
    const [distinct] = await db.select({ count: sql<number>`count(distinct ${jobs.runAt})::int` }).from(jobs)
      .where(eq(jobs.workflowId, seed.workflowId));
    expect(distinct!.count).toBe(4);
  });
});

describe("dernier échec du déclencheur (trigger_error)", () => {
  const errorOf = async (seed: SeededWorkflow) => {
    const [state] = await db.select({ code: triggerStates.lastError, at: triggerStates.lastErrorAt }).from(triggerStates)
      .where(eq(triggerStates.nodeId, seed.triggerNodeId));
    return state;
  };

  it("un poll en échec garde son code et sa date ; le poll réussi suivant l'efface", async () => {
    let failing = true;
    const { service } = scripted(async () => {
      if (failing) throw new JobError("weather_not_configured");
      return { cursor: "6", occurrences: [] };
    });
    const seed = await dueTrigger({ cursor: "5" });
    const instance = poller([service]);

    await instance.pollDue();
    const failed = await errorOf(seed);
    expect(failed!.code).toBe("weather_not_configured");
    expect(Math.abs(failed!.at!.getTime() - Date.now())).toBeLessThan(60_000);
    expect(await jobsOf(seed)).toEqual([]); // aucune exécution : d'où l'intérêt de montrer l'échec

    failing = false;
    await db.update(triggerStates).set({ nextPollAt: sql`now() - interval '1 second'` }).where(eq(triggerStates.nodeId, seed.triggerNodeId));
    await instance.pollDue();
    expect(await errorOf(seed)).toEqual({ code: null, at: null });
  });

  it("le baseline réussi efface aussi l'échec (premier poll après une panne)", async () => {
    const { service } = scripted(async () => ({ cursor: "1", occurrences: [] }));
    const seed = await dueTrigger();
    await db.update(triggerStates).set({ lastError: "service_timeout", lastErrorAt: sql`now()` }).where(eq(triggerStates.nodeId, seed.triggerNodeId));
    await poller([service]).pollDue();
    expect(await errorOf(seed)).toEqual({ code: null, at: null });
  });

  it("une erreur quelconque garde un code stable, jamais son message (qui peut contenir un secret)", async () => {
    const { service } = scripted(async () => { throw new Error("https://api.example/?appid=SECRET refusé"); });
    const seed = await dueTrigger({ cursor: "5" });
    await poller([service]).pollDue();
    expect((await errorOf(seed))!.code).toBe("internal_error");
  });

  it("un nœud inutilisable (config invalide, type inconnu) garde aussi son échec", async () => {
    const { service } = scripted(async () => ({ cursor: "1", occurrences: [] }));
    const invalid = await dueTrigger({ config: { name: 42 } });
    const unknown = await dueTrigger({ type: "disparu" });
    await poller([service]).pollDue();
    expect((await errorOf(invalid))!.code).toBe("invalid_config");
    expect((await errorOf(unknown))!.code).toBe("unknown_node");
  });

  it("l'arrêt du worker n'est pas un échec du déclencheur : rien n'est gardé", async () => {
    const stop = new AbortController();
    const { service } = scripted(async (_cursor, { signal }) => {
      stop.abort();
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    });
    const seed = await dueTrigger({ cursor: "5" });
    await poller([service], { signal: stop.signal }).pollDue();
    expect(await errorOf(seed)).toEqual({ code: null, at: null });
  });

  it("un poll qui a perdu son bail n'écrit pas d'échec", async () => {
    const ref: { seed?: SeededWorkflow } = {};
    const { service } = scripted(async () => {
      // Un autre worker a repris le nœud (bail expiré) : la prise de ce poll n'est plus valable.
      await db.update(triggerStates).set({ nextPollAt: sql`now() + interval '5 minutes'` }).where(eq(triggerStates.nodeId, ref.seed!.triggerNodeId));
      throw new JobError("service_timeout");
    });
    const seed = ref.seed = await dueTrigger({ cursor: "5" });
    await poller([service]).pollDue();
    expect(await errorOf(seed)).toEqual({ code: null, at: null });
  });
});
