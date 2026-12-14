// Preuve SEC-CRYPTO (#95, doc/security/sec-crypto.md) : ce que voit un attaquant qui a volé la base, ou les logs.
// Un AREA complet tourne sur un faux GitHub : connexion OAuth2, webhook signé, puis création d'une issue par le moteur.
// Les jetons sont faux et tirés au hasard : on sait donc exactement quoi chercher dans la base et dans les logs.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyServerOptions } from "fastify";
import { createSession } from "../src/auth/sessions.js";
import { githubProvider } from "../src/connections/providers.js";
import { db, pool } from "../src/db/client.js";
import { jobs, serviceConnections, users, webhookSubscriptions, workflowNodes } from "../src/db/schema.js";
import { connectionCredentials } from "../src/engine/credentials.js";
import { createJobHandler } from "../src/engine/run.js";
import { createGithubService } from "../src/services/github.js";
import { createTokenCipher, type TokenCipher } from "../src/shared/token-cipher.js";
import { processNextJob } from "../src/worker/jobs.js";
import { buildTestApp } from "./helpers/app.js";

// Les vrais logs de l'api (mêmes réglages qu'en prod), écrits ici au lieu de la sortie standard.
const logs = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock("fastify", async (importOriginal) => {
  const original = await importOriginal<typeof import("fastify")>();
  const stream = new Writable({ write(chunk, _encoding, done) { logs.lines.push(String(chunk)); done(); } });
  return { ...original, default: (options: FastifyServerOptions) => original.default({ ...options, logger: { stream } }) };
});
// Le worker, lui, écrit avec console.
for (const method of ["log", "warn", "error"] as const) {
  vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { logs.lines.push(args.map(String).join(" ")); });
}

const cipher = createTokenCipher({ id: "k1", key: randomBytes(32) });
/** Ce que serait AREA sans SEC-CRYPTO : le « avant » de la preuve. */
const noEncryption: TokenCipher = { encrypt: (text) => text, decrypt: (text) => text, isStale: () => false };

const createdUsers: string[] = [];
beforeEach(() => { logs.lines = []; });
afterAll(async () => {
  for (const id of createdUsers) await db.delete(users).where(eq(users.id, id));
  await pool.end();
});

