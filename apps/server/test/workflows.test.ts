// CRUD des workflows de bout en bout : HTTP -> routes -> vrai Postgres, avec le service de test comme catalogue.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../src/db/client.js";
import { jobs, serviceConnections, triggerStates, users, workflowNodes, workflows } from "../src/db/schema.js";
import { contractSchemas } from "../src/api/contract.js";
import { createSession } from "../src/auth/sessions.js";
import type { Service } from "../src/services/types.js";
import type { WorkflowInput } from "../src/workflows/types.js";
import { buildTestApp } from "./helpers/app.js";
import { createTestService } from "./helpers/test-service.js";

let app: FastifyInstance;

// Deux services minimaux pour l'activation : l'un en OAuth2 (à connecter), l'autre avec un déclencheur webhook.
const noParams = z.strictObject({});
const label = { fr: "x", en: "x" };
const oauthService: Service = {
  id: "oauth", name: { fr: "OAuth", en: "OAuth" }, auth: "oauth2",
  actions: [{
    mode: "polling", type: "tick", name: label, description: label, params: noParams, outputs: [],
    poll: async () => ({ cursor: null, occurrences: [] }),
  }],
  reactions: [{ type: "act", name: label, description: label, params: noParams, outputs: [], execute: async () => ({}) }],
};
const webhookService: Service = {
  id: "hook", name: { fr: "Hook", en: "Hook" }, auth: "api_key",
  actions: [{
    mode: "webhook", type: "push", name: label, description: label, params: noParams, outputs: [],
    subscribe: async () => ({ externalId: "x", secret: "x" }), unsubscribe: async () => {},
    verifySignature: () => true, parseEvent: () => null,
  }],
  reactions: [],
};
const createdUsers: string[] = [];

beforeAll(async () => {
  app = await buildTestApp({ services: [createTestService().service, oauthService, webhookService] });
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

/** Un utilisateur connecté (session mobile) : de quoi appeler les routes protégées. */
async function signedInUser(): Promise<{ id: string; headers: { authorization: string } }> {
  const [user] = await db.insert(users).values({
    email: `wf-${randomUUID()}@area.test`, passwordHash: "x", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "test",
  }).returning({ id: users.id });
  createdUsers.push(user!.id);
  const { token } = await createSession(db, user!.id);
  return { id: user!.id, headers: { authorization: `Bearer ${token}` } };
}

const echo = (key: string, text: string) => ({ key, service: "test", type: "echo", config: { text } });

const sample: WorkflowInput = {
  name: "Alerte",
  trigger: { service: "test", type: "manual", config: {} },
  steps: [echo("node_1", "{{ trigger.text }}"), echo("node_2", "{{ node_1.text }}")],
  condition: {
    key: "check", ref: "trigger.number", operator: "greater_than", value: "10",
    then: [echo("node_3", "grand")], else: [echo("node_4", "petit")],
  },
};

type Headers = { authorization: string };
const create = (headers: Headers, payload: WorkflowInput = sample) =>
  app.inject({ method: "POST", url: "/workflows", headers, payload });
const read = (headers: Headers, id: string) => app.inject({ method: "GET", url: `/workflows/${id}`, headers });
const replace = (headers: Headers, id: string, payload: WorkflowInput) =>
  app.inject({ method: "PUT", url: `/workflows/${id}`, headers, payload });
const remove = (headers: Headers, id: string) => app.inject({ method: "DELETE", url: `/workflows/${id}`, headers });

async function nodesOf(workflowId: string) {
  return db.select().from(workflowNodes).where(eq(workflowNodes.workflowId, workflowId));
}

describe("créer et lire", () => {
  it("crée un workflow désactivé, conforme au contrat, et le relit à l'identique", async () => {
    const { headers } = await signedInUser();
    const response = await create(headers);
    expect(response.statusCode).toBe(201);
    const created = response.json();
    expect(matchesContract("Workflow", created)).toBe(true);
    expect(created).toMatchObject({ ...sample, enabled: false });

    const reread = await read(headers, created.id);
    expect(reread.statusCode).toBe(200);
    expect(reread.json()).toEqual(created);
  });

  it("range les nœuds dans l'ordre d'exécution, branches après la condition", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    const nodes = (await nodesOf(id)).sort((a, b) => a.position - b.position);
    expect(nodes.map((node) => [node.position, node.key, node.kind, node.branch])).toEqual([
      [1, "trigger", "trigger", null],
      [2, "node_1", "reaction", null],
      [3, "node_2", "reaction", null],
      [4, "check", "condition", null],
      [5, "node_3", "reaction", "then"],
      [6, "node_4", "reaction", "else"],
    ]);
  });

  it("liste seulement ses propres workflows, du plus récent au plus ancien", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const first = (await create(owner.headers, { ...sample, name: "premier" })).json();
    const second = (await create(owner.headers, { ...sample, name: "second" })).json();
    await create(other.headers);

    const response = await app.inject({ method: "GET", url: "/workflows", headers: owner.headers });
    expect(response.statusCode).toBe(200);
    const list = response.json();
    expect(list.map((workflow: { id: string }) => workflow.id)).toEqual([second.id, first.id]);
    expect(matchesContract("WorkflowSummary", list[0])).toBe(true);
    expect(list[0].trigger).toEqual({ service: "test", type: "manual" });
  });
});

