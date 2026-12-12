// Connexions des services (#25) : lister et déconnecter, de bout en bout sur le vrai Postgres.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../src/db/client.js";
import { jobs, serviceConnections, triggerStates, users, workflowNodes, workflows } from "../src/db/schema.js";
import { contractSchemas } from "../src/api/contract.js";
import { createSession } from "../src/auth/sessions.js";
import type { Service } from "../src/services/types.js";
import { missingConnections } from "../src/workflows/connections.js";
import { activateWorkflow } from "../src/workflows/store.js";
import type { WorkflowInput } from "../src/workflows/types.js";
import { buildTestApp } from "./helpers/app.js";
import { createTestService } from "./helpers/test-service.js";

let app: FastifyInstance;

// Deux services OAuth2 minimaux : on en déconnecte un, l'autre ne doit pas bouger.
const label = { fr: "x", en: "x" };
const oauthService = (id: string): Service => ({
  id, name: { fr: id, en: id }, auth: "oauth2",
  actions: [{
    mode: "polling", type: "tick", name: label, description: label, params: z.strictObject({}), outputs: [],
    poll: async () => ({ cursor: null, occurrences: [] }),
  }],
  reactions: [{ type: "act", name: label, description: label, params: z.strictObject({}), outputs: [], execute: async () => ({}) }],
});
const services = [createTestService().service, oauthService("alpha"), oauthService("beta")];
const createdUsers: string[] = [];

beforeAll(async () => {
  app = await buildTestApp({ services });
});

afterAll(async () => {
  for (const id of createdUsers) await db.delete(users).where(eq(users.id, id));
  await app.close();
  await pool.end();
});

const ajv = new Ajv({ strict: true });
ajvFormats.default(ajv);
for (const schema of contractSchemas) ajv.addSchema(schema);
const matchesContract = (name: string, value: unknown) => ajv.getSchema(name)!(value);

type Headers = { authorization: string };

async function signedInUser(): Promise<{ id: string; headers: Headers }> {
  const [user] = await db.insert(users).values({
    email: `conn-${randomUUID()}@area.test`, passwordHash: "x", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "test",
  }).returning({ id: users.id });
  createdUsers.push(user!.id);
  const { token } = await createSession(db, user!.id);
  return { id: user!.id, headers: { authorization: `Bearer ${token}` } };
}

const connect = (userId: string, service: string, accessToken = `secret-${randomUUID()}`) =>
  db.insert(serviceConnections).values({ userId, service, accessToken, refreshToken: `refresh-${randomUUID()}`, scopes: ["bot"] });

/** Un workflow déclenché par `trigger`, avec une réaction de `reaction`. */
const workflowUsing = (trigger: string, reaction: string): WorkflowInput => ({
  name: `${trigger} puis ${reaction}`,
  trigger: trigger === "test" ? { service: "test", type: "manual", config: {} } : { service: trigger, type: "tick", config: {} },
  steps: [reaction === "test"
    ? { key: "node_1", service: "test", type: "echo", config: { text: "x" } }
    : { key: "node_1", service: reaction, type: "act", config: {} }],
});

async function createWorkflow(headers: Headers, input: WorkflowInput, enable: boolean): Promise<string> {
  const { id } = (await app.inject({ method: "POST", url: "/workflows", headers, payload: input })).json();
  if (enable) expect((await app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers })).statusCode).toBe(200);
  return id;
}

const list = (headers: Headers) => app.inject({ method: "GET", url: "/connections", headers });
const disconnect = (headers: Headers, service: string) =>
  app.inject({ method: "DELETE", url: `/connections/${service}`, headers });
const enabledOf = async (workflowId: string) =>
  (await db.select({ enabled: workflows.enabled }).from(workflows).where(eq(workflows.id, workflowId)))[0]!.enabled;
const connectionsOf = (userId: string) =>
  db.select({ service: serviceConnections.service }).from(serviceConnections).where(eq(serviceConnections.userId, userId));

