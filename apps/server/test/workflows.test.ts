// CRUD des workflows de bout en bout : HTTP -> routes -> vrai Postgres, avec le service de test comme catalogue.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { users, workflowNodes, workflows } from "../src/db/schema.js";
import { contractSchemas } from "../src/api/contract.js";
import { createSession } from "../src/auth/sessions.js";
import type { WorkflowInput } from "../src/workflows/types.js";
import { buildTestApp } from "./helpers/app.js";
import { createTestService } from "./helpers/test-service.js";

let app: FastifyInstance;
const createdUsers: string[] = [];

beforeAll(async () => {
  app = await buildTestApp({ services: [createTestService().service] });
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