describe("validation", () => {
  it("refuse un workflow invalide (422 workflow_invalid) avec chaque erreur et son chemin, sans rien écrire", async () => {
    const user = await signedInUser();
    const response = await create(user.headers, {
      ...sample, steps: [echo("node_1", "{{ node_9.text }}"), { key: "node_2", service: "test", type: "nope", config: {} }],
    });
    expect(response.statusCode).toBe(422);
    const body = response.json();
    expect(matchesContract("Error", body)).toBe(true);
    expect(body.error).toBe("workflow_invalid");
    expect(body.details.map((detail: { path: string }) => detail.path)).toEqual(["steps[0].config.text", "steps[1].type"]);
    expect(await db.select().from(workflows).where(eq(workflows.userId, user.id))).toHaveLength(0);
  });

  it("refuse un corps hors contrat (400) et un identifiant qui n'est pas un uuid (400)", async () => {
    const { headers } = await signedInUser();
    expect((await create(headers, { ...sample, name: "" })).statusCode).toBe(400);
    expect((await read(headers, "pas-un-uuid")).statusCode).toBe(400);
  });
});

describe("modifier", () => {
  it("met à jour par key : une étape gardée garde son id, une étape retirée disparaît, l'ordre peut changer", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    const idsBefore = new Map((await nodesOf(id)).map((node) => [node.key, node.id]));

    // node_1 et node_2 échangent leur place (node_2 ne lit plus node_1), node_4 est retirée, node_5 arrive.
    const updated: WorkflowInput = {
      ...sample,
      name: "Alerte v2",
      steps: [echo("node_2", "{{ trigger.text }}"), echo("node_1", "{{ node_2.text }}")],
      condition: { ...sample.condition!, else: [echo("node_5", "nouveau")] },
    };
    const response = await replace(headers, id, updated);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject(updated);

    const nodesAfter = await nodesOf(id);
    expect(nodesAfter.map((node) => node.key).sort()).toEqual(["check", "node_1", "node_2", "node_3", "node_5", "trigger"]);
    for (const key of ["trigger", "node_1", "node_2", "check", "node_3"]) {
      expect(nodesAfter.find((node) => node.key === key)!.id).toBe(idsBefore.get(key));
    }
  });

  it("accepte qu'une étape devienne la condition et que l'ancienne condition passe dans une branche", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    // La nouvelle condition (node_4) est écrite avant sa branche : l'ancienne (check) doit être convertie d'abord.
    const updated: WorkflowInput = {
      ...sample,
      condition: { ...sample.condition!, key: "node_4", then: [echo("check", "ancienne condition")], else: [] },
    };
    const response = await replace(headers, id, updated);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject(updated);
  });

  it("refuse de changer le service ou le type du déclencheur (422 trigger_changed)", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    const response = await replace(headers, id, { ...sample, trigger: { service: "test", type: "autre", config: {} } });
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("trigger_changed");
  });

  it("valide comme à la création, sans rien modifier en cas d'erreur", async () => {
    const { headers } = await signedInUser();
    const created = (await create(headers)).json();
    const response = await replace(headers, created.id, { ...sample, name: "cassé", steps: [echo("node_1", "{{ nope.text }}")] });
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("workflow_invalid");
    expect((await read(headers, created.id)).json()).toEqual(created);
  });
});

describe("workflow activé, workflow d'un autre", () => {
  it("refuse de modifier ou supprimer un workflow activé (422 workflow_enabled)", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    await db.update(workflows).set({ enabled: true }).where(eq(workflows.id, id));

    for (const response of [await replace(headers, id, { ...sample, name: "x" }), await remove(headers, id)]) {
      expect(response.statusCode).toBe(422);
      expect(response.json().error).toBe("workflow_enabled");
    }
    expect((await read(headers, id)).json().name).toBe(sample.name);
  });

  it("le workflow d'un autre utilisateur est introuvable (404), en lecture, modification et suppression", async () => {
    const owner = await signedInUser();
    const intruder = await signedInUser();
    const { id } = (await create(owner.headers)).json();

    for (const response of [
      await read(intruder.headers, id),
      await replace(intruder.headers, id, { ...sample, name: "volé" }),
      await remove(intruder.headers, id),
    ]) {
      expect(response.statusCode).toBe(404);
      expect(response.json().error).toBe("not_found");
    }
    expect((await read(owner.headers, id)).json().name).toBe(sample.name);
  });

  it("exige une session (401)", async () => {
    const response = await app.inject({ method: "GET", url: "/workflows" });
    expect(response.statusCode).toBe(401);
  });
});

