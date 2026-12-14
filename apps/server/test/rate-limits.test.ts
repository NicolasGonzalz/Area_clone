// Limites de débit de /auth/login, /auth/token et /auth/register, avec les vraies valeurs de production.
// Chaque test a sa propre adresse IP : les compteurs sont par adresse, les tests ne se gênent pas.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { pool } from "../src/db/client.js";
import { openapiDocument } from "../src/api/contract.js";
import { AUTH_RATE_LIMITS } from "../src/api/rate-limits.js";
import { buildTestApp } from "./helpers/app.js";

let app: FastifyInstance;
let nextIp = 1;
/** Une adresse IP neuve, dans le réseau privé où se trouve aussi le proxy du web. */
const freshIp = () => `10.20.0.${nextIp++}`;

beforeAll(async () => {
  app = await buildTestApp({ authRateLimits: AUTH_RATE_LIMITS });
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

const credentials = { email: "personne@area.test", password: "mauvais-mot-de-passe" };
const post = (url: string, remoteAddress: string, headers: Record<string, string> = {}, payload: object = credentials) =>
  app.inject({ method: "POST", url, remoteAddress, headers, payload });

/** Envoie `count` requêtes et renvoie leurs codes HTTP. */
async function statuses(count: number, send: () => ReturnType<typeof post>): Promise<number[]> {
  const codes: number[] = [];
  for (let i = 0; i < count; i++) codes.push((await send()).statusCode);
  return codes;
}

describe.each([
  ["/auth/login", AUTH_RATE_LIMITS.login],
  ["/auth/token", AUTH_RATE_LIMITS.token],
])("%s", (url, limit) => {
  it(`laisse passer ${limit.max} tentatives, puis répond 429 avec Retry-After au format du contrat`, async () => {
    const ip = freshIp();
    expect(await statuses(limit.max, () => post(url, ip))).toEqual(Array(limit.max).fill(401));

    const refused = await post(url, ip);
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ error: "too_many_requests" });
    const retryAfter = Number(refused.headers["retry-after"]);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(limit.timeWindow / 1000);
  });

  it("compte chaque adresse IP à part", async () => {
    const blocked = freshIp();
    await statuses(limit.max + 1, () => post(url, blocked));
    expect((await post(url, freshIp())).statusCode).toBe(401);
  });
});

describe("/auth/register", () => {
  it(`laisse passer ${AUTH_RATE_LIMITS.register.max} inscriptions, puis répond 429`, async () => {
    const ip = freshIp();
    // Corps invalide (400) : la limite compte toute requête, avant même la validation et l'envoi du mail.
    const invalid = { email: "pas-un-email" };
    const max = AUTH_RATE_LIMITS.register.max;
    expect(await statuses(max, () => post("/auth/register", ip, {}, invalid))).toEqual(Array(max).fill(400));
    expect((await post("/auth/register", ip, {}, invalid)).statusCode).toBe(429);
  });
});

describe("derrière le proxy du web", () => {
  const proxy = "172.18.0.5"; // le nginx du web, dans le réseau Docker

  it("compte le vrai client donné par X-Forwarded-For, pas le proxy partagé par tous", async () => {
    const attacker = "198.51.100.7";
    const forwardedBy = (client: string) => ({ "x-forwarded-for": client });
    await statuses(AUTH_RATE_LIMITS.login.max, () => post("/auth/login", proxy, forwardedBy(attacker)));

    expect((await post("/auth/login", proxy, forwardedBy(attacker))).statusCode).toBe(429);
    expect((await post("/auth/login", proxy, forwardedBy("198.51.100.8"))).statusCode).toBe(401); // un autre client passe
  });

  it("ignore X-Forwarded-For envoyé par une adresse publique : impossible de changer d'IP à chaque essai", async () => {
    const direct = "203.0.113.9";
    const codes = await statuses(AUTH_RATE_LIMITS.login.max + 1, () =>
      post("/auth/login", direct, { "x-forwarded-for": `198.51.100.${nextIp++}` }));
    expect(codes.at(-1)).toBe(429);
  });
});

describe("le reste de l'api", () => {
  it("n'est pas limité", async () => {
    const ip = freshIp();
    const codes = await statuses(30, () => app.inject({ method: "GET", url: "/health", remoteAddress: ip }));
    expect(codes.every((code) => code === 200)).toBe(true);
  });
});

describe("/auth/resend-verification", () => {
  it(`laisse passer ${AUTH_RATE_LIMITS.resend.max} demandes, puis répond 429`, async () => {
    const ip = freshIp();
    const ask = () => post("/auth/resend-verification", ip, {}, { email: `inconnu-${ip}@area.test` });
    expect(await statuses(AUTH_RATE_LIMITS.resend.max, ask)).toEqual(Array(AUTH_RATE_LIMITS.resend.max).fill(204));
    expect((await ask()).statusCode).toBe(429);
  });
});

describe("documentation", () => {
  const descriptionOf = (path: string) =>
    (openapiDocument.paths as Record<string, { post: { description: string; responses: Record<string, unknown> } }>)[path]!.post;

  it("le contrat annonce les limites réellement appliquées, et la réponse 429", () => {
    expect(descriptionOf("/auth/login").description).toContain(`${AUTH_RATE_LIMITS.login.max} requêtes par minute`);
    expect(descriptionOf("/auth/token").description).toContain(`${AUTH_RATE_LIMITS.token.max} requêtes par minute`);
    expect(descriptionOf("/auth/register").description)
      .toContain(`${AUTH_RATE_LIMITS.register.max} requêtes par ${AUTH_RATE_LIMITS.register.timeWindow / 60_000} minutes`);
    expect(descriptionOf("/auth/resend-verification").description)
      .toContain(`${AUTH_RATE_LIMITS.resend.max} requêtes par ${AUTH_RATE_LIMITS.resend.timeWindow / 60_000} minutes`);
    expect(AUTH_RATE_LIMITS.login.timeWindow).toBe(60_000);
    expect(AUTH_RATE_LIMITS.token.timeWindow).toBe(60_000);
    for (const path of ["/auth/login", "/auth/token", "/auth/register", "/auth/resend-verification"]) {
      expect(descriptionOf(path).responses["429"]).toBeDefined();
    }
  });
});
