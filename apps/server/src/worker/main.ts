// Point d'entrée du processus worker.
import { pool } from "../db/client.js";
import { requireIntEnv } from "../shared/env.js";
import { drainJobs, failInterruptedJobs, purgeOldEvents, type JobHandler } from "./jobs.js";
import { runLoop } from "./loop.js";
import { every } from "./periodic.js";

const intervalMs = requireIntEnv("WORKER_INTERVAL_MS");
// Nombre de jobs exécutés en parallèle par ce worker. Doit rester sous la taille du pool de connexions (10).
const concurrency = requireIntEnv("WORKER_CONCURRENCY");
if (concurrency < 1 || concurrency > 8) throw new Error("WORKER_CONCURRENCY doit être entre 1 et 8");

// Seuils de doc/schema-db.md (section 3), à revoir après le MVP avec les temps réels des services.
const MINUTE = 60_000;
const JOB_LOCK_TIMEOUT_MS = 10 * MINUTE;  // au-dessus de la durée max d'un job (50 nœuds × 10 s)
const EVENT_RETENTION_DAYS = 30;

// Fail fast : si la base est injoignable, on s'arrête tout de suite plutôt qu'au premier job.
await pool.query("SELECT 1");
console.log(`worker : connecté à la base, ${concurrency} job(s) en parallèle`);

// Arrêt propre (Ctrl+C, docker stop) : on termine les jobs en cours, puis on ferme la base.
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => stop.abort());
}

// Le moteur d'exécution arrive avec #34 : d'ici là, un job pris échoue avec une raison explicite.
const executeJob: JobHandler = async () => {
  throw new Error("engine_not_implemented");
};

const markInterruptedJobs = every(MINUTE, async () => {
  const count = await failInterruptedJobs(JOB_LOCK_TIMEOUT_MS);
  if (count > 0) console.log(`worker : ${count} job(s) interrompu(s) marqué(s) failed`);
});
const purgeEvents = every(24 * 60 * MINUTE, async () => {
  const count = await purgeOldEvents(EVENT_RETENTION_DAYS);
  if (count > 0) console.log(`worker : ${count} occurrence(s) de plus de ${EVENT_RETENTION_DAYS} jours supprimée(s)`);
});

await runLoop(async () => {
  await markInterruptedJobs();
  await purgeEvents();
  await drainJobs(executeJob, concurrency, stop.signal);
  // Dev 2 : poller les déclencheurs dus (#104).
}, intervalMs, stop.signal);

await pool.end();
console.log("worker : arrêté proprement");
