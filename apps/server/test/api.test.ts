import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { buildApp } from "../src/api/app.js";
import { contractSchemas, operationSchema } from "../src/api/contract.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
  // Route de test branchée sur une vraie opération du contrat, pour éprouver la validation durcie.
  app.post("/test/login", { schema: operationSchema("login") }, async () => ({ ok: true }));
  await app.ready();
});

afterAll(() => app.close());

function contractValidator(schemaName: string) {
  const ajv = new Ajv({ strict: true });
  ajvFormats.default(ajv);
  for (const schema of contractSchemas) ajv.addSchema(schema);
  const validate = ajv.getSchema(schemaName);
  if (!validate) throw new Error(`Schéma absent du contrat : ${schemaName}`);
  return validate;
}

describe("routes", () => {
  it("GET /health répond ok", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("GET /about.json respecte le schéma Catalog du contrat", async () => {
    const response = await app.inject({ method: "GET", url: "/about.json" });
    expect(response.statusCode).toBe(200);
    expect(contractValidator("Catalog")(response.json())).toBe(true);
  });

  it("une route inconnue répond 404 au format Error du contrat", async () => {
    const response = await app.inject({ method: "GET", url: "/nope" });
    expect(response.statusCode).toBe(404);
    expect(contractValidator("Error")(response.json())).toBe(true);
  });
});

describe("validation durcie", () => {
  const valid = { email: "a@b.fr", password: "123456789012" };

  it("accepte un corps conforme", async () => {
    const response = await app.inject({ method: "POST", url: "/test/login", payload: valid });
    expect(response.statusCode).toBe(200);
  });

  it.each([
    ["un champ en trop", { ...valid, is_admin: true }],
    ["un mauvais type (pas de conversion)", { ...valid, password: 123456789012 }],
    ["un champ manquant", { email: valid.email }],
  ])("refuse %s avec 400 invalid_request", async (_label, payload) => {
    const response = await app.inject({ method: "POST", url: "/test/login", payload });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe("invalid_request");
  });
});
