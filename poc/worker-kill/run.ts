// PoC #108 : « une occurrence ne lance qu'un run, et une réaction n'a pas son effet deux fois, même si le worker est
// tué en plein run ». Lancé par run.sh (seul Docker est nécessaire), depuis apps/server, sur la base `area_poc`.
//
// Pour chaque mode de worker.ts : 40 occurrences d'un workflow de 5 réactions (200 effets attendus), enregistrées par
// la fonction partagée recordOccurrence (dédup). Le worker est tué (SIGKILL) 4 fois à un instant tiré au hasard
// (graine fixe : résultats reproductibles), relancé, puis laissé finir. Un faux service compte chaque effet reçu.
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { db, pool } from "../../apps/server/src/db/client.js";
import { recordOccurrence } from "../../apps/server/src/triggers/occurrences.js";

const OCCURRENCES = 40;
const REACTIONS = 5;
const KILLS = 4;
const MODES = ["naif", "area-sans-cle", "area"] as const;
type Mode = (typeof MODES)[number];

// ===== Faux service : compte les effets ; dédoublonne par clé quand il en reçoit une (comme `enforce_nonce` Discord) =====
const effects = new Map<string, number>();
const seenKeys = new Set<string>();
let deduplicated = 0;
const service = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const { label, key } = JSON.parse(body) as { label: string; key?: string };
    if (key !== undefined && seenKeys.has(key)) deduplicated += 1; // déjà fait : renvoie le résultat, sans nouvel effet
    else {
      if (key !== undefined) seenKeys.add(key);
      effects.set(label, (effects.get(label) ?? 0) + 1);
    }
    response.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
});
await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
const serviceUrl = `http://127.0.0.1:${(service.address() as { port: number }).port}`;

/** Effets reçus, dédoublonnés compris : tout appel du worker au service. */
const totalEffects = () => [...effects.values()].reduce((sum, count) => sum + count, 0) + deduplicated;

// ===== Tirage reproductible des instants de kill =====
let seed = 108;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function startWorker(mode: Mode): ChildProcess {
  // Même Node et même chargeur TypeScript (tsx) que ce script.
  return spawn(process.execPath, [...process.execArgv, new URL("./worker.ts", import.meta.url).pathname, mode, serviceUrl],
    { stdio: ["ignore", "ignore", "inherit"], env: process.env });
}
const exited = (child: ChildProcess) => new Promise<void>((resolve) => {
  if (child.exitCode !== null || child.signalCode !== null) resolve();
  else child.once("exit", () => resolve());
});

