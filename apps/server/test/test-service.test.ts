// Le service de test interne (#107) respecte le contrat des services et reste hors du catalogue réel.
import { afterAll, describe, expect, it } from "vitest";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import ajvFormats from "ajv-formats";
import { eq } from "drizzle-orm";
import { contractSchemas } from "../src/api/contract.js";
import { db, pool } from "../src/db/client.js";
import { jobs } from "../src/db/schema.js";
import { buildCatalog } from "../src/services/catalog.js";
import { services } from "../src/services/registry.js";
import type { PollingAction, Reaction } from "../src/services/types.js";
import { recordOccurrence } from "../src/triggers/occurrences.js";
import { JobError, toStoredError } from "../src/worker/errors.js";
import { buildTestApp } from "./helpers/app.js";
import { seedWorkflow } from "./helpers/seed.js";
import { createTestService, TEST_SERVICE_ID, testContext } from "./helpers/test-service.js";

afterAll(() => pool.end());

function setup() {
  const testService = createTestService();
  const reaction = (type: string) => testService.service.reactions.find((r) => r.type === type) as Reaction;
  const manual = testService.service.actions[0] as PollingAction;
  return { ...testService, reaction, manual };
}

describe("contrat", () => {
  it("son catalogue respecte le schéma Catalog du contrat OpenAPI", () => {
    const ajv = new Ajv({ strict: true });
    ajvFormats.default(ajv);
    for (const schema of contractSchemas) ajv.addSchema(schema);

    const valid = ajv.getSchema("Catalog")!(buildCatalog([createTestService().service]));
    expect(ajv.errors ?? []).toEqual([]);
    expect(valid).toBe(true);
  });

  it("le JSON Schema publié de chaque nœud accepte les mêmes configs que zod", () => {
    // Un builder construit ses formulaires depuis /about.json : il ne doit pas exiger un champ que l'api accepte absent.
    const ajv = new Ajv2020({ strict: true }); // zod publie du JSON Schema 2020-12
    const { service } = createTestService();
    const nodes = buildCatalog([service]).services[0]!;
    for (const [node, config] of [["fail", {}], ["values", {}], ["echo", { text: "a" }], ["slow", { ms: 0 }]] as const) {
      const published = nodes.reactions.find((r) => r.type === node)!.params;
      const zodNode = service.reactions.find((r) => r.type === node)!;
      expect(ajv.validate(published, config)).toBe(zodNode.params.safeParse(config).success);
    }
  });

  it("chaque réaction à sorties fixes renvoie exactement les clés qu'elle déclare", async () => {
    const { reaction } = setup();
    // `values` est exclue exprès : elle ne renvoie que les clés données (voir plus bas).
    for (const [type, config] of [["echo", { text: "a" }], ["slow", { ms: 0 }]] as const) {
      const node = reaction(type);
      const output = await node.execute(node.params.parse(config), testContext());
      expect(Object.keys(output).sort()).toEqual(node.outputs.map((field) => field.key).sort());
      for (const field of node.outputs) expect(typeof output[field.key]).toBe(field.type);
    }
  });

  it("chaque nœud refuse un paramètre inconnu", () => {
    const { service } = setup();
    const valid: Record<string, object> = { manual: {}, echo: { text: "a" }, values: {}, fail: {}, slow: { ms: 0 } };
    for (const node of [...service.actions, ...service.reactions]) {
      expect(node.params.safeParse(valid[node.type]).success).toBe(true);
      expect(node.params.safeParse({ ...valid[node.type], extra: 1 }).success).toBe(false);
    }
  });

  it("refuse un paramètre du mauvais type ou hors limites", () => {
    const { reaction } = setup();
    expect(reaction("echo").params.safeParse({ text: 1 }).success).toBe(false);
    expect(reaction("slow").params.safeParse({ ms: -1 }).success).toBe(false);
    expect(reaction("slow").params.safeParse({ ms: 60_001 }).success).toBe(false);
    expect(reaction("slow").params.safeParse({ ms: 1.5 }).success).toBe(false);
    expect(reaction("fail").params.safeParse({ code: "" }).success).toBe(false);
    expect(reaction("values").params.safeParse({ flag: "true" }).success).toBe(false);
  });
});

describe("hors du catalogue réel", () => {
  it("n'est pas dans le registre des services", () => {
    expect(services.map((service) => service.id)).not.toContain(TEST_SERVICE_ID);
  });

  it("n'apparaît pas dans /about.json", async () => {
    const app = await buildTestApp();
    try {
      const response = await app.inject({ method: "GET", url: "/about.json" });
      const ids = (response.json().services as { id: string }[]).map((service) => service.id);
      expect(ids).not.toContain(TEST_SERVICE_ID);
    } finally {
      await app.close();
    }
  });
});

