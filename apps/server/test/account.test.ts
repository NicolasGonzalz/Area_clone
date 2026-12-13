// Suppression du compte (DELETE /me) : toutes les données effacées, sessions coupées partout, webhooks retirés
// chez GitHub avec le jeton lu avant la suppression, et rien chez les autres utilisateurs.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { contractSchemas } from "../src/api/contract.js";
import {
  jobs, runs, serviceConnections, sessions, users, workflows,
} from "../src/db/schema.js";
import { createSession } from "../src/auth/sessions.js";
import { createGithubService } from "../src/services/github.js";
import { createTokenCipher } from "../src/shared/token-cipher.js";
import type { WorkflowInput } from "../src/workflows/types.js";
import { buildTestApp, TEST_WEB_URL } from "./helpers/app.js";
import { createTestService } from "./helpers/test-service.js";

const cipher = createTokenCipher({ id: "test", key: randomBytes(32) });

/** Faux GitHub : webhooks créés, puis supprimés (avec le jeton utilisé). */
let created: number[] = [];
let deleted: { path: string; token: string }[] = [];
const fakeGithub: typeof fetch = async (url, init) => {
  const path = String(url).replace("https://api.github.com", "");
  const token = String((init?.headers as Record<string, string>).authorization);
  if (init?.method === "POST") {
    created.push(1000 + created.length);
    return Response.json({ id: created.at(-1) }, { status: 201 });
  }
  deleted.push({ path, token });
  return new Response(null, { status: 204 });
};

let app: FastifyInstance;
const leftovers: string[] = [];
beforeAll(async () => {
  app = await buildTestApp({
    services: [createGithubService({ fetch: fakeGithub }), createTestService().service],
    tokenCipher: cipher, publicApiUrl: "https://area.example/api",
  });
});
beforeEach(() => {
  created = [];
  deleted = [];
});
afterAll(async () => {
  await db.delete(users).where(inArray(users.id, leftovers));
  await app.close();
  await pool.end();
});

const ajv = new Ajv({ strict: true });
ajvFormats.default(ajv);
for (const schema of contractSchemas) ajv.addSchema(schema);

async function userWithData() {
  const [user] = await db.insert(users).values({
    email: `compte-${randomUUID()}@area.test`, passwordHash: "x", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "test",
  }).returning({ id: users.id });
  leftovers.push(user!.id);
  await db.insert(serviceConnections).values({
    userId: user!.id, service: "github", accessToken: cipher.encrypt(`jeton-${user!.id}`), scopes: ["repo"],
  });
  const mobile = await createSession(db, user!.id);
  const web = await createSession(db, user!.id);
  const headers = { authorization: `Bearer ${mobile.token}` };

  // Un workflow GitHub activé (webhook créé), avec un run dans l'historique.
  const input: WorkflowInput = {
    name: "Issues", trigger: { service: "github", type: "new_issue", config: { repo: "area-team/area" } },
    steps: [{ key: "node_1", service: "test", type: "echo", config: { text: "{{ trigger.title }}" } }],
  };
  const { id } = (await app.inject({ method: "POST", url: "/workflows", headers, payload: input })).json();
  expect((await app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers })).statusCode).toBe(200);
  const [job] = await db.insert(jobs).values({ workflowId: id, payload: {}, status: "done" }).returning({ id: jobs.id });
  await db.insert(runs).values({ workflowId: id, jobId: job!.id, status: "success" });
  return { id: user!.id, workflowId: id, headers, webToken: web.token };
}

const remaining = async (userId: string, workflowId: string) => ({
  users: (await db.select().from(users).where(eq(users.id, userId))).length,
  sessions: (await db.select().from(sessions).where(eq(sessions.userId, userId))).length,
  connections: (await db.select().from(serviceConnections).where(eq(serviceConnections.userId, userId))).length,
  workflows: (await db.select().from(workflows).where(eq(workflows.userId, userId))).length,
  jobs: (await db.select().from(jobs).where(eq(jobs.workflowId, workflowId))).length,
  runs: (await db.select().from(runs).where(eq(runs.workflowId, workflowId))).length,
});

describe("DELETE /me", () => {
  it("efface le compte et toutes ses données, et coupe ses sessions sur tous les appareils", async () => {
    const owner = await userWithData();
    const other = await userWithData();
    expect(await remaining(owner.id, owner.workflowId)).toMatchObject({ users: 1, sessions: 2, connections: 1, workflows: 1, jobs: 1, runs: 1 });

    const response = await app.inject({ method: "DELETE", url: "/me", headers: owner.headers });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    expect(await remaining(owner.id, owner.workflowId)).toMatchObject({ users: 0, sessions: 0, connections: 0, workflows: 0, jobs: 0, runs: 0 });

    // La session mobile comme la session web ne servent plus à rien.
    expect((await app.inject({ method: "GET", url: "/me", headers: owner.headers })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/me", cookies: { area_session: owner.webToken } })).statusCode).toBe(401);

    // L'autre utilisateur n'a rien perdu.
    expect(await remaining(other.id, other.workflowId)).toMatchObject({ users: 1, sessions: 2, connections: 1, workflows: 1, jobs: 1, runs: 1 });
    expect((await app.inject({ method: "GET", url: "/me", headers: other.headers })).statusCode).toBe(200);
  });

  it("retire le webhook chez GitHub avec le jeton de l'utilisateur, lu avant la suppression", async () => {
    const owner = await userWithData();
    expect(created).toHaveLength(1);
    await app.inject({ method: "DELETE", url: "/me", headers: owner.headers });
    expect(deleted).toEqual([{ path: `/repos/area-team/area/hooks/${created[0]}`, token: `Bearer jeton-${owner.id}` }]);
  });

  it("web : exige l'Origin du site (CSRF), puis efface le cookie de session", async () => {
    const owner = await userWithData();
    const foreign = await app.inject({ method: "DELETE", url: "/me", cookies: { area_session: owner.webToken } });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json().error).toBe("invalid_origin");
    expect((await db.select().from(users).where(eq(users.id, owner.id))).length).toBe(1);

    const response = await app.inject({
      method: "DELETE", url: "/me", cookies: { area_session: owner.webToken }, headers: { origin: TEST_WEB_URL },
    });
    expect(response.statusCode).toBe(204);
    const cookie = response.cookies.find((c) => c.name === "area_session");
    expect(cookie?.value).toBe("");
    expect((await db.select().from(users).where(eq(users.id, owner.id))).length).toBe(0);
  });

  it("sans session : 401 au format Error du contrat, rien n'est supprimé", async () => {
    const response = await app.inject({ method: "DELETE", url: "/me" });
    expect(response.statusCode).toBe(401);
    expect(ajv.getSchema("Error")!(response.json())).toBe(true);
  });
});
