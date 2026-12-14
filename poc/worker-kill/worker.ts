// Worker du PoC #108, lancé puis tué (SIGKILL) par run.ts. Il traite les jobs d'un workflow de 5 réactions qui ont
// chacune un effet chez un faux service (run.ts). Trois modes :
//   naif          : prend un job, appelle les 5 réactions, marque le job fini. Au redémarrage, relance depuis le début
//                   tout job resté « en cours ». C'est ce qu'on obtiendrait sans état par étape.
//   area-sans-cle : le vrai moteur d'AREA (file Postgres, bail, reprise du run, ENG-RETRY), sans clé d'idempotence.
//   area          : le vrai moteur d'AREA, avec la clé d'idempotence transmise au service (comme le nonce Discord).
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { pool } from "../../apps/server/src/db/client.js";
import { createJobHandler } from "../../apps/server/src/engine/run.js";
import type { Reaction, Service } from "../../apps/server/src/services/types.js";
import { JobError } from "../../apps/server/src/worker/errors.js";
import { claimNextJob, failInterruptedJobs, runJobLanes } from "../../apps/server/src/worker/jobs.js";
import type { RetryPolicy } from "../../apps/server/src/worker/retry.js";

// zod est une dépendance du serveur : on la prend dans apps/server (ce dossier n'a pas de node_modules).
const { z } = createRequire(new URL("../../apps/server/package.json", import.meta.url))("zod") as typeof import("zod");

const mode = process.argv[2] as "naif" | "area-sans-cle" | "area";
const serviceUrl = process.argv[3]!;

/** Après l'effet, la réponse du service tarde : un worker tué pendant ce délai a agi sans avoir pu l'enregistrer. */
const RESPONSE_DELAY_MS = 120;
/** Bail : au-delà, un job « en cours » est considéré comme abandonné par un worker mort. Bien plus long qu'un nœud. */
const LOCK_TIMEOUT_MS = 1500;
/** Retry rapide pour le PoC : mêmes règles que la production, délais courts. */
const POLICY: RetryPolicy = { maxAttempts: 20, baseDelayMs: 100, multiplier: 1, maxDelayMs: 100 };
const CONCURRENCY = 4;

async function effect(label: string, idempotencyKey: string | undefined): Promise<void> {
  const response = await fetch(`${serviceUrl}/effect`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label, key: idempotencyKey }),
  });
  if (!response.ok) throw new JobError("poc_unavailable");
  await sleep(RESPONSE_DELAY_MS);
}

async function runAreaMode(withKey: boolean): Promise<void> {
  const params = z.strictObject({ label: z.string() });
  const reaction: Reaction<typeof params> = {
    type: "effect", name: { fr: "effet", en: "effect" }, description: { fr: "effet", en: "effect" }, params,
    outputs: [{ key: "done", type: "string", description: { fr: "fait", en: "done" } }],
    async execute(config, { idempotencyKey }) {
      await effect(config.label, withKey ? idempotencyKey : undefined);
      return { done: config.label };
    },
  };
  const service: Service = { id: "poc", name: { fr: "PoC", en: "PoC" }, auth: "api_key", actions: [], reactions: [reaction] };

  const stop = new AbortController();
  process.once("SIGTERM", () => stop.abort());
  // Comme la tâche d'entretien du vrai worker : rattrape les jobs d'un worker mort (bail périmé).
  const recover = setInterval(() => void failInterruptedJobs(LOCK_TIMEOUT_MS, POLICY).catch(() => undefined), 300);
  await runJobLanes(createJobHandler({ registry: [service] }), {
    concurrency: CONCURRENCY, idleMs: 50, signal: stop.signal, retry: POLICY, onError: () => undefined,
  });
  clearInterval(recover);
}

async function runNaiveMode(): Promise<void> {
  // Reprise naïve : tout ce qui était en cours est relancé depuis le début.
  await pool.query("UPDATE jobs SET status = 'pending', locked_at = NULL WHERE status = 'running'");
  let stopped = false;
  process.once("SIGTERM", () => { stopped = true; });
  const lane = async () => {
    while (!stopped) {
      const job = await claimNextJob();
      if (!job) {
        await sleep(50);
        continue;
      }
      const { rows } = await pool.query<{ label: string }>(
        "SELECT config->>'label' AS label FROM workflow_nodes WHERE workflow_id = $1 AND kind = 'reaction' ORDER BY position",
        [job.workflowId],
      );
      const occurrence = (job.payload as { occurrence: string }).occurrence;
      for (const { label } of rows) await effect(label.replace("{{ trigger.occurrence }}", occurrence), undefined);
      await pool.query("UPDATE jobs SET status = 'done', locked_at = NULL WHERE id = $1", [job.id]);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, lane));
}

if (mode === "naif") await runNaiveMode();
else await runAreaMode(mode === "area");
await pool.end();