/** Toutes les lignes de toutes les tables, en texte : ce que contient un `pg_dump`. */
async function dumpDatabase(): Promise<string> {
  const tables = await db.execute<{ name: string }>(
    sql`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
  const dump: string[] = [];
  for (const { name } of tables.rows) {
    const rows = await db.execute<{ line: string }>(sql`SELECT t::text AS line FROM ${sql.identifier(name)} t`);
    dump.push(...rows.rows.map((row) => `${name} ${row.line}`));
  }
  return dump.join("\n");
}

/** Un utilisateur connecte GitHub, puis active « nouvelle issue sur area → créer une issue sur suivi ». */
async function setUpArea(tokenCipher: TokenCipher) {
  const tokens = { access: `gho_faux_${randomUUID()}`, refresh: `ghr_faux_${randomUUID()}` };
  let webhookSecret = "";
  const githubCalls: { path: string; authorization: string | undefined }[] = [];
  let issueStatus = 201;
  const fakeGithub = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    githubCalls.push({ path, authorization: (init?.headers as Record<string, string>).authorization });
    if (path === "/login/oauth/access_token") {
      return Response.json({ access_token: tokens.access, refresh_token: tokens.refresh, scope: "repo,admin:repo_hook" });
    }
    if (path.endsWith("/hooks")) {
      webhookSecret = JSON.parse(String(init?.body)).config.secret;
      return Response.json({ id: 1 }, { status: 201 });
    }
    return Response.json({ number: 7, html_url: "https://github.com/equipe/suivi/issues/7" }, { status: issueStatus });
  }) as typeof fetch;

  const services = [createGithubService({ fetch: fakeGithub })];
  const app = await buildTestApp({
    services, tokenCipher, fetch: fakeGithub, oauthProviders: [githubProvider("client-id", "client-secret")],
    publicApiUrl: "https://area.example/api",
  });
  const [user] = await db.insert(users).values({
    email: `crypto-${randomUUID()}@area.test`, passwordHash: "x", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "test",
  }).returning({ id: users.id });
  const userId = user!.id;
  createdUsers.push(userId);
  const headers = { authorization: `Bearer ${(await createSession(db, userId)).token}` };

  const authorize = await app.inject({ method: "GET", url: "/connections/github/authorize", headers });
  const state = new URL(authorize.json().url).searchParams.get("state")!;
  const binding = authorize.cookies.find((cookie) => cookie.name === "area_oauth")!.value;
  const back = await app.inject({
    method: "GET", url: `/connections/github/callback?${new URLSearchParams({ code: "le-code", state })}`,
    cookies: { area_oauth: binding },
  });
  expect(back.headers.location).toContain("connected=github");

  const created = await app.inject({
    method: "POST", url: "/workflows", headers, payload: {
      name: "Suivi des issues",
      trigger: { service: "github", type: "new_issue", config: { repo: "equipe/area" } },
      steps: [{ key: "node_1", service: "github", type: "create_issue", config: { repo: "equipe/suivi", title: "{{ trigger.title }}" } }],
    },
  });
  const workflowId: string = created.json().id;
  expect((await app.inject({ method: "POST", url: `/workflows/${workflowId}/enable`, headers })).statusCode).toBe(200);
  const [trigger] = await db.select({ id: workflowNodes.id }).from(workflowNodes)
    .where(and(eq(workflowNodes.workflowId, workflowId), eq(workflowNodes.kind, "trigger")));

  /** GitHub signale une issue (envoi signé), puis le worker exécute le workflow. Renvoie le dernier job. */
  async function runOnce(issueId: number) {
    const body = JSON.stringify({
      action: "opened", repository: { full_name: "equipe/area" },
      issue: { id: issueId, number: issueId, title: "Bug", html_url: "https://github.com/equipe/area/issues/1", user: { login: "marin" } },
    });
    const received = await app.inject({
      method: "POST", url: `/webhooks/github/${trigger!.id}`, payload: body, headers: {
        "content-type": "application/json", "x-github-event": "issues", "x-github-delivery": randomUUID(),
        "x-hub-signature-256": `sha256=${createHmac("sha256", webhookSecret).update(body).digest("hex")}`,
      },
    });
    expect(received.statusCode).toBe(204);
    const handler = createJobHandler({ registry: services, credentialsFor: connectionCredentials(tokenCipher) });
    while (await processNextJob(handler)) { /* job suivant */ }
    const rows = await db.select().from(jobs).where(eq(jobs.workflowId, workflowId)).orderBy(jobs.createdAt);
    return rows.at(-1)!;
  }

  return {
    app, userId, triggerNodeId: trigger!.id, runOnce, githubCalls,
    failNextIssues: () => { issueStatus = 401; },
    secrets: [tokens.access, tokens.refresh, webhookSecret],
  };
}

/** Les valeurs telles que stockées : les logs ne doivent pas non plus contenir les jetons chiffrés. */
async function storedValues(area: { userId: string; triggerNodeId: string }): Promise<string[]> {
  const [connection] = await db.select().from(serviceConnections).where(eq(serviceConnections.userId, area.userId));
  const [subscription] = await db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.nodeId, area.triggerNodeId));
  return [connection!.accessToken, connection!.refreshToken!, subscription!.secret];
}

const found = (text: string, values: string[]) => values.filter((value) => text.includes(value));

describe("un attaquant a volé la base", () => {
  it("avant : sans chiffrement, le dump donne les deux jetons et le secret du webhook", async () => {
    const area = await setUpArea(noEncryption);
    expect(found(await dumpDatabase(), area.secrets)).toEqual(area.secrets);
    await area.app.close();
  });

  it("après : le dump ne contient que des valeurs chiffrées, même une fois le workflow exécuté", async () => {
    const area = await setUpArea(cipher);
    expect((await area.runOnce(1)).status).toBe("done");

    const dump = await dumpDatabase();
    const stored = await storedValues(area);
    expect(found(dump, stored)).toEqual(stored); // le dump contient bien ces lignes...
    for (const value of stored) expect(value).toMatch(/^k1(\.[\w-]+){3}$/);
    expect(found(dump, area.secrets)).toEqual([]); // ...mais aucun secret en clair, dans aucune table
    expect(stored.map((value) => cipher.decrypt(value))).toEqual(area.secrets);
    await area.app.close();
  });

  it("un seul octet modifié en base : le jeton est refusé, et GitHub n'est pas appelé", async () => {
    const area = await setUpArea(cipher);
    const [accessToken] = await storedValues(area);
    const parts = accessToken!.split(".");
    const ciphertext = Buffer.from(parts[3]!, "base64url");
    ciphertext[0]! ^= 1;
    parts[3] = ciphertext.toString("base64url");
    await db.update(serviceConnections).set({ accessToken: parts.join(".") }).where(eq(serviceConnections.userId, area.userId));

    const callsBefore = area.githubCalls.length;
    expect(await area.runOnce(2)).toMatchObject({ status: "failed", error: "credentials_unreadable" });
    expect(area.githubCalls).toHaveLength(callsBefore);
    await area.app.close();
  });
});

describe("un attaquant lit les logs", () => {
  it("aucun jeton, ni en clair ni chiffré, pendant un AREA complet : un run réussi, puis un run en échec", async () => {
    const area = await setUpArea(cipher);
    expect((await area.runOnce(3)).status).toBe("done");
    area.failNextIssues();
    expect(await area.runOnce(4)).toMatchObject({ status: "failed", error: "github_unauthorized" });

    // Le jeton a vraiment servi : sinon, ne pas le trouver dans les logs ne prouverait rien.
    expect(area.githubCalls.filter((call) => call.path === "/repos/equipe/suivi/issues").map((call) => call.authorization))
      .toEqual([`Bearer ${area.secrets[0]}`, `Bearer ${area.secrets[0]}`]);
    const output = logs.lines.join("\n");
    expect(output).toContain("/connections/github/callback"); // les logs de ces requêtes sont bien capturés
    expect(output).toContain(`/webhooks/github/${area.triggerNodeId}`);
    expect(found(output, [...area.secrets, ...await storedValues(area)])).toEqual([]);

    // Contrôle : la même recherche voit un jeton écrit par erreur, par l'api comme par le worker.
    area.app.log.info({ token: area.secrets[0] }, "fuite volontaire");
    console.error(`fuite volontaire ${area.secrets[1]}`);
    expect(found(logs.lines.join("\n"), area.secrets)).toEqual([area.secrets[0], area.secrets[1]]);
    await area.app.close();
  });
});
