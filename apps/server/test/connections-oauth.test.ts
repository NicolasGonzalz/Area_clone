// Connexion d'un service par OAuth2 depuis le web (#25) : authorize puis callback, avec un faux Discord.
// Aucun appel réseau : `fetch` est remplacé, et chaque test dit ce que le « fournisseur » répond.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { oauthStates, serviceConnections, users } from "../src/db/schema.js";
import { createSession } from "../src/auth/sessions.js";
import { hashToken } from "../src/auth/tokens.js";
import { discordProvider, providersFromEnv } from "../src/connections/providers.js";
import { createDiscordChannelCheck } from "../src/services/discord-channels.js";
import type { DiscordRequest } from "../src/services/discord.js";
import { createTokenCipher } from "../src/shared/token-cipher.js";
import { buildTestApp, TEST_WEB_URL } from "./helpers/app.js";

const GUILD_ID = "111111111111111111";
const CALLBACK = `${TEST_WEB_URL}/api/connections/discord/callback`;
const provider = discordProvider("client-id", "client-secret");
const cipher = createTokenCipher({ id: "k1", key: randomBytes(32) });

/** Le faux fournisseur : chaque appel est noté, la réponse est choisie par le test. */
type Call = { url: string; body: URLSearchParams };
let calls: Call[] = [];
let respond: () => Promise<Response> = async () => Response.json({});
const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  calls.push({ url: String(url), body: new URLSearchParams(String(init?.body)) });
  return respond();
}) as typeof fetch;
const discordAnswers = (body: unknown, status = 200) => { respond = async () => Response.json(body, { status }); };
const goodTokens = {
  access_token: "acces-secret", refresh_token: "refresh-secret", expires_in: 604800, token_type: "Bearer",
  scope: "identify bot", guild: { id: GUILD_ID, name: "Mon serveur" },
};

let app: FastifyInstance;
const createdUsers: string[] = [];

// La vraie vérification des salons (#128), sur un faux Discord : le salon 222… est sur le serveur GUILD_ID.
const channelsOnMyServer = (async (path: string) => ({ id: path.replace("/channels/", ""), guild_id: GUILD_ID })) as DiscordRequest;

beforeAll(async () => {
  app = await buildTestApp({
    oauthProviders: [provider], tokenCipher: cipher, fetch: fakeFetch,
    discordChannel: createDiscordChannelCheck({ request: channelsOnMyServer }),
  });
});

beforeEach(() => {
  calls = [];
  discordAnswers(goodTokens);
});

afterAll(async () => {
  for (const id of createdUsers) await db.delete(users).where(eq(users.id, id));
  await app.close();
  await pool.end();
});

type Headers = { authorization: string };

async function signedInUser(): Promise<{ id: string; headers: Headers }> {
  const [user] = await db.insert(users).values({
    email: `oauth-${randomUUID()}@area.test`, passwordHash: "x", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "test",
  }).returning({ id: users.id });
  createdUsers.push(user!.id);
  const { token } = await createSession(db, user!.id);
  return { id: user!.id, headers: { authorization: `Bearer ${token}` } };
}

/** Lance la connexion : l'URL Discord, son state, et le cookie temporaire posé sur le navigateur. */
async function authorize(headers: Headers) {
  const response = await app.inject({ method: "GET", url: "/connections/discord/authorize", headers });
  expect(response.statusCode).toBe(200);
  const url = new URL(response.json().url);
  const cookie = response.cookies.find((c) => c.name === "area_oauth")!;
  return { response, url, state: url.searchParams.get("state")!, cookie };
}

/** Le retour du navigateur depuis Discord. */
function callback(query: Record<string, string>, binding?: string) {
  return app.inject({
    method: "GET", url: `/connections/discord/callback?${new URLSearchParams(query)}`,
    cookies: binding === undefined ? {} : { area_oauth: binding },
  });
}

const connectionOf = async (userId: string) =>
  (await db.select().from(serviceConnections)
    .where(and(eq(serviceConnections.userId, userId), eq(serviceConnections.service, "discord"))))[0];
const stateRow = async (state: string) =>
  (await db.select().from(oauthStates).where(eq(oauthStates.stateHash, hashToken(state))))[0];

/** La page du web où le callback renvoie, et ses paramètres. */
function redirectOf(response: { statusCode: number; headers: Record<string, unknown> }) {
  expect(response.statusCode).toBe(302);
  const location = new URL(String(response.headers.location));
  expect(location.origin + location.pathname).toBe(`${TEST_WEB_URL}/services`);
  return Object.fromEntries(location.searchParams);
}

