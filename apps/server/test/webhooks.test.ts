// Déclencheur GitHub de bout en bout, sans réseau : activation (webhook créé chez un faux GitHub), réception signée
// par POST /webhooks/github/{nodeId}, dédup, exécution par le moteur, désactivation et déconnexion.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import {
  jobs, runSteps, runs, serviceConnections, triggerEvents, triggerStates, users, webhookSubscriptions, workflowNodes, workflows,
} from "../src/db/schema.js";
import { createSession } from "../src/auth/sessions.js";
import { createJobHandler } from "../src/engine/run.js";
import { createGithubService } from "../src/services/github.js";
import { createTokenCipher } from "../src/shared/token-cipher.js";
import { processNextJob } from "../src/worker/jobs.js";
import type { WorkflowInput } from "../src/workflows/types.js";
import { buildTestApp } from "./helpers/app.js";
import { createTestService } from "./helpers/test-service.js";

const PUBLIC_API = "https://area.example/api";
const cipher = createTokenCipher({ id: "test", key: randomBytes(32) });

/** Faux GitHub : les webhooks créés (avec leur secret) et supprimés ; `status` choisit la réponse à la création. */
type Hook = { id: number; repo: string; url: string; secret: string; events: string[] };
let hooks: Hook[] = [];
let deleted: string[] = [];
let createStatus = 201;
let deleteStatus = 204;
let tokensSeen: string[] = [];
const fakeGithub: typeof fetch = async (url, init) => {
  const path = String(url).replace("https://api.github.com", "");
  tokensSeen.push(String((init?.headers as Record<string, string>).authorization));
  const created = path.match(/^\/repos\/([^/]+\/[^/]+)\/hooks$/);
  if (created && init?.method === "POST") {
    if (createStatus !== 201) return new Response("{}", { status: createStatus });
    const body = JSON.parse(String(init.body));
    const hook = { id: 1000 + hooks.length, repo: created[1]!, url: body.config.url, secret: body.config.secret, events: body.events };
    hooks.push(hook);
    return Response.json({ id: hook.id }, { status: 201 });
  }
  if (init?.method === "DELETE") {
    deleted.push(path);
    return new Response(deleteStatus === 204 ? null : "{}", { status: deleteStatus });
  }
  return new Response("{}", { status: 404 });
};

const testService = createTestService();
let app: FastifyInstance;
let noPublicUrl: FastifyInstance;
const createdUsers: string[] = [];

beforeAll(async () => {
  const services = [createGithubService({ fetch: fakeGithub }), testService.service];
  app = await buildTestApp({ services, tokenCipher: cipher, publicApiUrl: PUBLIC_API });
  noPublicUrl = await buildTestApp({ services, tokenCipher: cipher, publicApiUrl: null });
});
beforeEach(() => {
  hooks = [];
  deleted = [];
  tokensSeen = [];
  createStatus = 201;
  deleteStatus = 204;
});
afterAll(async () => {
  for (const id of createdUsers) await db.delete(users).where(eq(users.id, id));
  await app.close();
  await noPublicUrl.close();
  await pool.end();
});

async function signedInUser({ github = true } = {}) {
  const [user] = await db.insert(users).values({
    email: `hook-${randomUUID()}@area.test`, passwordHash: "x", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "test",
  }).returning({ id: users.id });
  createdUsers.push(user!.id);
  if (github) {
    await db.insert(serviceConnections).values({
      userId: user!.id, service: "github", accessToken: cipher.encrypt("jeton-github-utilisateur"), scopes: ["repo", "admin:repo_hook"],
    });
  }
  const { token } = await createSession(db, user!.id);
  return { id: user!.id, headers: { authorization: `Bearer ${token}` } };
}

