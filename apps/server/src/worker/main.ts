// Point d'entrée du processus worker.
import { pool } from "../db/client.js";
import { serviceChecks } from "../engine/authorize.js";
import { connectionCredentials } from "../engine/credentials.js";
import { createJobHandler } from "../engine/run.js";
import { createDiscordChannelCheck } from "../services/discord-channels.js";
import { services } from "../services/registry.js";
import { requireIntEnv } from "../shared/env.js";
import { tokenCipherFromEnv } from "../shared/token-cipher.js";
import { describeError } from "./errors.js";
import { failInterruptedJobs, purgeOldEvents, runJobLanes } from "./jobs.js";
import { runLoop } from "./loop.js";
import { every } from "./periodic.js";
import { createPoller } from "./polling.js";
import { purgeExpiredTokens } from "./purge.js";

const intervalMs = requireIntEnv("WORKER_INTERVAL_MS");
// Nombre de jobs exécutés en parallèle par ce worker. Doit rester sous la taille du pool de connexions (10).
const concurrency = requireIntEnv("WORKER_CONCURRENCY");
if (concurrency < 1 || concurrency > 8) throw new Error("WORKER_CONCURRENCY doit être entre 1 et 8");

// Seuils de doc/schema-db.md (section 3), à revoir après le MVP avec les temps réels des services.
const MINUTE = 60_000;
// Le moteur renouvelle le bail avant chaque nœud : ce seuil n'est dépassé que par un worker mort ou bloqué,
// jamais par un run long (un nœud dure au plus 10 s).
const JOB_LOCK_TIMEOUT_MS = 10 * MINUTE;
const EVENT_RETENTION_DAYS = 30;
const DEFAULT_POLL_INTERVAL_MS = MINUTE; // pour une action qui ne déclare pas son intervalle

// Fail fast : si la base est injoignable au démarrage, on s'arrête tout de suite.
await pool.query("SELECT 1");
console.log(`worker : connecté à la base, ${concurrency} job(s) en parallèle`);

// Arrêt propre (Ctrl+C, docker stop) : les polls en cours sont annulés (sans risque), les jobs en cours se
// terminent (un run coupé au milieu aurait déjà eu des effets), puis on ferme la base. Voir stop_grace_period.
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => stop.abort());
}

// Moteur et polling sur le registre réel des services.
// Jetons OAuth des utilisateurs, déchiffrés au moment de l'appel (même clé que l'api, TOKEN_ENCRYPTION_KEY).
const credentialsFor = connectionCredentials(tokenCipherFromEnv());
// Avant chaque appel : le salon Discord doit être sur le serveur de l'utilisateur (#128, doc/schema-db.md, section 6).
const authorize = serviceChecks(createDiscordChannelCheck());
const executeJob = createJobHandler({ registry: services, credentialsFor, authorize });
const poller = createPoller({
  registry: services, credentialsFor, authorize, defaultIntervalMs: DEFAULT_POLL_INTERVAL_MS, batchSize: concurrency,
  signal: stop.signal,
});

const markInterruptedJobs = every(MINUTE, async () => {
  const count = await failInterruptedJobs(JOB_LOCK_TIMEOUT_MS);
  if (count > 0) console.log(`worker : ${count} job(s) interrompu(s) marqué(s) failed`);
});
const purgeEvents = every(24 * 60 * MINUTE, async () => {
  const count = await purgeOldEvents(EVENT_RETENTION_DAYS);
  if (count > 0) console.log(`worker : ${count} occurrence(s) de plus de ${EVENT_RETENTION_DAYS} jours supprimée(s)`);
});
const purgeTokens = every(60 * MINUTE, async () => {
  const counts = await purgeExpiredTokens();
  const purged = Object.entries(counts).filter(([, count]) => count > 0).map(([table, count]) => `${table} ${count}`);
  if (purged.length > 0) console.log(`worker : jetons expirés supprimés (${purged.join(", ")})`);
});

// Trois boucles indépendantes : un job lent ne retarde ni le polling ni l'entretien.
// Une erreur de la base est journalisée et la boucle réessaie au tour suivant, au lieu d'arrêter
// le worker en abandonnant les jobs en cours des autres voies.
await Promise.all([
  runJobLanes(executeJob, {
    concurrency,
    idleMs: intervalMs,
    signal: stop.signal,
    onError: (error) => console.error(`worker : erreur de la file, nouvel essai — ${describeError(error)}`),
  }),
  runLoop(async () => {
    try {
      await markInterruptedJobs();
      await purgeEvents();
      await purgeTokens();
    } catch (error) {
      console.error(`worker : erreur d'entretien, nouvel essai — ${describeError(error)}`);
    }
  }, intervalMs, stop.signal),
  // Polling : les échecs d'un service sont journalisés par le poller lui-même ; ici, seulement ceux de la base.
  runLoop(async () => {
    try {
      // Enchaîne les tours tant qu'il reste des nœuds dus (plus que batchSize), sauf arrêt demandé.
      while (!stop.signal.aborted && (await poller.pollDue()) === concurrency) {
        // nœuds suivants
      }
    } catch (error) {
      console.error(`worker : erreur du polling, nouvel essai — ${describeError(error)}`);
    }
  }, intervalMs, stop.signal),
]);

await pool.end();
console.log("worker : arrêté proprement");