describe("supprimer", () => {
  it("supprime le workflow et ses nœuds", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    expect((await remove(headers, id)).statusCode).toBe(204);
    expect((await read(headers, id)).statusCode).toBe(404);
    expect(await nodesOf(id)).toHaveLength(0);
  });
});

describe("dernier échec du déclencheur (trigger_error)", () => {
  it("la liste montre l'échec d'un workflow activé, avec son code et sa date, au format du contrat", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    const list = async () => (await app.inject({ method: "GET", url: "/workflows", headers })).json()[0];
    expect((await list()).trigger_error).toBeNull(); // jamais activé

    await app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers });
    expect((await list()).trigger_error).toBeNull(); // activé, pas encore d'échec

    // Ce que fait le poller quand l'appel au service échoue.
    const [trigger] = await db.select({ id: workflowNodes.id }).from(workflowNodes)
      .where(and(eq(workflowNodes.workflowId, id), eq(workflowNodes.kind, "trigger")));
    await db.update(triggerStates).set({ lastError: "weather_not_configured", lastErrorAt: new Date("2026-12-14T10:00:00Z") })
      .where(eq(triggerStates.nodeId, trigger!.id));
    const summary = await list();
    expect(summary.trigger_error).toEqual({ code: "weather_not_configured", at: "2026-12-14T10:00:00.000Z" });
    expect(matchesContract("WorkflowSummary", summary)).toBe(true);

    // Réactiver un workflow déjà activé renvoie son échec ; le désactiver l'efface.
    expect((await app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers })).json().trigger_error)
      .toEqual({ code: "weather_not_configured", at: "2026-12-14T10:00:00.000Z" });
    const disabled = (await app.inject({ method: "POST", url: `/workflows/${id}/disable`, headers })).json();
    expect(disabled.trigger_error).toBeNull();
    expect((await list()).trigger_error).toBeNull();
  });

  it("le contrat refuse un échec sans code ou sans date", () => {
    const base = { id: randomUUID(), name: "x", enabled: true, created_at: "2026-12-14T10:00:00Z", trigger: { service: "test", type: "manual" } };
    expect(matchesContract("WorkflowSummary", { ...base, trigger_error: null })).toBe(true);
    expect(matchesContract("WorkflowSummary", { ...base, trigger_error: { code: "x" } })).toBe(false);
    expect(matchesContract("WorkflowSummary", base)).toBe(false); // le champ est toujours présent
  });
});