const bugWorkflow: WorkflowInput = {
  name: "Bug signalé",
  trigger: { service: "github", type: "new_issue", config: { repo: "area-team/area" } },
  steps: [],
  condition: {
    key: "check", ref: "trigger.labels", operator: "contains", value: "bug",
    then: [
      { key: "node_1", service: "test", type: "echo", config: { text: "Bug : {{ trigger.title }} ({{ trigger.url }})" } },
      { key: "node_2", service: "test", type: "echo", config: { text: "Par {{ trigger.author }}" } },
    ],
    else: [{ key: "node_3", service: "test", type: "echo", config: { text: "Issue : {{ trigger.title }}" } }],
  },
};

async function createAndEnable(user: { headers: Record<string, string> }, input = bugWorkflow, server = app) {
  const created = await server.inject({ method: "POST", url: "/workflows", headers: user.headers, payload: input });
  expect(created.statusCode).toBe(201);
  const id: string = created.json().id;
  const response = await server.inject({ method: "POST", url: `/workflows/${id}/enable`, headers: user.headers });
  const [trigger] = await db.select({ id: workflowNodes.id }).from(workflowNodes)
    .where(and(eq(workflowNodes.workflowId, id), eq(workflowNodes.kind, "trigger")));
  return { id, response, nodeId: trigger!.id };
}

const issueEvent = (id: number, labels: string[]) => JSON.stringify({
  action: "opened",
  issue: { id, number: 12, title: "Le login plante", html_url: "https://github.com/area-team/area/issues/12", body: "Détail",
    user: { login: "marin" }, labels: labels.map((name) => ({ name })) },
  repository: { full_name: "area-team/area" },
});
const sign = (raw: string, secret: string) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;

function deliver(nodeId: string, raw: string, { secret, event = "issues", signature }: { secret: string; event?: string; signature?: string }) {
  return app.inject({
    method: "POST", url: `/webhooks/github/${nodeId}`, payload: raw,
    headers: { "content-type": "application/json", "x-github-event": event, "x-hub-signature-256": signature ?? sign(raw, secret) },
  });
}
const jobsOf = (workflowId: string) => db.select().from(jobs).where(eq(jobs.workflowId, workflowId));

describe("activation d'un déclencheur GitHub", () => {
  it("crée le webhook sur le dépôt avec le jeton de l'utilisateur, garde son secret chiffré, sans curseur", async () => {
    const user = await signedInUser();
    const { id, response, nodeId } = await createAndEnable(user);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id, enabled: true });

    expect(hooks).toEqual([expect.objectContaining({ repo: "area-team/area", url: `${PUBLIC_API}/webhooks/github/${nodeId}`, events: ["issues"] })]);
    expect(tokensSeen).toEqual(["Bearer jeton-github-utilisateur"]);
    const [subscription] = await db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.nodeId, nodeId));
    expect(subscription).toMatchObject({ service: "github", externalId: String(hooks[0]!.id) });
    expect(subscription!.secret).not.toBe(hooks[0]!.secret);
    expect(cipher.decrypt(subscription!.secret)).toBe(hooks[0]!.secret);
    expect(await db.select().from(triggerStates).where(eq(triggerStates.nodeId, nodeId))).toEqual([]);

    // Déjà activé : renvoyé tel quel, sans second webhook.
    expect((await app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers: user.headers })).statusCode).toBe(200);
    expect(hooks).toHaveLength(1);
  });

  it("sans adresse publique configurée : 422 trigger_not_supported, sans appel à GitHub", async () => {
    const user = await signedInUser();
    const { response, id } = await createAndEnable(user, bugWorkflow, noPublicUrl);
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("trigger_not_supported");
    expect(hooks).toEqual([]);
    expect((await db.select().from(workflows).where(eq(workflows.id, id)))[0]!.enabled).toBe(false);
  });

  it("sans connexion GitHub : 422 service_not_connected, sans appel à GitHub", async () => {
    const { response } = await createAndEnable(await signedInUser({ github: false }));
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("service_not_connected");
    expect(tokensSeen).toEqual([]);
  });

  it("GitHub refuse (dépôt introuvable ou pas administrateur) : 502 webhook_failed, le workflow reste désactivé", async () => {
    createStatus = 404;
    const { response, id, nodeId } = await createAndEnable(await signedInUser());
    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ error: "webhook_failed", details: [{ path: "trigger.config" }] });
    expect((await db.select().from(workflows).where(eq(workflows.id, id)))[0]!.enabled).toBe(false);
    expect(await db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.nodeId, nodeId))).toEqual([]);
  });
});

