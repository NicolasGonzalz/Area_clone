// Login « Se connecter avec Google » (OIDC), web (#21) et mobile (#89), doc/adr/0010-login-oidc-web-et-mobile.md.
//
// 1. authorize : une ligne `oauth_states` (state haché, PKCE, nonce, case des conditions). Web : un cookie
//    temporaire lie le login à ce navigateur. Mobile : l'application envoie son `code_challenge` (PKCE app ↔ serveur).
//    L'utilisateur part chez Google.
// 2. callback : le state est consommé une seule fois (web : le cookie doit correspondre), le code est échangé de
//    serveur à serveur contre l'`id_token`, qui dit qui est l'utilisateur. Puis on retrouve ou on crée son compte.
// 3. Mobile seulement : le retour vers l'application porte un code à usage unique, jamais le jeton de session.
//    L'application l'échange avec son `code_verifier` (POST /auth/oidc/exchange).
import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../db/executor.js";
import { oauthStates, oidcExchangeCodes, users } from "../db/schema.js";
import { TERMS_VERSION } from "./terms.js";
import { hashToken, newToken } from "./tokens.js";

/** Identifiants du client OAuth Google (console Google Cloud, type « Application Web »). */
export type GoogleClient = { clientId: string; clientSecret: string };

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
/** Durée pour revenir de Google. */
export const LOGIN_TTL_MS = 10 * 60 * 1000;
/** L'échange du code est un appel réseau : jamais plus de 10 s. */
const EXCHANGE_TIMEOUT_MS = 10_000;
/** Durée de vie du code remis au mobile : l'application l'échange dès son retour. */
export const MOBILE_CODE_TTL_MS = 60 * 1000;
/** Adresse de retour vers l'application mobile (schéma déclaré par l'application Android). */
export const MOBILE_CALLBACK_URL = "area://auth/callback";

/** Échec prévu du retour, renvoyé au web dans `/auth/callback?error=<code>`. */
export class OidcError extends Error {
  constructor(readonly code: "terms_not_accepted" | "email_taken" | "exchange_failed" | "provider_unreachable") {
    super(code);
  }
}

/** Les identifiants Google de l'environnement, ou null : sans eux, le login Google répond 404. */
export function googleFromEnv(): GoogleClient | null {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
  // Un seul des deux : c'est une erreur de configuration, pas un choix.
  if (Boolean(clientId) !== Boolean(clientSecret)) {
    throw new Error("GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET vont ensemble : renseigne les deux, ou aucun");
  }
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** L'adresse de retour, déclarée telle quelle chez Google. Elle passe par le web (`/api`, proxy vers l'api). */
export function loginCallbackUrl(webUrl: string): string {
  return new URL("/api/auth/oidc/google/callback", webUrl).toString();
}

/**
 * Qui lance le login. Web : lié au navigateur par un cookie. Mobile : `codeChallenge` (PKCE de l'application) et
 * `clientState`, valeur de l'application renvoyée telle quelle au retour.
 */
export type LoginClient = { kind: "web" } | { kind: "mobile"; codeChallenge: string; clientState: string | null };

/**
 * Crée la demande et renvoie l'URL de Google. Web : avec la valeur du cookie qui la lie au navigateur.
 * Mobile : `binding` vaut null, c'est le `code_challenge` qui lie la demande à l'application.
 */
export async function startGoogleLogin(executor: Executor, google: GoogleClient, acceptedTerms: boolean,
  redirectUri: string, client: LoginClient = { kind: "web" }): Promise<{ url: string; binding: string | null }> {
  const state = newToken();
  const nonce = newToken();
  const codeVerifier = newToken();
  const binding = client.kind === "web" ? newToken() : null;
  await executor.insert(oauthStates).values({
    stateHash: hashToken(state), purpose: "login", provider: "google", client: client.kind, codeVerifier, nonce,
    acceptedTerms, browserBindingHash: binding === null ? null : hashToken(binding),
    clientCodeChallenge: client.kind === "mobile" ? client.codeChallenge : null,
    clientState: client.kind === "mobile" ? client.clientState : null,
    expiresAt: new Date(Date.now() + LOGIN_TTL_MS),
  });

  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: google.clientId,
    redirect_uri: redirectUri,
    scope: "openid email",
    state,
    nonce,
    code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account", // laisse choisir le compte Google, même si un seul est ouvert
  }).toString();
  return { url: url.toString(), binding };
}

