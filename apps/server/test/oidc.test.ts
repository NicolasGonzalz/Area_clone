// Login « Se connecter avec Google » sur le web (#21) et le mobile (#89) : authorize, callback et échange du code,
// avec un faux Google.
// Aucun appel réseau : `fetch` est remplacé, et chaque test dit ce que « Google » répond.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { oauthStates, oidcExchangeCodes, sessions, users } from "../src/db/schema.js";
import { hashToken } from "../src/auth/tokens.js";
import { googleFromEnv } from "../src/auth/oidc.js";
import { TERMS_VERSION } from "../src/auth/terms.js";
import { buildTestApp, TEST_WEB_URL } from "./helpers/app.js";

const google = { clientId: "client-google", clientSecret: "secret-google" };
const CALLBACK = `${TEST_WEB_URL}/api/auth/oidc/google/callback`;

/** Le faux Google : chaque appel est noté, la réponse est choisie par le test. */
type Call = { url: string; body: URLSearchParams };
let calls: Call[] = [];
let respond: (body: URLSearchParams) => Promise<Response>;
const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const body = new URLSearchParams(String(init?.body));
  calls.push({ url: String(url), body });
  return respond(body);
}) as typeof fetch;

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (claims: Record<string, unknown>) => `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.signature`;

/** Ce que Google dit de l'utilisateur ; `nonce` est celui de la demande en cours, sauf si le test le remplace. */
let identity: { sub: string; email: string };
let claimsOverride: Record<string, unknown> = {};
let currentNonce = "";
function googleAnswersWithIdToken() {
  respond = async () => Response.json({
    access_token: "acces-google", token_type: "Bearer", expires_in: 3599,
    id_token: jwt({
      iss: "https://accounts.google.com", aud: google.clientId, sub: identity.sub, email: identity.email,
      email_verified: true, exp: Math.floor(Date.now() / 1000) + 3600, nonce: currentNonce, ...claimsOverride,
    }),
  });
}

let app: FastifyInstance;
let unconfigured: FastifyInstance;
const emails: string[] = [];

beforeAll(async () => {
  app = await buildTestApp({ google, fetch: fakeFetch });
  unconfigured = await buildTestApp();
});

beforeEach(() => {
  calls = [];
  claimsOverride = {};
  const email = `Google-${randomUUID()}@Gmail.com`;
  emails.push(email.toLowerCase());
  identity = { sub: randomUUID(), email };
  googleAnswersWithIdToken();
});

afterAll(async () => {
  await db.delete(users).where(inArray(users.email, emails));
  await app.close();
  await unconfigured.close();
  await pool.end();
});

/** Lance le login : l'URL Google, son state, et le cookie temporaire posé sur le navigateur. */
async function authorize(acceptedTerms: boolean) {
  const query = acceptedTerms ? "client=web&accepted_terms=true" : "client=web";
  const response = await app.inject({ method: "GET", url: `/auth/oidc/google/authorize?${query}` });
  expect(response.statusCode).toBe(200);
  const url = new URL(response.json().url);
  currentNonce = url.searchParams.get("nonce")!;
  return { url, state: url.searchParams.get("state")!, cookie: response.cookies.find((c) => c.name === "area_oidc")! };
}

function callback(query: Record<string, string>, binding?: string) {
  return app.inject({
    method: "GET", url: `/auth/oidc/google/callback?${new URLSearchParams(query)}`,
    cookies: binding === undefined ? {} : { area_oidc: binding },
  });
}

/** Tout le parcours : authorize, choix du compte chez Google, retour. */
async function logInWithGoogle(acceptedTerms = true) {
  const { state, cookie } = await authorize(acceptedTerms);
  return callback({ code: "le-code", state }, cookie.value);
}

/** L'erreur renvoyée au web, ou null pour un succès. */
function outcomeOf(response: { statusCode: number; headers: Record<string, unknown> }): string | null {
  expect(response.statusCode).toBe(302);
  const location = new URL(String(response.headers.location));
  expect(location.origin + location.pathname).toBe(`${TEST_WEB_URL}/auth/callback`);
  return location.searchParams.get("error");
}