describe("authorize", () => {
  it("renvoie l'URL Discord : bot avec ses seules permissions, adresse de retour par le web, state et PKCE", async () => {
    const user = await signedInUser();
    const { url, state, cookie } = await authorize(user.headers);

    expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code", client_id: "client-id", redirect_uri: CALLBACK, scope: "identify bot",
      permissions: "68608", code_challenge_method: "S256",
    });
    expect(state).toMatch(/^[\w-]{43}$/);

    // La demande est en base pour 10 minutes, state haché, liée à l'utilisateur et au cookie de ce navigateur.
    const row = await stateRow(state);
    expect(row).toMatchObject({ purpose: "connection", provider: "discord", client: "web", userId: user.id });
    expect(row!.browserBindingHash).toBe(hashToken(cookie.value));
    expect(url.searchParams.get("code_challenge")).toBe(createHash("sha256").update(row!.codeVerifier).digest("base64url"));
    expect(row!.expiresAt.getTime() - Date.now()).toBeGreaterThan(9 * 60 * 1000);
    expect(row!.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000);

    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: 600 });
  });

  it("répond 404 pour un service sans identifiants OAuth2, et 401 sans session", async () => {
    const user = await signedInUser();
    expect((await app.inject({ method: "GET", url: "/connections/weather/authorize", headers: user.headers })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/connections/discord/authorize" })).statusCode).toBe(401);
  });
});