export type PendingLogin = { codeVerifier: string; nonce: string; acceptedTerms: boolean };

/**
 * Une demande consommée : à quel client répondre, et `pending` null si elle est expirée ou, pour le web, si le
 * cookie ne correspond pas. Mobile : `codeChallenge` et `clientState` de l'application.
 */
export type ConsumedLogin =
  | { client: "web"; pending: PendingLogin | null }
  | { client: "mobile"; pending: PendingLogin | null; codeChallenge: string; clientState: string | null };

/**
 * Consomme la demande : supprimée en une requête, elle ne sert qu'une fois, même expirée (on sait alors encore à
 * quel client renvoyer l'erreur). Null si elle est inconnue.
 */
export async function consumeLoginState(executor: Executor, state: string,
  binding: string | undefined): Promise<ConsumedLogin | null> {
  const [row] = await executor.delete(oauthStates)
    .where(and(
      eq(oauthStates.stateHash, hashToken(state)), eq(oauthStates.purpose, "login"), eq(oauthStates.provider, "google"),
    ))
    .returning({
      client: oauthStates.client, codeVerifier: oauthStates.codeVerifier, nonce: oauthStates.nonce,
      acceptedTerms: oauthStates.acceptedTerms, bindingHash: oauthStates.browserBindingHash,
      codeChallenge: oauthStates.clientCodeChallenge, clientState: oauthStates.clientState, expiresAt: oauthStates.expiresAt,
    });
  if (!row) return null;
  const pending = row.expiresAt.getTime() > Date.now()
    ? { codeVerifier: row.codeVerifier, nonce: row.nonce!, acceptedTerms: row.acceptedTerms } // nonce : non NULL pour un login (CHECK)
    : null;
  if (row.client === "mobile") {
    // Pas de cookie : un code intercepté au retour ne sert à rien sans le code_verifier de l'application.
    return { client: "mobile", pending, codeChallenge: row.codeChallenge!, clientState: row.clientState }; // CHECK : non NULL pour le mobile
  }
  // Sans ce cookie, un attaquant lance un login avec SON compte Google et t'envoie le lien :
  // tu serais connecté à son compte AREA sans le savoir, et ce que tu y créerais serait à lui.
  const sameBrowser = binding !== undefined && row.bindingHash === hashToken(binding);
  return { client: "web", pending: sameBrowser ? pending : null };
}

/** Code à usage unique remis au mobile au retour de Google, lié au `code_challenge` de l'application. */
export async function createExchangeCode(executor: Executor, userId: string, codeChallenge: string): Promise<string> {
  const code = newToken();
  await executor.insert(oidcExchangeCodes).values({
    codeHash: hashToken(code), userId, codeChallenge, expiresAt: new Date(Date.now() + MOBILE_CODE_TTL_MS),
  });
  return code;
}

/**
 * Consomme le code et renvoie l'utilisateur, ou null si le code est inconnu, expiré, déjà utilisé, ou si
 * `codeVerifier` ne correspond pas au `code_challenge`. Le code est supprimé AVANT la vérification : un essai avec
 * un mauvais `code_verifier` le brûle, on ne peut donc pas en tester plusieurs sur le même code.
 */
export async function consumeExchangeCode(executor: Executor, code: string, codeVerifier: string): Promise<string | null> {
  const [row] = await executor.delete(oidcExchangeCodes)
    .where(and(eq(oidcExchangeCodes.codeHash, hashToken(code)), gt(oidcExchangeCodes.expiresAt, new Date())))
    .returning({ userId: oidcExchangeCodes.userId, codeChallenge: oidcExchangeCodes.codeChallenge });
  if (!row) return null;
  const expected = Buffer.from(row.codeChallenge);
  const actual = Buffer.from(createHash("sha256").update(codeVerifier).digest("base64url"));
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? row.userId : null;
}

