// Scénario commun Drizzle / Prisma : les deux requêtes critiques du worker AREA,
// exécutées par 8 workers concurrents. Chaque ORM fournit claimJob et recordOccurrence.

export type Orm = {
  name: string;
  /** Prend un job (FOR UPDATE SKIP LOCKED) et le marque traité. false quand la file est vide. */
  claimJob(): Promise<boolean>;
  /** Insère l'occurrence (ON CONFLICT DO NOTHING RETURNING) et crée un run seulement si elle est nouvelle. */
  recordOccurrence(workflowId: number, externalId: string): Promise<void>;
  /** Requête SQL brute de contrôle (remise à zéro, comptages). */
  sql<T>(query: string): Promise<T[]>;
  close(): Promise<void>;
};

const WORKERS = 8;
const JOBS = 2000;
const OCCURRENCES = 500;

async function concurrently(work: () => Promise<void>): Promise<number> {
  const start = performance.now();
  await Promise.all(Array.from({ length: WORKERS }, work));
  return Math.round(performance.now() - start);
}

export async function runScenario(orm: Orm): Promise<void> {
  await orm.sql("TRUNCATE jobs RESTART IDENTITY");
  await orm.sql(`INSERT INTO jobs (status) SELECT 'queued' FROM generate_series(1, ${JOBS})`);
  const queueMs = await concurrently(async () => {
    while (await orm.claimJob());
  });
  const [jobs] = await orm.sql<{ once: number; several: number }>(
    "SELECT count(*) FILTER (WHERE processed_count = 1)::int AS once, count(*) FILTER (WHERE processed_count > 1)::int AS several FROM jobs",
  );

  await orm.sql("TRUNCATE trigger_events, runs RESTART IDENTITY");
  const ids = Array.from({ length: OCCURRENCES }, (_, i) => `mail-${i}`);
  const dedupMs = await concurrently(async () => {
    for (const id of [...ids].sort(() => Math.random() - 0.5)) await orm.recordOccurrence(1, id);
  });
  const [runs] = await orm.sql<{ runs: number }>("SELECT count(*)::int AS runs FROM runs");

  console.log(
    JSON.stringify({ orm: orm.name, jobsOnce: jobs.once, jobsSeveral: jobs.several, queueMs, runs: runs.runs, expectedRuns: OCCURRENCES, dedupMs }),
  );
  await orm.close();
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} manquant`);
  return value;
}
