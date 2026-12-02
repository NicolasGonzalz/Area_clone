// Point d'entrée du processus worker.
import { pool } from "../db/client.js";
import { requireIntEnv } from "../shared/env.js";
import { runLoop } from "./loop.js";

const intervalMs = requireIntEnv("WORKER_INTERVAL_MS");

// Fail fast : si la base est injoignable, on s'arrête tout de suite plutôt qu'au premier job.
await pool.query("SELECT 1");
console.log("worker : connecté à la base");

// Arrêt propre (Ctrl+C, docker stop) : on termine le tour en cours, puis on ferme la base.
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => stop.abort());
}

await runLoop(async () => {
  // Dev 2 : prendre les jobs dus, poller les déclencheurs, marquer les jobs interrompus.
}, intervalMs, stop.signal);

await pool.end();
console.log("worker : arrêté proprement");