const sessionCookieOf = (response: { cookies: { name: string; value: string }[] }) =>
  response.cookies.find((c) => c.name === "area_session" && c.value !== "");
const userByEmail = async (email: string) => (await db.select().from(users).where(eq(users.email, email.toLowerCase())))[0];

describe("authorize", () => {
  it("renvoie l'URL Google : openid email, adresse de retour par le web, state, nonce et PKCE", async () => {
    const { url, state, cookie } = await authorize(true);

    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code", client_id: "client-google", redirect_uri: CALLBACK, scope: "openid email",
      code_challenge_method: "S256", prompt: "select_account",
    });

    const [row] = await db.select().from(oauthStates).where(eq(oauthStates.stateHash, hashToken(state)));
    expect(row).toMatchObject({ purpose: "login", provider: "google", client: "web", userId: null, acceptedTerms: true });
    expect(row!.nonce).toBe(url.searchParams.get("nonce"));
    expect(row!.browserBindingHash).toBe(hashToken(cookie.value));
    expect(url.searchParams.get("code_challenge")).toBe(createHash("sha256").update(row!.codeVerifier).digest("base64url"));
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: 600 });
  });

  it("retient que la case des conditions n'est pas cochée", async () => {
    const { state } = await authorize(false);
    const [row] = await db.select().from(oauthStates).where(eq(oauthStates.stateHash, hashToken(state)));
    expect(row!.acceptedTerms).toBe(false);
  });

  it("répond 404 sans configuration Google, 400 pour le mobile sans code_challenge ou un autre fournisseur", async () => {
    expect((await unconfigured.inject({ method: "GET", url: "/auth/oidc/google/authorize?client=web" })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/auth/oidc/google/authorize?client=mobile" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/auth/oidc/github/authorize?client=web" })).statusCode).toBe(400);
  });
});