describe("callback", () => {
  it("échange le code, stocke les jetons chiffrés et le serveur Discord, puis renvoie vers /services", async () => {
    const user = await signedInUser();
    const { state, cookie } = await authorize(user.headers);
    const row = await stateRow(state);

    const response = await callback({ code: "le-code", state }, cookie.value);
    expect(redirectOf(response)).toEqual({ connected: "discord" });
    expect(response.cookies.find((c) => c.name === "area_oauth")?.value).toBe(""); // cookie temporaire effacé

    // Un seul échange, de serveur à serveur, avec le code_verifier qu'on est seuls à connaître.
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://discord.com/api/v10/oauth2/token");
    expect(Object.fromEntries(calls[0]!.body)).toEqual({
      grant_type: "authorization_code", code: "le-code", redirect_uri: CALLBACK, code_verifier: row!.codeVerifier,
      client_id: "client-id", client_secret: "client-secret",
    });

    const connection = await connectionOf(user.id);
    expect(connection).toMatchObject({ status: "active", scopes: ["identify", "bot"], extra: { guild_id: GUILD_ID } });
    // Chiffrés en base : illisibles tels quels, et relus à l'identique avec la clé.
    expect(connection!.accessToken).not.toContain("acces-secret");
    expect(connection!.accessToken.startsWith("k1.")).toBe(true);
    expect(cipher.decrypt(connection!.accessToken)).toBe("acces-secret");
    expect(cipher.decrypt(connection!.refreshToken!)).toBe("refresh-secret");
    expect(connection!.expiresAt!.getTime() - Date.now()).toBeGreaterThan(604000 * 1000);

    expect(await stateRow(state)).toBeUndefined(); // usage unique
    const listed = await app.inject({ method: "GET", url: "/connections", headers: user.headers });
    expect(listed.json()).toMatchObject([{ service: "discord", status: "active" }]);
  });

  it("débloque l'activation d'un workflow Discord (plus de service_not_connected)", async () => {
    const user = await signedInUser();
    const workflow = {
      name: "Discord", trigger: { service: "discord", type: "new_message", config: { channel_id: "222222222222222222" } },
      steps: [{ key: "node_1", service: "discord", type: "send_message", config: { channel_id: "222222222222222222", content: "pong" } }],
    };
    const { id } = (await app.inject({ method: "POST", url: "/workflows", headers: user.headers, payload: workflow })).json();
    const enable = () => app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers: user.headers });
    expect((await enable()).json().error).toBe("service_not_connected");

    const { state, cookie } = await authorize(user.headers);
    await callback({ code: "le-code", state }, cookie.value);
    expect((await enable()).statusCode).toBe(200);
  });

  it("garde le serveur de la réponse de Discord, jamais celui de l'URL de retour (modifiable par le navigateur)", async () => {
    const user = await signedInUser();
    const { state, cookie } = await authorize(user.headers);
    await callback({ code: "le-code", state, guild_id: "999999999999999999" }, cookie.value);
    expect((await connectionOf(user.id))!.extra).toEqual({ guild_id: GUILD_ID });
  });

  it("refuse un retour rejoué : le state ne sert qu'une fois", async () => {
    const user = await signedInUser();
    const { state, cookie } = await authorize(user.headers);
    await callback({ code: "le-code", state }, cookie.value);
    calls = [];

    expect(redirectOf(await callback({ code: "autre-code", state }, cookie.value)))
      .toEqual({ service: "discord", connection_error: "invalid_state" });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["sans le cookie temporaire", undefined],
    ["avec le cookie d'un autre navigateur", "cookie-d-un-autre"],
  ])("refuse un retour %s, sans appeler Discord ni rien enregistrer", async (_label, binding) => {
    // Le scénario attaqué : la connexion est lancée par l'attaquant, la victime ouvre son lien.
    const attacker = await signedInUser();
    const { state } = await authorize(attacker.headers);

    expect(redirectOf(await callback({ code: "code-de-la-victime", state }, binding)))
      .toEqual({ service: "discord", connection_error: "invalid_state" });
    expect(calls).toHaveLength(0);
    expect(await connectionOf(attacker.id)).toBeUndefined();
  });

  it("refuse une demande expirée, ou un state inconnu", async () => {
    const user = await signedInUser();
    const { state, cookie } = await authorize(user.headers);
    await db.update(oauthStates).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(oauthStates.stateHash, hashToken(state)));

    expect(redirectOf(await callback({ code: "le-code", state }, cookie.value)).connection_error).toBe("invalid_state");
    expect(redirectOf(await callback({ code: "le-code", state: "inconnu" }, cookie.value)).connection_error).toBe("invalid_state");
    expect(calls).toHaveLength(0);
    expect(await connectionOf(user.id)).toBeUndefined();
  });

  it("annulé chez Discord : renvoie access_denied, consomme la demande, n'enregistre rien", async () => {
    const user = await signedInUser();
    const { state, cookie } = await authorize(user.headers);

    expect(redirectOf(await callback({ error: "access_denied", state }, cookie.value)))
      .toEqual({ service: "discord", connection_error: "access_denied" });
    expect(calls).toHaveLength(0);
    expect(await stateRow(state)).toBeUndefined();
    expect(await connectionOf(user.id)).toBeUndefined();
  });

  it.each([
    ["Discord refuse le code", () => discordAnswers({ error: "invalid_grant" }, 400), "exchange_failed"],
    ["réponse sans jeton d'accès", () => discordAnswers({ ...goodTokens, access_token: undefined }), "exchange_failed"],
    ["réponse sans serveur Discord", () => discordAnswers({ ...goodTokens, guild: undefined }), "exchange_failed"],
    ["réponse qui n'est pas du JSON", () => { respond = async () => new Response("<html>"); }, "exchange_failed"],
    ["Discord injoignable", () => { respond = async () => { throw new TypeError("fetch failed"); }; }, "provider_unreachable"],
  ])("%s : renvoie %s sans rien enregistrer", async (_label, setUp, expected) => {
    setUp();
    const user = await signedInUser();
    const { state, cookie } = await authorize(user.headers);

    expect(redirectOf(await callback({ code: "le-code", state }, cookie.value)))
      .toEqual({ service: "discord", connection_error: expected });
    expect(await connectionOf(user.id)).toBeUndefined();
  });

  it("une reconnexion remplace l'ancienne connexion (révoquée ou sur un autre serveur)", async () => {
    const user = await signedInUser();
    await db.insert(serviceConnections).values({
      userId: user.id, service: "discord", accessToken: "ancien", scopes: [], status: "revoked", extra: { guild_id: "333333333333333333" },
    });
    const { state, cookie } = await authorize(user.headers);
    await callback({ code: "le-code", state }, cookie.value);

    const rows = await db.select().from(serviceConnections).where(eq(serviceConnections.userId, user.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "active", extra: { guild_id: GUILD_ID } });
    expect(cipher.decrypt(rows[0]!.accessToken)).toBe("acces-secret");
  });

  it("refuse un retour sans state (400, contrat), et renvoie unknown_service pour un service non configuré", async () => {
    expect((await app.inject({ method: "GET", url: "/connections/discord/callback?code=x" })).statusCode).toBe(400);
    expect(redirectOf(await app.inject({ method: "GET", url: "/connections/weather/callback?code=x&state=y" })))
      .toEqual({ connection_error: "unknown_service" });
  });
});

describe("configuration", () => {
  it("Discord n'est connectable qu'avec ses deux identifiants, et un seul des deux est une erreur", () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "");
    expect(providersFromEnv()).toEqual([]);
    vi.stubEnv("DISCORD_CLIENT_ID", "id");
    expect(() => providersFromEnv()).toThrow("vont ensemble");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "secret");
    expect(providersFromEnv().map((p) => p.service)).toEqual(["discord"]);
    vi.unstubAllEnvs();
  });
});