describe("réception POST /webhooks/github/{nodeId}", () => {
  it("une issue signée crée un job ; renvoyée une seconde fois, elle est ignorée (204, dédup)", async () => {
    const { id, nodeId } = await createAndEnable(await signedInUser());
    const raw = issueEvent(9001, ["bug"]);
    const first = await deliver(nodeId, raw, { secret: hooks[0]!.secret });
    expect(first.statusCode).toBe(204);
    expect(first.body).toBe("");
    expect((await deliver(nodeId, raw, { secret: hooks[0]!.secret })).statusCode).toBe(204);

    const created = await jobsOf(id);
    expect(created).toHaveLength(1);
    expect(created[0]!.payload).toMatchObject({ number: 12, title: "Le login plante", labels: "bug", author: "marin" });
    expect(await db.select().from(triggerEvents).where(eq(triggerEvents.nodeId, nodeId))).toHaveLength(1);
  });

  it("refuse une signature invalide (401) ou d'un autre nœud, sans rien écrire", async () => {
    const user = await signedInUser();
    const first = await createAndEnable(user);
    const second = await createAndEnable(user, { ...bugWorkflow, name: "Autre", trigger: { ...bugWorkflow.trigger, config: { repo: "area-team/qa" } } });
    const raw = issueEvent(9002, ["bug"]);

    for (const signature of [sign(raw, "pas-le-secret"), sign(raw, hooks[1]!.secret), sign(`${raw} `, hooks[0]!.secret)]) {
      const response = await deliver(first.nodeId, raw, { secret: "", signature });
      expect(response.statusCode).toBe(401);
      expect(response.json().error).toBe("invalid_signature");
    }
    expect(await jobsOf(first.id)).toEqual([]);
    expect(await jobsOf(second.id)).toEqual([]);
  });

  it("le ping de création et les autres actions sont acceptés (204) sans créer de job", async () => {
    const { id, nodeId } = await createAndEnable(await signedInUser());
    const ping = JSON.stringify({ zen: "Keep it simple.", hook_id: 1 });
    expect((await deliver(nodeId, ping, { secret: hooks[0]!.secret, event: "ping" })).statusCode).toBe(204);
    const closed = issueEvent(9003, []).replace('"opened"', '"closed"');
    expect((await deliver(nodeId, closed, { secret: hooks[0]!.secret })).statusCode).toBe(204);
    expect(await jobsOf(id)).toEqual([]);
  });

  it("un corps signé qui n'est pas un objet JSON (tableau, texte, nombre) est refusé (400), sans job", async () => {
    const { id, nodeId } = await createAndEnable(await signedInUser());
    for (const raw of ["[]", '"texte"', "42", "null"]) {
      expect((await deliver(nodeId, raw, { secret: hooks[0]!.secret })).statusCode, raw).toBe(400);
    }
    expect(await jobsOf(id)).toEqual([]);
  });

  it("un secret qui ne se déchiffre plus (clé retirée) donne 404, pas une erreur interne", async () => {
    const { id, nodeId } = await createAndEnable(await signedInUser());
    const otherKey = createTokenCipher({ id: "test", key: randomBytes(32) }); // même id, autre clé : illisible
    await db.update(webhookSubscriptions).set({ secret: otherKey.encrypt(hooks[0]!.secret) }).where(eq(webhookSubscriptions.nodeId, nodeId));
    const response = await deliver(nodeId, issueEvent(9010, ["bug"]), { secret: hooks[0]!.secret });
    expect(response.statusCode).toBe(404);
    expect(await jobsOf(id)).toEqual([]);
  });

  it("nœud inconnu ou workflow désactivé : 404 ; corps qui n'est pas du JSON : 415 ; JSON invalide bien signé : 400", async () => {
    const user = await signedInUser();
    const { id, nodeId } = await createAndEnable(user);
    const raw = issueEvent(9004, ["bug"]);
    expect((await deliver(randomUUID(), raw, { secret: hooks[0]!.secret })).statusCode).toBe(404);

    const notJson = await app.inject({ method: "POST", url: `/webhooks/github/${nodeId}`, payload: "a=b",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-github-event": "issues", "x-hub-signature-256": sign("a=b", hooks[0]!.secret) } });
    expect(notJson.statusCode).toBe(415);
    expect((await deliver(nodeId, "{pas du json", { secret: hooks[0]!.secret })).statusCode).toBe(400);
    // Texte brut, même bien signé : refusé (415) ; aucun corps : 400, jamais une erreur interne.
    const asText = await app.inject({ method: "POST", url: `/webhooks/github/${nodeId}`, payload: raw,
      headers: { "content-type": "text/plain", "x-github-event": "issues", "x-hub-signature-256": sign(raw, hooks[0]!.secret) } });
    expect(asText.statusCode).toBe(415);
    const empty = await app.inject({ method: "POST", url: `/webhooks/github/${nodeId}`,
      headers: { "x-github-event": "issues", "x-hub-signature-256": `sha256=${"0".repeat(64)}` } });
    expect(empty.statusCode).toBe(400);

    await app.inject({ method: "POST", url: `/workflows/${id}/disable`, headers: user.headers });
    expect((await deliver(nodeId, raw, { secret: hooks[0]!.secret })).statusCode).toBe(404);
    expect(await jobsOf(id)).toEqual([]);
  });

  it("accepte un envoi signé de 2 Mo (gros push) et refuse au-delà de 5 Mo (413)", async () => {
    const { id, nodeId } = await createAndEnable(await signedInUser());
    const big = issueEvent(9006, ["bug"]).replace('"Détail"', JSON.stringify("x".repeat(2 * 1024 * 1024)));
    expect((await deliver(nodeId, big, { secret: hooks[0]!.secret })).statusCode).toBe(204);
    expect(await jobsOf(id)).toHaveLength(1);
    const huge = issueEvent(9007, ["bug"]).replace('"Détail"', JSON.stringify("x".repeat(5 * 1024 * 1024)));
    expect((await deliver(nodeId, huge, { secret: hooks[0]!.secret })).statusCode).toBe(413);
  });

  it("refuse sans en-tête de signature ou avec un nœud qui n'est pas un uuid (400), sans rien écrire", async () => {
    const { id, nodeId } = await createAndEnable(await signedInUser());
    const raw = issueEvent(9008, ["bug"]);
    const unsigned = await app.inject({ method: "POST", url: `/webhooks/github/${nodeId}`, payload: raw,
      headers: { "content-type": "application/json", "x-github-event": "issues" } });
    expect(unsigned.statusCode).toBe(400);
    expect((await deliver("pas-un-uuid", raw, { secret: hooks[0]!.secret })).statusCode).toBe(400);
    expect(await jobsOf(id)).toEqual([]);
  });

  it("de bout en bout : l'issue « bug » suit la branche then, exécutée par le moteur", async () => {
    const { id, nodeId } = await createAndEnable(await signedInUser());
    await deliver(nodeId, issueEvent(9005, ["bug", "urgent"]), { secret: hooks[0]!.secret });
    // La file est commune : elle est vidée, les jobs des tests précédents compris.
    const handler = createJobHandler({ registry: [testService.service, createGithubService({ fetch: fakeGithub })] });
    while (await processNextJob(handler)) { /* job suivant */ }

    const [run] = await db.select().from(runs).where(eq(runs.workflowId, id));
    expect(run!.status).toBe("success");
    const steps = await db.select().from(runSteps).where(eq(runSteps.runId, run!.id)).orderBy(runSteps.position);
    expect(steps.map((step) => [step.nodeKey, step.output])).toEqual([
      ["check", { branch: "then", value: "bug, urgent" }],
      ["node_1", { text: "Bug : Le login plante (https://github.com/area-team/area/issues/12)" }],
      ["node_2", { text: "Par marin" }],
    ]);
  });
});

describe("désactivation et déconnexion", () => {
  it("déconnecter un AUTRE service supprime le webhook GitHub avec le jeton GitHub, jamais celui du service déconnecté", async () => {
    const user = await signedInUser();
    // Workflow GitHub → service OAuth2 « autre » : déconnecter « autre » le désactive.
    await db.insert(serviceConnections).values({ userId: user.id, service: "autre", accessToken: cipher.encrypt("jeton-autre"), scopes: [] });
    const { id } = await createAndEnable(user, {
      name: "Issue → autre", trigger: bugWorkflow.trigger,
      steps: [{ key: "node_1", service: "test", type: "echo", config: { text: "{{ trigger.title }}" } }],
    });
    // Le nœud « autre » est ajouté en base : le catalogue de ce test ne l'expose pas à la validation.
    await db.insert(workflowNodes).values({ workflowId: id, key: "node_9", position: 9, kind: "reaction", service: "autre", type: "x", config: {} });
    tokensSeen = [];
    const response = await app.inject({ method: "DELETE", url: "/connections/autre", headers: user.headers });
    expect(response.statusCode).toBe(204);
    expect(deleted).toEqual([`/repos/area-team/area/hooks/${hooks[0]!.id}`]);
    expect(tokensSeen).toEqual(["Bearer jeton-github-utilisateur"]);
  });


  it("désactiver supprime le webhook chez GitHub et l'abonnement en base", async () => {
    const user = await signedInUser();
    const { id, nodeId } = await createAndEnable(user);
    const response = await app.inject({ method: "POST", url: `/workflows/${id}/disable`, headers: user.headers });
    expect(response.statusCode).toBe(200);
    expect(deleted).toEqual([`/repos/area-team/area/hooks/${hooks[0]!.id}`]);
    expect(await db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.nodeId, nodeId))).toEqual([]);

    // Réactivé : un nouveau webhook, avec un nouveau secret.
    expect((await app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers: user.headers })).statusCode).toBe(200);
    expect(hooks).toHaveLength(2);
    expect(hooks[1]!.secret).not.toBe(hooks[0]!.secret);
  });

  it("GitHub ne répond pas à la suppression : le workflow est quand même désactivé (200)", async () => {
    const user = await signedInUser();
    const { id, nodeId } = await createAndEnable(user);
    deleteStatus = 500;
    const response = await app.inject({ method: "POST", url: `/workflows/${id}/disable`, headers: user.headers });
    expect(response.statusCode).toBe(200);
    expect(response.json().enabled).toBe(false);
    expect(deleted).toHaveLength(1);
    expect(await db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.nodeId, nodeId))).toEqual([]);
  });

  it("déconnecter GitHub désactive le workflow et supprime son webhook, avec le jeton lu avant la suppression", async () => {
    const user = await signedInUser();
    const { id } = await createAndEnable(user);
    tokensSeen = [];
    const response = await app.inject({ method: "DELETE", url: "/connections/github", headers: user.headers });
    expect(response.statusCode).toBe(204);
    expect(deleted).toEqual([`/repos/area-team/area/hooks/${hooks[0]!.id}`]);
    expect(tokensSeen).toEqual(["Bearer jeton-github-utilisateur"]);
    expect((await db.select().from(workflows).where(eq(workflows.id, id)))[0]!.enabled).toBe(false);
  });
});