describe("callback", () => {
  it("premier login : crée le compte (email vérifié, conditions acceptées), ouvre la session et renvoie vers le web", async () => {
    const { state, cookie } = await authorize(true);
    const response = await callback({ code: "le-code", state }, cookie.value);
    expect(outcomeOf(response)).toBeNull();

    // Un seul échange, de serveur à serveur, avec le code_verifier qu'on est seuls à connaître.
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://oauth2.googleapis.com/token");
    expect(Object.fromEntries(calls[0]!.body)).toMatchObject({
      grant_type: "authorization_code", code: "le-code", redirect_uri: CALLBACK,
      client_id: "client-google", client_secret: "secret-google",
    });

    const user = await userByEmail(identity.email);
    expect(user).toMatchObject({
      email: identity.email.toLowerCase(), oidcProvider: "google", oidcSub: identity.sub, passwordHash: null,
      termsVersion: TERMS_VERSION,
    });
    expect(user!.emailVerifiedAt).not.toBeNull();
    expect(await db.select().from(oauthStates).where(eq(oauthStates.stateHash, hashToken(state)))).toHaveLength(0);

    // Le cookie de session posé ouvre bien les routes protégées.
    const session = sessionCookieOf(response)!;
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
    const me = await app.inject({ method: "GET", url: "/me", cookies: { area_session: session.value } });
    expect(me.json()).toMatchObject({ id: user!.id, email_verified: true });
    expect(response.cookies.find((c) => c.name === "area_oidc")?.value).toBe(""); // cookie temporaire effacé
  });

  it("login suivant : retrouve le même compte par son identifiant Google, même si l'email a changé chez Google", async () => {
    await logInWithGoogle(true);
    const first = await userByEmail(identity.email);

    identity = { ...identity, email: `nouveau-${randomUUID()}@gmail.com` };
    emails.push(identity.email);
    const response = await logInWithGoogle(false); // plus besoin de la case : le compte existe
    expect(outcomeOf(response)).toBeNull();
    const [session] = await db.select().from(sessions).where(eq(sessions.tokenHash, hashToken(sessionCookieOf(response)!.value)));
    expect(session!.userId).toBe(first!.id);
    expect(await userByEmail(identity.email)).toBeUndefined();
  });

  it("nouveau compte sans la case des conditions : terms_not_accepted, rien n'est créé", async () => {
    const response = await logInWithGoogle(false);
    expect(outcomeOf(response)).toBe("terms_not_accepted");
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(await userByEmail(identity.email)).toBeUndefined();
  });

  it("email d'un compte local : email_taken, sans liaison automatique ni session", async () => {
    const [local] = await db.insert(users).values({
      email: identity.email.toLowerCase(), passwordHash: "x", termsAcceptedAt: new Date(), termsVersion: "test",
    }).returning();

    const response = await logInWithGoogle(true);
    expect(outcomeOf(response)).toBe("email_taken");
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(await userByEmail(identity.email)).toEqual(local); // compte local inchangé, toujours sans Google
  });

  it("un compte Google ne se connecte pas par mot de passe", async () => {
    await logInWithGoogle(true);
    const response = await app.inject({
      method: "POST", url: "/auth/login", payload: { email: identity.email, password: "n-importe-quoi-123" },
    });
    expect(response.statusCode).toBe(401);
  });

  it("refuse un retour rejoué : le state ne sert qu'une fois", async () => {
    const { state, cookie } = await authorize(true);
    await callback({ code: "le-code", state }, cookie.value);
    calls = [];
    const replay = await callback({ code: "autre-code", state }, cookie.value);
    expect(outcomeOf(replay)).toBe("invalid_state");
    expect(sessionCookieOf(replay)).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["sans le cookie temporaire", undefined],
    ["avec le cookie d'un autre navigateur", "cookie-d-un-autre"],
  ])("refuse un retour %s, sans appeler Google ni ouvrir de session", async (_label, binding) => {
    // Le scénario attaqué : le login est lancé par l'attaquant, la victime ouvre son lien.
    const { state } = await authorize(true);
    const response = await callback({ code: "code-de-l-attaquant", state }, binding);
    expect(outcomeOf(response)).toBe("invalid_state");
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it("refuse une demande expirée", async () => {
    const { state, cookie } = await authorize(true);
    await db.update(oauthStates).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(oauthStates.stateHash, hashToken(state)));
    expect(outcomeOf(await callback({ code: "le-code", state }, cookie.value))).toBe("invalid_state");
    expect(calls).toHaveLength(0);
  });

  it("annulé chez Google : access_denied, la demande est consommée, rien n'est créé", async () => {
    const { state, cookie } = await authorize(true);
    expect(outcomeOf(await callback({ error: "access_denied", state }, cookie.value))).toBe("access_denied");
    expect(calls).toHaveLength(0);
    expect(await db.select().from(oauthStates).where(eq(oauthStates.stateHash, hashToken(state)))).toHaveLength(0);
    expect(await userByEmail(identity.email)).toBeUndefined();
  });

  it.each([
    ["nonce d'une autre demande (jeton rejoué)", { nonce: "autre-nonce" }],
    ["jeton destiné à une autre application", { aud: "autre-client" }],
    ["émetteur qui n'est pas Google", { iss: "https://pirate.example" }],
    ["jeton expiré", { exp: Math.floor(Date.now() / 1000) - 10 }],
    ["email pas vérifié par Google", { email_verified: false }],
    ["sans identifiant Google", { sub: "" }],
  ])("refuse un id_token avec %s : exchange_failed, rien n'est créé", async (_label, override) => {
    claimsOverride = override;
    const response = await logInWithGoogle(true);
    expect(outcomeOf(response)).toBe("exchange_failed");
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(await userByEmail(identity.email)).toBeUndefined();
  });

  it.each([
    ["Google refuse le code", async () => Response.json({ error: "invalid_grant" }, { status: 400 }), "exchange_failed"],
    ["réponse sans id_token", async () => Response.json({ access_token: "x" }), "exchange_failed"],
    ["id_token qui n'est pas un JWT", async () => Response.json({ id_token: "pas-un-jwt" }), "exchange_failed"],
    ["Google injoignable", async () => { throw new TypeError("fetch failed"); }, "provider_unreachable"],
  ])("%s : %s, rien n'est créé", async (_label, answer, expected) => {
    respond = answer;
    const response = await logInWithGoogle(true);
    expect(outcomeOf(response)).toBe(expected);
    expect(await userByEmail(identity.email)).toBeUndefined();
  });

  it("refuse un retour sans state (400, contrat), et répond invalid_state sans configuration Google", async () => {
    expect((await app.inject({ method: "GET", url: "/auth/oidc/google/callback?code=x" })).statusCode).toBe(400);
    expect(outcomeOf(await unconfigured.inject({ method: "GET", url: "/auth/oidc/google/callback?code=x&state=y" })))
      .toBe("invalid_state");
  });
});

describe("configuration", () => {
  it("Google n'est configuré qu'avec ses deux identifiants, et un seul des deux est une erreur", () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    expect(googleFromEnv()).toBeNull();
    vi.stubEnv("GOOGLE_CLIENT_ID", "id");
    expect(() => googleFromEnv()).toThrow("vont ensemble");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
    expect(googleFromEnv()).toEqual({ clientId: "id", clientSecret: "secret" });
    vi.unstubAllEnvs();
  });
});

