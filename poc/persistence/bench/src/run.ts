// Lance les scénarios sur les trois bases et affiche les résultats en Markdown.
import type { Mode, Store } from "./store.ts";
import { postgresStore } from "./stores/postgres.ts";
import { mysqlStore } from "./stores/mysql.ts";
import { mongoStore } from "./stores/mongo.ts";

const WORKERS = 8;
const JOBS = 2000;
const OCCURRENCES = 500;
const MODES: Mode[] = ["safe", "naive"];
const MODE_LABEL: Record<Mode, string> = { safe: "mécanisme défendu", naive: "contrôle naïf" };

// Corps HTTP tels qu'un client les enverrait : JSON.parse produit des chaînes ou des objets.
const LOGIN_PAYLOADS = [
  { label: "bon mot de passe (contrôle)", body: '{"username":"admin","password":"s3cret"}' },
  { label: "mauvais mot de passe (contrôle)", body: '{"username":"admin","password":"wrong"}' },
  { label: "injection SQL `admin' -- `", body: `{"username":"admin' -- ","password":"wrong"}` },
  { label: 'objet `{"password":1}`', body: '{"username":"admin","password":{"password":1}}' },
  { label: 'opérateur `{"$ne":null}`', body: '{"username":"admin","password":{"$ne":null}}' },
];

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

type Timing = { ms: number; conflicts: number };

/** Exécute work ; un conflit de concurrence est compté puis rejoué, toute autre erreur remonte. */
async function retryOnConflict<T>(store: Store, counter: { conflicts: number }, work: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await work();
    } catch (error) {
      if (!store.isConflict(error)) throw error;
      counter.conflicts++;
    }
  }
}

async function drainQueue(store: Store, mode: Mode): Promise<Timing> {
  await store.resetJobs(JOBS);
  const counter = { conflicts: 0 };
  const start = performance.now();
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      while (await retryOnConflict(store, counter, () => store.processNextJob(mode)));
    }),
  );
  return { ms: Math.round(performance.now() - start), conflicts: counter.conflicts };
}

async function pollOverlapping(store: Store, mode: Mode): Promise<Timing> {
  await store.resetOccurrences();
  const counter = { conflicts: 0 };
  const occurrences = Array.from({ length: OCCURRENCES }, (_, i) => `mail-${i}`);
  const start = performance.now();
  // Chaque poller voit toutes les occurrences, dans un ordre différent : chevauchement maximal.
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      for (const externalId of shuffled(occurrences)) {
        await retryOnConflict(store, counter, () => store.recordOccurrence(mode, 1, externalId));
      }
    }),
  );
  return { ms: Math.round(performance.now() - start), conflicts: counter.conflicts };
}

async function describeLogin(login: (u: unknown, p: unknown) => Promise<string | null>, body: string): Promise<string> {
  const { username, password } = JSON.parse(body);
  try {
    const user = await login(username, password);
    return user === null ? "refusé" : `**connecté en ${user}**`;
  } catch (error) {
    return `erreur : ${(error as Error).message.split("\n")[0].slice(0, 60)}`;
  }
}

async function main(): Promise<void> {
  const stores = [
    postgresStore(WORKERS),
    mysqlStore(WORKERS, "REPEATABLE READ"),
    mysqlStore(WORKERS, "READ COMMITTED"),
    await mongoStore(WORKERS),
  ];
  const header = `| | ${stores.map((s) => s.name).join(" | ")} |\n|---|${stores.map(() => "---").join("|")}|`;

  console.log(`Exécuté le ${new Date().toISOString()} - ${WORKERS} workers concurrents, chacun avec sa connexion.\n`);

  console.log(`### File d'attente : ${JOBS} jobs, ${WORKERS} workers\n`);
  console.log("Attendu : chaque job traité exactement 1 fois.\n");
  console.log(header);
  for (const mode of MODES) {
    const cells: string[] = [];
    for (const store of stores) {
      const { ms, conflicts } = await drainQueue(store, mode);
      const { once, several, never } = await store.jobCounts();
      cells.push(`${once} × 1, **${several} × ≥2**, ${never} × 0 - ${ms} ms, ${conflicts} conflits rejoués`);
    }
    console.log(`| ${MODE_LABEL[mode]} | ${cells.join(" | ")} |`);
  }

  console.log(`\n### Déduplication : ${OCCURRENCES} occurrences vues par ${WORKERS} polls qui se chevauchent\n`);
  console.log(`Attendu : ${OCCURRENCES} runs, un par occurrence.\n`);
  console.log(header);
  for (const mode of MODES) {
    const cells: string[] = [];
    for (const store of stores) {
      const { ms, conflicts } = await pollOverlapping(store, mode);
      const { occurrences, runs } = await store.runCounts(mode);
      cells.push(`${runs} runs pour ${occurrences} occurrences (**${runs - occurrences} en double**) - ${ms} ms, ${conflicts} conflits rejoués`);
    }
    console.log(`| ${MODE_LABEL[mode]} | ${cells.join(" | ")} |`);
  }

  console.log("\n### Transaction sur deux tables / collections (curseur + événement + run)\n");
  console.log(header);
  const txCells: string[] = [];
  for (const store of stores) {
    const error = await store.transactionError();
    txCells.push(error === null ? "acceptée" : `**refusée** : ${error}`);
  }
  console.log(`| transaction | ${txCells.join(" | ")} |`);

  console.log("\n### Injection sur un login (identifiants de test)\n");
  console.log("Attendu : connecté seulement avec le bon mot de passe.\n");
  console.log(`| Requête | Corps envoyé | ${stores.map((s) => s.name).join(" | ")} |`);
  console.log(`|---|---|${stores.map(() => "---").join("|")}|`);
  for (const store of stores) await store.resetUsers();
  for (const [kind, pick] of [
    ["concaténation de chaînes", (s: Store) => s.loginConcatenated?.bind(s)],
    ["paramétrée / filtre du driver", (s: Store) => s.loginParameterized.bind(s)],
  ] as const) {
    for (const payload of LOGIN_PAYLOADS) {
      const cells: string[] = [];
      for (const store of stores) {
        const login = pick(store);
        cells.push(login ? await describeLogin(login, payload.body) : "sans objet");
      }
      console.log(`| ${kind} | ${payload.label} | ${cells.join(" | ")} |`);
    }
  }

  for (const store of stores) await store.close();
}

await main();