async function seedScenario(): Promise<{ workflowId: string; triggerId: string }> {
  await pool.query("DELETE FROM users WHERE email LIKE 'poc-%'"); // la cascade vide workflows, jobs, runs
  const { rows: [user] } = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, email_verified_at, terms_accepted_at, terms_version)
     VALUES ('poc-108@area.local', 'x', now(), now(), 'poc') RETURNING id`);
  const { rows: [workflow] } = await pool.query<{ id: string }>(
    "INSERT INTO workflows (user_id, name, enabled) VALUES ($1, 'PoC 108', true) RETURNING id", [user!.id]);
  const { rows: [trigger] } = await pool.query<{ id: string }>(
    `INSERT INTO workflow_nodes (workflow_id, key, position, kind, service, type, config)
     VALUES ($1, 'trigger', 1, 'trigger', 'poc', 'manual', '{}') RETURNING id`, [workflow!.id]);
  for (let index = 1; index <= REACTIONS; index++) {
    await pool.query(
      `INSERT INTO workflow_nodes (workflow_id, key, position, kind, service, type, config)
       VALUES ($1, $2, $3, 'reaction', 'poc', 'effect', $4)`,
      [workflow!.id, `node_${index}`, index + 1, JSON.stringify({ label: `{{ trigger.occurrence }}:node_${index}` })]);
  }
  return { workflowId: workflow!.id, triggerId: trigger!.id };
}

type Result = {
  mode: Mode; occurrences: number; jobs: number; runsMax: number; effects: number; duplicates: number; missing: number;
  deduplicated: number; jobsDone: number; seconds: number;
};

async function scenario(mode: Mode): Promise<Result> {
  effects.clear();
  seenKeys.clear();
  deduplicated = 0;
  const { workflowId, triggerId } = await seedScenario();
  // Chaque occurrence est enregistrée deux fois (un renvoi du service) : la dédup ne doit garder qu'un job.
  for (let index = 1; index <= OCCURRENCES; index++) {
    for (let copy = 0; copy < 2; copy++) {
      await recordOccurrence(db, triggerId, { externalId: `o-${index}`, output: { occurrence: `o-${index}` } });
    }
  }

  const started = Date.now();
  for (let kill = 0; kill < KILLS; kill++) {
    const worker = startWorker(mode);
    // Tué en plein travail : après un nombre d'effets tiré au hasard depuis son démarrage (le démarrage lui-même
    // prend plus d'une seconde), puis un instant tiré au hasard dans la durée d'un nœud.
    const before = totalEffects();
    const after = before + 5 + Math.floor(random() * 20);
    while (totalEffects() < after && worker.exitCode === null) await sleep(5);
    await sleep(Math.floor(random() * 120));
    worker.kill("SIGKILL");
    await exited(worker);
  }
  const worker = startWorker(mode);
  const deadline = Date.now() + 120_000;
  for (;;) {
    const { rows: [left] } = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM jobs WHERE workflow_id = $1 AND status IN ('pending', 'running')", [workflowId]);
    if (left!.count === 0 || Date.now() > deadline) break;
    await sleep(200);
  }
  worker.kill("SIGTERM");
  await exited(worker);

  const { rows: [jobs] } = await pool.query<{ total: number; done: number }>(
    "SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'done')::int AS done FROM jobs WHERE workflow_id = $1",
    [workflowId]);
  const { rows: [runs] } = await pool.query<{ max: number | null }>(
    "SELECT max(n)::int AS max FROM (SELECT count(*) AS n FROM runs WHERE workflow_id = $1 GROUP BY job_id) AS per_job", [workflowId]);
  const expected = Array.from({ length: OCCURRENCES }, (_, o) =>
    Array.from({ length: REACTIONS }, (_, n) => `o-${o + 1}:node_${n + 1}`)).flat();
  return {
    mode, occurrences: OCCURRENCES, jobs: jobs!.total, jobsDone: jobs!.done, runsMax: runs!.max ?? 0,
    effects: [...effects.values()].reduce((sum, count) => sum + count, 0),
    duplicates: expected.filter((label) => (effects.get(label) ?? 0) > 1).length,
    missing: expected.filter((label) => (effects.get(label) ?? 0) === 0).length,
    deduplicated, seconds: Math.round((Date.now() - started) / 100) / 10,
  };
}

const results: Result[] = [];
for (const mode of MODES) {
  const result = await scenario(mode);
  results.push(result);
  console.log(JSON.stringify(result));
}
await pool.query("DELETE FROM users WHERE email LIKE 'poc-%'");
await pool.end();
service.close();

const table = [
  "| Mode | Jobs (40 occurrences, chacune reçue 2 fois) | Jobs finis | Runs par job (max) | Effets reçus (200 attendus) | Effets en double | Effets manquants | Appels dédoublonnés par clé | Durée |",
  "|---|---|---|---|---|---|---|---|---|",
  ...results.map((r) => `| ${r.mode} | ${r.jobs} | ${r.jobsDone} | ${r.mode === "naif" ? "—" : r.runsMax} | ${r.effects} | **${r.duplicates}** | ${r.missing} | ${r.deduplicated} | ${r.seconds} s |`),
].join("\n");
writeFileSync(new URL("./results.md", import.meta.url),
  `# Résultats du PoC #108 (${new Date().toISOString().slice(0, 10)})\n\n${KILLS} kills (SIGKILL) par mode, graine 108.\n\n${table}\n`);
console.log(`\n${table}`);
