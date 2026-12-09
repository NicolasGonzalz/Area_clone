// Service de test interne (#107) : déterministe, sans réseau, sans compte OAuth.
// Il sert à tester le moteur et le polling (chaîne, condition, valeurs manquantes, échecs, lenteur).
//
// Il n'est enregistré que dans les tests : il ne figure pas dans src/services/registry.ts,
// n'apparaît donc pas dans /about.json et ne compte pas dans S, A et R.
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { CallContext, NodeOutput, Occurrence, PollingAction, Reaction, Service } from "../../src/services/types.js";
import { JobError } from "../../src/worker/errors.js";

export const TEST_SERVICE_ID = "test";

/** Contexte d'appel pour un test : pas d'identifiants (service à clé globale), signal jamais déclenché par défaut. */
export function testContext(signal: AbortSignal = new AbortController().signal): CallContext {
  return { credentials: null, signal };
}

/** Un appel reçu par une réaction : permet de compter les effets (exécutés une fois, deux fois, jamais). */
export type TestCall = { type: string; config: unknown };

export type TestService = {
  service: Service;
  /**
   * Ajoute des occurrences au journal du service. Le premier poll (curseur null) sert de baseline :
   * il ne renvoie rien. Un test émet donc après ce premier poll, comme pour un vrai service.
   */
  emit: (...occurrences: Occurrence[]) => void;
  /** Tous les appels reçus par les réactions, dans l'ordre, avec une copie de leur config. */
  calls: TestCall[];
};

/** Crée un service de test neuf : chaque test a son propre journal d'occurrences et d'appels. */
export function createTestService(): TestService {
  // Journal en ajout seul, comme l'historique d'un vrai service : relire depuis un ancien curseur
  // renvoie les mêmes occurrences (cas d'une transaction de poll annulée), et la dédup en base fait le tri.
  const emitted: Occurrence[] = [];
  const calls: TestCall[] = [];
  const record = (type: string, config: unknown) => { calls.push({ type, config: structuredClone(config) }); };

  // Déclencheur en polling. Le curseur est la position dans le journal.
  const manualParams = z.strictObject({});
  const manual: PollingAction<typeof manualParams> = {
    mode: "polling",
    type: "manual",
    name: { fr: "Déclenchement manuel", en: "Manual trigger" },
    description: { fr: "Occurrences fournies par le test.", en: "Occurrences supplied by the test." },
    params: manualParams,
    outputs: [
      { key: "text", type: "string", description: { fr: "Texte de l'occurrence", en: "Occurrence text" } },
      { key: "number", type: "number", description: { fr: "Nombre de l'occurrence", en: "Occurrence number" } },
    ],
    async poll(_config, cursor) {
      if (cursor === null) return { cursor: emitted.length, occurrences: [] }; // baseline
      return { cursor: emitted.length, occurrences: emitted.slice(cursor as number) };
    },
  };

  const echoParams = z.strictObject({ text: z.string() });
  const echo: Reaction<typeof echoParams> = {
    type: "echo",
    name: { fr: "Écho", en: "Echo" },
    description: { fr: "Renvoie le texte reçu.", en: "Returns the received text." },
    params: echoParams,
    outputs: [{ key: "text", type: "string", description: { fr: "Texte reçu", en: "Received text" } }],
    async execute(config) {
      record("echo", config);
      return { text: config.text } satisfies NodeOutput;
    },
  };

  // Renvoie seulement les valeurs données : de quoi tester une condition sur un nombre ou un booléen
  // produit par une étape, et `missing_value` quand une étape suivante lit une clé déclarée mais absente.
  const valuesParams = z.strictObject({ text: z.string().optional(), number: z.number().optional(), flag: z.boolean().optional() });
  const values: Reaction<typeof valuesParams> = {
    type: "values",
    name: { fr: "Valeurs", en: "Values" },
    description: { fr: "Renvoie les valeurs données, et seulement celles-là.", en: "Returns the given values, and only those." },
    params: valuesParams,
    outputs: [
      { key: "text", type: "string", description: { fr: "Texte donné", en: "Given text" } },
      { key: "number", type: "number", description: { fr: "Nombre donné", en: "Given number" } },
      { key: "flag", type: "boolean", description: { fr: "Booléen donné", en: "Given boolean" } },
    ],
    async execute(config) {
      record("values", config);
      return Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined)) as NodeOutput;
    },
  };

  // Pas de `.default()` dans les paramètres : le JSON Schema publié dans /about.json marquerait `code`
  // comme obligatoire alors que zod l'accepte absent.
  const failParams = z.strictObject({ code: z.string().min(1).optional(), raw: z.boolean().optional() });
  const fail: Reaction<typeof failParams> = {
    type: "fail",
    name: { fr: "Échec", en: "Failure" },
    description: {
      fr: "Échoue toujours : JobError avec le code donné, ou erreur quelconque si `raw`.",
      en: "Always fails: JobError with the given code, or a plain error when `raw`.",
    },
    params: failParams,
    outputs: [],
    async execute(config) {
      record("fail", config);
      const code = config.code ?? "test_failure";
      // `raw` imite une erreur de bibliothèque tierce, dont le message ne doit jamais être stocké.
      throw config.raw ? new Error(code) : new JobError(code);
    },
  };

  // Respecte le signal de l'appel, comme une vraie requête HTTP : elle s'arrête dès qu'il est déclenché.
  const slowParams = z.strictObject({ ms: z.number().int().min(0).max(60_000) });
  const slow: Reaction<typeof slowParams> = {
    type: "slow",
    name: { fr: "Lente", en: "Slow" },
    description: { fr: "Attend la durée donnée, puis réussit.", en: "Waits for the given duration, then succeeds." },
    params: slowParams,
    outputs: [{ key: "waited_ms", type: "number", description: { fr: "Durée attendue (ms)", en: "Waited duration (ms)" } }],
    async execute(config, { signal }) {
      record("slow", config);
      await sleep(config.ms, undefined, { signal });
      return { waited_ms: config.ms };
    },
  };

  const service: Service = {
    id: TEST_SERVICE_ID,
    name: { fr: "Service de test", en: "Test service" },
    auth: "api_key", // pas de compte à connecter : `credentials` vaut null
    actions: [manual],
    reactions: [echo, values, fail, slow],
  };

  return { service, emit: (...occurrences) => { emitted.push(...occurrences); }, calls };
}
