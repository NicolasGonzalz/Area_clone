// Connexion OAuth2 d'un service depuis le web (#25) : début (authorize) et retour (callback).
//
// 1. authorize : une ligne `oauth_states` (state haché, PKCE, utilisateur) et un cookie temporaire qui lie
//    la demande à ce navigateur. L'utilisateur part chez le fournisseur.
// 2. callback : le state est consommé une seule fois, le cookie doit correspondre, puis le code est échangé
//    de serveur à serveur. Les jetons sont stockés chiffrés (src/shared/token-cipher.ts).
import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../db/executor.js";
import { oauthStates, serviceConnections } from "../db/schema.js";
import { hashToken, newToken } from "../auth/tokens.js";
import type { TokenCipher } from "../shared/token-cipher.js";
import type { OAuthProvider } from "./providers.js";

/** Durée pour revenir du fournisseur. */
export const STATE_TTL_MS = 10 * 60 * 1000;
/** L'échange du code est un appel réseau : jamais plus de 10 s. */
const EXCHANGE_TIMEOUT_MS = 10_000;

/** Échec prévu du retour, renvoyé au web dans `?connection_error=<code>`. */
export class ConnectionError extends Error {
  constructor(readonly code: "exchange_failed" | "provider_unreachable") {
    super(code);
  }
}

/** Ce qui est gardé de l'échange, avant chiffrement. */
export type TokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  scopes: string[];
  extra: Record<string, unknown> | null;
};

/**
 * L'adresse de retour, déclarée telle quelle chez le fournisseur. Elle passe par le web (`/api`, proxy vers
 * l'api) : l'utilisateur reste sur une seule adresse, et le cookie temporaire revient avec lui.
 */
export function callbackUrl(webUrl: string, service: string): string {
  return new URL(`/api/connections/${service}/callback`, webUrl).toString();
}

/** Crée la demande et renvoie l'URL du fournisseur, avec la valeur du cookie qui la lie au navigateur. */
export async function startConnection(executor: Executor, provider: OAuthProvider, userId: string,
  redirectUri: string): Promise<{ url: string; binding: string }> {
  const state = newToken();
  const codeVerifier = newToken(); // PKCE : 43 caractères base64url, ce que demande la RFC 7636
  const binding = newToken();
  await executor.insert(oauthStates).values({
    stateHash: hashToken(state), purpose: "connection", provider: provider.service, client: "web",
    codeVerifier, userId, browserBindingHash: hashToken(binding), expiresAt: new Date(Date.now() + STATE_TTL_MS),
  });

  const url = new URL(provider.authorizeUrl);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: provider.clientId,
    redirect_uri: redirectUri,
    scope: provider.scopes.join(" "),
    state,
    code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
    code_challenge_method: "S256",
    ...provider.authorizeParams,
  }).toString();
  return { url: url.toString(), binding };
}

/**
 * Consomme la demande : supprimée en une requête, elle ne sert qu'une fois, même avec deux retours simultanés.
 * Null si elle est inconnue, expirée, d'un autre service, ou si le cookie ne correspond pas.
 */
export async function consumeState(executor: Executor, service: string, state: string,
  binding: string | undefined): Promise<{ userId: string; codeVerifier: string } | null> {
  const [pending] = await executor.delete(oauthStates)
    .where(and(
      eq(oauthStates.stateHash, hashToken(state)), eq(oauthStates.purpose, "connection"),
      eq(oauthStates.provider, service), gt(oauthStates.expiresAt, new Date()),
    ))
    .returning({ userId: oauthStates.userId, codeVerifier: oauthStates.codeVerifier, bindingHash: oauthStates.browserBindingHash });
  // Sans ce cookie, un attaquant lance la connexion depuis SON compte AREA et t'envoie le lien :
  // ton Discord se retrouverait branché sur son compte.
  if (!pending || binding === undefined || pending.bindingHash !== hashToken(binding)) return null;
  return { userId: pending.userId!, codeVerifier: pending.codeVerifier }; // userId : non NULL pour une connexion (CHECK)
}

const tokenResponse = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().int().positive().optional(),
  scope: z.string().optional(),
});

/** Échange le code contre les jetons, de serveur à serveur. À appeler hors transaction (appel réseau). */
export async function exchangeCode(provider: OAuthProvider, code: string, codeVerifier: string, redirectUri: string,
  fetchFn: typeof fetch): Promise<TokenSet> {
  const response = await fetchFn(provider.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: codeVerifier,
      client_id: provider.clientId, client_secret: provider.clientSecret,
    }),
    signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
  }).catch(() => { throw new ConnectionError("provider_unreachable"); });
  if (!response.ok) throw new ConnectionError("exchange_failed");

  const body: unknown = await response.json().catch(() => undefined);
  const parsed = tokenResponse.safeParse(body);
  if (!parsed.success) throw new ConnectionError("exchange_failed");
  const extra = readExtra(provider, body);

  const { access_token, refresh_token, expires_in, scope } = parsed.data;
  return {
    accessToken: access_token,
    refreshToken: refresh_token ?? null,
    expiresAt: expires_in === undefined ? null : new Date(Date.now() + expires_in * 1000),
    // Séparés par des espaces (RFC 6749), par des virgules chez GitHub.
    scopes: scope ? scope.split(/[\s,]+/).filter(Boolean) : provider.scopes,
    extra,
  };
}

/** Les données propres au fournisseur (ex. le serveur Discord) : leur absence fait échouer la connexion. */
function readExtra(provider: OAuthProvider, body: unknown): Record<string, unknown> | null {
  try {
    return provider.extra?.(body) ?? null;
  } catch {
    throw new ConnectionError("exchange_failed");
  }
}

/** Enregistre la connexion, jetons chiffrés. Une reconnexion remplace l'ancienne (une seule par service). */
export async function saveConnection(executor: Executor, userId: string, service: string, tokens: TokenSet,
  cipher: TokenCipher): Promise<void> {
  const values = {
    status: "active" as const,
    accessToken: cipher.encrypt(tokens.accessToken),
    refreshToken: tokens.refreshToken === null ? null : cipher.encrypt(tokens.refreshToken),
    expiresAt: tokens.expiresAt,
    scopes: tokens.scopes,
    extra: tokens.extra,
  };
  await executor.insert(serviceConnections).values({ userId, service, ...values })
    .onConflictDoUpdate({ target: [serviceConnections.userId, serviceConnections.service], set: values });
}