describe("GET /connections", () => {
  it("liste seulement ses connexions, triées par service, conformes au contrat et sans aucun jeton", async () => {
    const user = await signedInUser();
    const other = await signedInUser();
    await connect(user.id, "beta", "jeton-beta");
    await connect(user.id, "alpha", "jeton-alpha");
    await connect(other.id, "alpha");

    const response = await list(user.headers);
    expect(response.statusCode).toBe(200);
    const connections = response.json();
    expect(connections.map((c: { service: string }) => c.service)).toEqual(["alpha", "beta"]);
    for (const connection of connections) {
      expect(matchesContract("Connection", connection)).toBe(true);
      expect(Object.keys(connection).sort()).toEqual(["created_at", "scopes", "service", "status"]);
    }
    expect(connections[0]).toMatchObject({ status: "active", scopes: ["bot"] });
    expect(response.body).not.toMatch(/jeton-|refresh-/);
  });

  it("liste aussi une connexion révoquée, pour proposer de la refaire", async () => {
    const user = await signedInUser();
    await db.insert(serviceConnections).values({ userId: user.id, service: "alpha", accessToken: "x", scopes: [], status: "revoked" });
    expect((await list(user.headers)).json()).toMatchObject([{ service: "alpha", status: "revoked" }]);
  });

  it("renvoie une liste vide sans connexion, et 401 sans session", async () => {
    const user = await signedInUser();
    expect((await list(user.headers)).json()).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/connections" })).statusCode).toBe(401);
  });
});

describe("DELETE /connections/{service}", () => {
  it("supprime la connexion et désactive les workflows activés qui utilisent ce service, et seulement eux", async () => {
    const user = await signedInUser();
    const other = await signedInUser();
    await connect(user.id, "alpha");
    await connect(user.id, "beta");
    await connect(other.id, "alpha");

    const byTrigger = await createWorkflow(user.headers, workflowUsing("alpha", "test"), true);
    const byReaction = await createWorkflow(user.headers, workflowUsing("test", "alpha"), true);
    const otherService = await createWorkflow(user.headers, workflowUsing("beta", "beta"), true);
    const notAlpha = await createWorkflow(user.headers, workflowUsing("test", "test"), true);
    const othersWorkflow = await createWorkflow(other.headers, workflowUsing("alpha", "alpha"), true);
    const [pending] = await db.insert(jobs).values({ workflowId: byTrigger, payload: {} }).returning();

    const response = await disconnect(user.headers, "alpha");
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");

    expect(await connectionsOf(user.id)).toEqual([{ service: "beta" }]);
    expect(await enabledOf(byTrigger)).toBe(false);
    expect(await enabledOf(byReaction)).toBe(false);
    expect(await enabledOf(otherService)).toBe(true);
    expect(await enabledOf(notAlpha)).toBe(true);

    // Désactivé comme par POST /disable : curseur supprimé, jobs en attente annulés.
    const states = await db.select().from(triggerStates).innerJoin(workflowNodes, eq(workflowNodes.id, triggerStates.nodeId))
      .where(eq(workflowNodes.workflowId, byTrigger));
    expect(states).toHaveLength(0);
    expect((await db.select().from(jobs).where(eq(jobs.id, pending!.id)))[0]).toMatchObject({ status: "failed", error: "workflow_disabled" });

    // L'autre utilisateur garde sa connexion et son workflow.
    expect(await connectionsOf(other.id)).toEqual([{ service: "alpha" }]);
    expect(await enabledOf(othersWorkflow)).toBe(true);

    // Sans connexion, le workflow ne peut plus être réactivé.
    const again = await app.inject({ method: "POST", url: `/workflows/${byTrigger}/enable`, headers: user.headers });
    expect(again.json().error).toBe("service_not_connected");
  });

  it("répond 404 pour un service pas connecté, et ne touche pas à la connexion d'un autre", async () => {
    const user = await signedInUser();
    const other = await signedInUser();
    await connect(other.id, "alpha");

    const response = await disconnect(user.headers, "alpha");
    expect(response.statusCode).toBe(404);
    expect(response.json().error).toBe("not_found");
    expect(await connectionsOf(other.id)).toEqual([{ service: "alpha" }]);
    expect((await disconnect(user.headers, "inconnu")).statusCode).toBe(404);
  });

  it("refuse un nom de service hors du format du contrat (400)", async () => {
    const user = await signedInUser();
    expect((await disconnect(user.headers, "Alpha!")).statusCode).toBe(400);
  });

  it("attend une activation en cours, puis désactive le workflow qu'elle vient d'activer", async () => {
    const user = await signedInUser();
    await connect(user.id, "alpha");
    const input = workflowUsing("alpha", "test");
    const id = await createWorkflow(user.headers, input, false);

    // Les étapes de POST /enable, dans une transaction qu'on garde ouverte pendant la déconnexion.
    let settled = false;
    let deletion: Promise<unknown> | undefined;
    await db.transaction(async (tx) => {
      expect(await missingConnections(tx, user.id, input, services)).toEqual([]);
      deletion = disconnect(user.headers, "alpha").then((response) => { settled = true; return response; });
      await sleep(300);
      expect(settled).toBe(false); // la déconnexion attend la fin de l'activation
      await activateWorkflow(tx, id);
    });

    expect(((await deletion) as { statusCode: number }).statusCode).toBe(204);
    expect(await enabledOf(id)).toBe(false);
  });
});