describe("activer et désactiver (#37)", () => {
  const enable = (headers: Headers, id: string) => app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers });
  const disable = (headers: Headers, id: string) => app.inject({ method: "POST", url: `/workflows/${id}/disable`, headers });
  const statesOf = async (workflowId: string) => (await db.select({ state: triggerStates }).from(triggerStates)
    .innerJoin(workflowNodes, eq(workflowNodes.id, triggerStates.nodeId))
    .where(eq(workflowNodes.workflowId, workflowId))).map((row) => row.state);
  const enabledOf = async (workflowId: string) =>
    (await db.select({ enabled: workflows.enabled }).from(workflows).where(eq(workflows.id, workflowId)))[0]!.enabled;
  const act = (key: string) => ({ key, service: "oauth", type: "act", config: {} });

  it("active : curseur vide sur le déclencheur (le premier poll sert de point de départ), une seule fois", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();

    const response = await enable(headers, id);
    expect(response.statusCode).toBe(200);
    expect(matchesContract("WorkflowSummary", response.json())).toBe(true);
    expect(response.json()).toMatchObject({ id, enabled: true, trigger: { service: "test", type: "manual" }, trigger_error: null });
    const [state, ...others] = await statesOf(id);
    expect(others).toHaveLength(0);
    expect(state!.cursor).toBeNull();

    // Un double clic ne renvoie pas d'erreur et ne recrée rien.
    expect((await enable(headers, id)).json().enabled).toBe(true);
    expect(await statesOf(id)).toHaveLength(1);
    expect((await app.inject({ method: "GET", url: "/workflows", headers })).json()[0].enabled).toBe(true);
    expect((await replace(headers, id, { ...sample, name: "x" })).json().error).toBe("workflow_enabled");
  });

  it("désactive : curseur supprimé, une réactivation repart d'un curseur vide", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    await enable(headers, id);
    await db.update(triggerStates).set({ cursor: 42 }).where(eq(triggerStates.nodeId, (await statesOf(id))[0]!.nodeId));

    const response = await disable(headers, id);
    expect(response.statusCode).toBe(200);
    expect(matchesContract("WorkflowSummary", response.json())).toBe(true);
    expect(response.json().enabled).toBe(false);
    expect(await statesOf(id)).toHaveLength(0);
    expect(await enabledOf(id)).toBe(false);
    expect((await disable(headers, id)).statusCode).toBe(200); // déjà désactivé : rien ne change

    await enable(headers, id);
    expect((await statesOf(id))[0]!.cursor).toBeNull();
  });

  it("désactive : les jobs pas encore pris ne s'exécuteront pas, celui en cours n'est pas touché", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    await enable(headers, id);
    const [pending] = await db.insert(jobs).values({ workflowId: id, payload: {} }).returning();
    const [running] = await db.insert(jobs).values({ workflowId: id, payload: {}, status: "running", lockedAt: new Date() }).returning();

    await disable(headers, id);
    const after = new Map((await db.select().from(jobs).where(eq(jobs.workflowId, id))).map((job) => [job.id, job]));
    expect(after.get(pending!.id)).toMatchObject({ status: "failed", error: "workflow_disabled" });
    expect(after.get(running!.id)).toMatchObject({ status: "running", error: null });
  });

  it("refuse tant qu'un service OAuth2 utilisé n'a pas de connexion active (422 service_not_connected), sans rien écrire", async () => {
    const user = await signedInUser();
    const payload: WorkflowInput = {
      name: "OAuth", trigger: { service: "oauth", type: "tick", config: {} },
      steps: [echo("node_1", "x"), act("node_2")],
      condition: { key: "check", ref: "node_1.text", operator: "exists", then: [act("node_3")], else: [] },
    };
    const { id } = (await create(user.headers, payload)).json();

    const response = await enable(user.headers, id);
    expect(response.statusCode).toBe(422);
    // Un seul détail par service, sur le premier nœud qui l'utilise ; le service de test (clé globale) n'en a pas.
    expect(response.json()).toMatchObject({ error: "service_not_connected", details: [{ path: "trigger.service" }] });
    expect(response.json().details).toHaveLength(1);
    expect(await statesOf(id)).toHaveLength(0);
    expect(await enabledOf(id)).toBe(false);

    // Une connexion révoquée ne compte pas ; la connexion d'un autre utilisateur non plus.
    const other = await signedInUser();
    await db.insert(serviceConnections).values([
      { userId: user.id, service: "oauth", accessToken: "x", scopes: [], status: "revoked" },
      { userId: other.id, service: "oauth", accessToken: "x", scopes: [] },
    ]);
    expect((await enable(user.headers, id)).json().error).toBe("service_not_connected");

    await db.update(serviceConnections).set({ status: "active" }).where(eq(serviceConnections.userId, user.id));
    expect((await enable(user.headers, id)).statusCode).toBe(200);
  });

  it("refuse un déclencheur webhook sans adresse publique configurée (422 trigger_not_supported), sans rien écrire", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers, { ...sample, trigger: { service: "hook", type: "push", config: {} },
      steps: [echo("node_1", "x")], condition: undefined })).json();
    const response = await enable(headers, id);
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("trigger_not_supported");
    expect(await statesOf(id)).toHaveLength(0);
    expect(await enabledOf(id)).toBe(false);
  });

  it("revalide : un workflow qui ne correspond plus au catalogue est refusé (422 workflow_invalid)", async () => {
    const { headers } = await signedInUser();
    const { id } = (await create(headers)).json();
    // Comme si le paramètre `text` d'echo avait été renommé après l'enregistrement.
    await db.update(workflowNodes).set({ config: { message: "x" } })
      .where(and(eq(workflowNodes.workflowId, id), eq(workflowNodes.type, "echo")));
    const response = await enable(headers, id);
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("workflow_invalid");
    expect(await enabledOf(id)).toBe(false);
  });

  it("le workflow d'un autre utilisateur est introuvable (404) et reste dans son état", async () => {
    const owner = await signedInUser();
    const intruder = await signedInUser();
    const { id } = (await create(owner.headers)).json();
    expect((await enable(intruder.headers, id)).statusCode).toBe(404);
    expect(await enabledOf(id)).toBe(false);

    await enable(owner.headers, id);
    expect((await disable(intruder.headers, id)).statusCode).toBe(404);
    expect(await enabledOf(id)).toBe(true);
  });
});