const tokenResponse = z.looseObject({ id_token: z.string() });

const idTokenClaims = z.looseObject({
  iss: z.string(),
  aud: z.string(),
  sub: z.string().min(1),
  email: z.email(),
  email_verified: z.literal(true),
  exp: z.number(),
  nonce: z.string(),
});

export type GoogleIdentity = { sub: string; email: string };

/**
 * Échange le code contre l'`id_token` et le vérifie. À appeler hors transaction (appel réseau).
 * La signature n'est pas vérifiée : le jeton vient directement de Google en HTTPS, et non du navigateur, ce que
 * permet OIDC Core 1.0 (3.1.3.7, point 6). On vérifie le reste : émetteur, destinataire, expiration et nonce.
 */
export async function exchangeGoogleCode(google: GoogleClient, code: string, pending: PendingLogin, redirectUri: string,
  fetchFn: typeof fetch): Promise<GoogleIdentity> {
  const response = await fetchFn(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: pending.codeVerifier,
      client_id: google.clientId, client_secret: google.clientSecret,
    }),
    signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
  }).catch(() => { throw new OidcError("provider_unreachable"); });
  if (!response.ok) throw new OidcError("exchange_failed");

  const body = tokenResponse.safeParse(await response.json().catch(() => undefined));
  if (!body.success) throw new OidcError("exchange_failed");
  const claims = idTokenClaims.safeParse(decodePayload(body.data.id_token));
  if (!claims.success) throw new OidcError("exchange_failed");

  const { iss, aud, sub, email, exp, nonce } = claims.data;
  // Le nonce prouve que ce jeton répond à CETTE demande, et pas à une autre rejouée ici.
  const valid = ISSUERS.includes(iss) && aud === google.clientId && exp * 1000 > Date.now() && nonce === pending.nonce;
  if (!valid) throw new OidcError("exchange_failed");
  return { sub, email: email.toLowerCase() }; // comme les comptes locaux : l'email est en minuscules
}

/** La partie du milieu d'un JWT (`en-tête.contenu.signature`), décodée. Undefined si ce n'est pas un JWT. */
function decodePayload(jwt: string): unknown {
  const parts = jwt.split(".");
  if (parts.length !== 3) return undefined;
  try {
    return JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Le compte de cette identité Google, créé au premier login. Pas de liaison automatique avec un compte local du
 * même email (ADR-0010) : `email_taken`. Un nouveau compte exige la case des conditions : `terms_not_accepted`.
 */
export async function findOrCreateGoogleUser(executor: Executor, identity: GoogleIdentity,
  acceptedTerms: boolean): Promise<string> {
  const known = await findGoogleUser(executor, identity.sub);
  if (known) return known;

  const [sameEmail] = await executor.select({ id: users.id }).from(users).where(eq(users.email, identity.email));
  if (sameEmail) throw new OidcError("email_taken");
  if (!acceptedTerms) throw new OidcError("terms_not_accepted");

  const [created] = await executor.insert(users).values({
    email: identity.email, emailVerifiedAt: new Date(), // vérifié par Google (email_verified)
    oidcProvider: "google", oidcSub: identity.sub, termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION,
  }).onConflictDoNothing().returning({ id: users.id });
  if (created) return created.id;
  // Créé entre-temps par un autre login de la même personne, ou email pris au même moment.
  const raced = await findGoogleUser(executor, identity.sub);
  if (raced) return raced;
  throw new OidcError("email_taken");
}

async function findGoogleUser(executor: Executor, sub: string): Promise<string | null> {
  const [user] = await executor.select({ id: users.id }).from(users)
    .where(and(eq(users.oidcProvider, "google"), eq(users.oidcSub, sub)));
  return user?.id ?? null;
}