describe("déclencheur manual", () => {
  it("le premier poll (curseur null) est un baseline : il ne renvoie rien", async () => {
    const { manual, emit } = setup();
    emit({ externalId: "avant", output: { text: "a" } });
    expect(await manual.poll({}, null, testContext())).toEqual({ cursor: 1, occurrences: [] });
  });

  it("renvoie les occurrences émises depuis le curseur, et avance le curseur", async () => {
    const { manual, emit } = setup();
    const { cursor } = await manual.poll({}, null, testContext());

    emit({ externalId: "1", output: { text: "a", number: 1 } }, { externalId: "2", output: { text: "b", number: 2 } });
    const first = await manual.poll({}, cursor, testContext());
    expect(first.cursor).toBe(2);
    expect(first.occurrences.map((occurrence) => occurrence.externalId)).toEqual(["1", "2"]);

    expect(await manual.poll({}, first.cursor, testContext())).toEqual({ cursor: 2, occurrences: [] });
  });

  it("relire depuis un ancien curseur renvoie les mêmes occurrences (poll annulé, comme un vrai service)", async () => {
    const { manual, emit } = setup();
    emit({ externalId: "1", output: {} });

    const first = await manual.poll({}, 0, testContext());
    const replay = await manual.poll({}, 0, testContext()); // le curseur n'a pas été enregistré
    expect(replay).toEqual(first);
  });

  it("ses occurrences passent par recordOccurrence comme celles d'un vrai service", async () => {
    const seed = await seedWorkflow(); // nœud déclencheur `test` / `manual`
    try {
      const { manual, emit } = setup();
      emit({ externalId: "1", output: { text: "a", number: 1 } });
      for (const occurrence of (await manual.poll({}, 0, testContext())).occurrences) {
        await recordOccurrence(db, seed.triggerNodeId, occurrence);
      }

      const [job] = await db.select().from(jobs).where(eq(jobs.workflowId, seed.workflowId));
      expect(job!.payload).toEqual({ text: "a", number: 1 });
    } finally {
      await seed.cleanup();
    }
  });
});

describe("réactions", () => {
  it("echo renvoie le texte reçu", async () => {
    const { reaction } = setup();
    expect(await reaction("echo").execute({ text: "bonjour" }, testContext())).toEqual({ text: "bonjour" });
  });

  it("values ne renvoie que les valeurs données, avec leur type", async () => {
    const { reaction } = setup();
    expect(await reaction("values").execute({ number: 10, flag: false }, testContext())).toEqual({ number: 10, flag: false });
    expect(await reaction("values").execute({}, testContext())).toEqual({});
    // Une clé présente mais undefined compte comme absente : elle doit pouvoir produire `missing_value`.
    expect(Object.keys(await reaction("values").execute({ text: undefined, number: 1 }, testContext()))).toEqual(["number"]);
  });

  it("fail échoue avec une JobError, au code donné ou par défaut", async () => {
    const { reaction } = setup();
    const fail = reaction("fail");
    await expect(fail.execute({ code: "gmail_unreachable" }, testContext())).rejects.toThrow(new JobError("gmail_unreachable"));
    await expect(fail.execute({}, testContext())).rejects.toBeInstanceOf(JobError);
    await expect(fail.execute({}, testContext())).rejects.toMatchObject({ code: "test_failure" });
  });

  it("fail en mode raw lève une erreur quelconque, jamais stockée telle quelle", async () => {
    const { reaction } = setup();
    const error = await reaction("fail").execute({ code: "token=SECRET", raw: true }, testContext()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(JobError);
    expect(toStoredError(error)).toBe("internal_error");
  });

  it("slow attend au moins la durée demandée", async () => {
    const { reaction } = setup();
    const start = performance.now();
    expect(await reaction("slow").execute({ ms: 50 }, testContext())).toEqual({ waited_ms: 50 });
    expect(performance.now() - start).toBeGreaterThanOrEqual(45); // marge pour la précision des minuteries
  });

  it("chaque appel est journalisé dans l'ordre, y compris celui qui échoue", async () => {
    const { reaction, calls } = setup();
    await reaction("echo").execute({ text: "a" }, testContext());
    await reaction("fail").execute({ code: "x" }, testContext()).catch(() => undefined);
    await reaction("slow").execute({ ms: 0 }, testContext());

    expect(calls).toEqual([
      { type: "echo", config: { text: "a" } },
      { type: "fail", config: { code: "x" } },
      { type: "slow", config: { ms: 0 } },
    ]);
  });

  it("le journal garde la config telle que reçue, même si l'appelant la modifie ensuite", async () => {
    const { reaction, calls } = setup();
    const config = { text: "reçu" };
    await reaction("echo").execute(config, testContext());
    config.text = "modifié";

    expect(calls[0]!.config).toEqual({ text: "reçu" });
  });

  it("deux services de test ne partagent ni occurrences ni journal", async () => {
    const first = setup();
    const second = setup();
    first.emit({ externalId: "1", output: { text: "a", number: 1 } });
    await first.reaction("echo").execute({ text: "a" }, testContext());

    expect((await second.manual.poll({}, 0, testContext())).occurrences).toEqual([]);
    expect(second.calls).toEqual([]);
  });
});
