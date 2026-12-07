import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { buildTestApp } from "./helpers/app.js";
import { contractSchemas, contractVersion, operationSchema } from "../src/api/contract.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp();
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
  it("GET /health répond ok avec la version du contrat", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", version: contractVersion });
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

describe("contrat de l'authentification", () => {
  const validate = (name: string, value: unknown) => contractValidator(name)(value);

  it("l'inscription exige accepted_terms à true", () => {
    const base = { email: "a@b.fr", password: "123456789012" };
    expect(validate("RegisterInput", { ...base, accepted_terms: true })).toBe(true);
    expect(validate("RegisterInput", { ...base, accepted_terms: false })).toBe(false);
    expect(validate("RegisterInput", base)).toBe(false);
  });

  it("le login n'accepte pas accepted_terms (pas de case à chaque connexion)", () => {
    expect(validate("Credentials", { email: "a@b.fr", password: "123456789012", accepted_terms: true })).toBe(false);
  });

  it("l'échange mobile exige un code_verifier PKCE valide", () => {
    expect(validate("OidcExchangeInput", { code: "c", code_verifier: "a".repeat(43) })).toBe(true);
    expect(validate("OidcExchangeInput", { code: "c", code_verifier: "trop-court" })).toBe(false);
  });
});