describe("mobile (#89) : PKCE entre l'application et le serveur, puis code à usage unique", () => {
  // Ce que fait l'application : un code_verifier gardé secret, et son empreinte envoyée à authorize.
  const verifier = "verifier-de-l-application-0123456789-abcdefghij";
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  async function authorizeMobile(extra = "") {
    const response = await app.inject({
      method: "GET", url: `/auth/oidc/google/authorize?client=mobile&accepted_terms=true&code_challenge=${challenge}${extra}`,
    });
    expect(response.statusCode).toBe(200);
    const url = new URL(response.json().url);
    currentNonce = url.searchParams.get("nonce")!;
    return { response, state: url.searchParams.get("state")! };
  }

  /** Le retour vers l'application : ses paramètres, en vérifiant qu'il va bien vers area://auth/callback. */
  function appRedirect(response: { statusCode: number; headers: Record<string, unknown> }) {
    expect(response.statusCode).toBe(302);
    const location = new URL(String(response.headers.location));
    expect(`${location.protocol}//${location.host}${location.pathname}`).toBe("area://auth/callback");
    return Object.fromEntries(location.searchParams);
  }

  const exchange = (payload: unknown) => app.inject({ method: "POST", url: "/auth/oidc/exchange", payload: payload as object });

  it("authorize : enregistre le code_challenge et le state de l'application, sans cookie", async () => {
    const { response, state } = await authorizeMobile("&client_state=etat-app");
    expect(response.cookies).toEqual([]);
    const [row] = await db.select().from(oauthStates).where(eq(oauthStates.stateHash, hashToken(state)));
    expect(row).toMatchObject({ client: "mobile", clientCodeChallenge: challenge, clientState: "etat-app", browserBindingHash: null });
  });

  it("authorize : 400 si le mobile n'envoie pas de code_challenge, ou si le web en envoie un", async () => {
    for (const query of ["client=mobile", "client=mobile&client_state=x", `client=web&code_challenge=${challenge}`, "client=web&client_state=x",
      "client=mobile&code_challenge=trop-court"]) {
      const response = await app.inject({ method: "GET", url: `/auth/oidc/google/authorize?${query}` });
      expect(response.statusCode, query).toBe(400);
      expect(response.json().error).toBe("invalid_request");
    }
  });

  it("parcours complet : code dans l'URL de retour (jamais le jeton), puis session contre le bon code_verifier", async () => {
    const { state } = await authorizeMobile("&client_state=etat-app");
    const back = await callback({ code: "le-code", state }); // aucun cookie : c'est un Custom Tab
    const params = appRedirect(back);
    expect(params.state).toBe("etat-app");
    expect(params.error).toBeUndefined();
    expect(back.cookies.find((c) => c.name === "area_session")).toBeUndefined();
    // Le code n'est pas un jeton de session, et seul son hash est en base.
    const [stored] = await db.select().from(oidcExchangeCodes).where(eq(oidcExchangeCodes.codeHash, hashToken(params.code!)));
    expect(stored!.codeChallenge).toBe(challenge);
    expect(stored!.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(60_000);
    expect(stored!.expiresAt.getTime() - Date.now()).toBeGreaterThan(55_000);
    expect(await db.select().from(sessions).where(eq(sessions.tokenHash, hashToken(params.code!)))).toHaveLength(0);

    const response = await exchange({ code: params.code, code_verifier: verifier });
    expect(response.statusCode).toBe(200);
    const { token, expires_at } = response.json();
    expect(typeof token).toBe("string");
    expect(new Date(expires_at).getTime()).toBeGreaterThan(Date.now());
    const me = await app.inject({ method: "GET", url: "/me", headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json().email).toBe(identity.email.toLowerCase());

    // Usage unique : le même code ne donne pas une seconde session.
    const replay = await exchange({ code: params.code, code_verifier: verifier });
    expect(replay.statusCode).toBe(422);
    expect(replay.json().error).toBe("invalid_code");
  });

  it("un code intercepté ne sert à rien sans le code_verifier, et un essai raté le brûle", async () => {
    const { state } = await authorizeMobile();
    const { code } = appRedirect(await callback({ code: "le-code", state }));
    const wrong = await exchange({ code, code_verifier: "un-autre-verifier-0123456789-abcdefghijklmnop" });
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json().error).toBe("invalid_code");
    expect((await exchange({ code, code_verifier: verifier })).statusCode).toBe(422);
  });

  it("refuse un code expiré ou inconnu", async () => {
    const { state } = await authorizeMobile();
    const { code } = appRedirect(await callback({ code: "le-code", state }));
    await db.update(oidcExchangeCodes).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(oidcExchangeCodes.codeHash, hashToken(code!)));
    expect((await exchange({ code, code_verifier: verifier })).statusCode).toBe(422);
    expect((await exchange({ code: "inconnu", code_verifier: verifier })).statusCode).toBe(422);
  });

  it("refuse un corps hors contrat (400)", async () => {
    for (const payload of [{ code: "x" }, { code: "x", code_verifier: "court" }, { code: "", code_verifier: verifier },
      { code: "x", code_verifier: verifier, token: "en-trop" }]) {
      expect((await exchange(payload)).statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it("les erreurs reviennent à l'application, avec son state : annulation, demande expirée, email pris", async () => {
    const cancelled = await authorizeMobile("&client_state=s1");
    expect(appRedirect(await callback({ error: "access_denied", state: cancelled.state }))).toEqual({ error: "access_denied", state: "s1" });

    const expired = await authorizeMobile("&client_state=s2");
    await db.update(oauthStates).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(oauthStates.stateHash, hashToken(expired.state)));
    expect(appRedirect(await callback({ code: "le-code", state: expired.state }))).toEqual({ error: "invalid_state", state: "s2" });
    expect(await db.select().from(oauthStates).where(eq(oauthStates.stateHash, hashToken(expired.state)))).toHaveLength(0);

    await db.insert(users).values({ email: identity.email.toLowerCase(), passwordHash: "x", termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION });
    const taken = await authorizeMobile();
    expect(appRedirect(await callback({ code: "le-code", state: taken.state }))).toEqual({ error: "email_taken" });
    expect(await db.select().from(oidcExchangeCodes).innerJoin(users, eq(users.id, oidcExchangeCodes.userId))
      .where(eq(users.email, identity.email.toLowerCase()))).toHaveLength(0);
  });

  it("une demande inconnue renvoie vers le web : on ne sait pas quel client l'a lancée", async () => {
    expect(outcomeOf(await callback({ code: "le-code", state: "inconnu" }))).toBe("invalid_state");
  });
});
