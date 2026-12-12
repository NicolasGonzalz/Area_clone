// Login OIDC « Se connecter avec Google » (#21 web, #89 mobile). Routes publiques : on n'a pas encore de session,
// c'est elles qui la créent. Le web reçoit un cookie de session ; le mobile, un code à usage unique qu'il échange
// avec son code_verifier contre une session (POST /auth/oidc/exchange). Le jeton n'apparaît jamais dans une URL.
import type { FastifyInstance, FastifyReply } from "fastify";
import { db } from "../../db/client.js";
import { createSession } from "../../auth/sessions.js";
import {
  consumeExchangeCode, consumeLoginState, createExchangeCode, exchangeGoogleCode, findOrCreateGoogleUser, LOGIN_TTL_MS,
  loginCallbackUrl, MOBILE_CALLBACK_URL, OidcError, startGoogleLogin, type LoginClient,
} from "../../auth/oidc.js";
import type { AppConfig } from "../app.js";
import { SESSION_COOKIE } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";
import { COOKIE_OPTIONS } from "./auth.js";

type ProviderParams = { provider: "google" }; // seul fournisseur du contrat
type AuthorizeQuery = { client: "web" | "mobile"; accepted_terms?: boolean; code_challenge?: string; client_state?: string };
type CallbackQuery = { state: string; code?: string; error?: string };
type ExchangeBody = { code: string; code_verifier: string };

/** Cookie temporaire qui lie un login web en cours au navigateur qui l'a lancé. */
const BINDING_COOKIE = "area_oidc";

/** Le client qui lance le login, d'après la requête : le mobile doit envoyer son code_challenge, le web jamais. */
function loginClient(query: AuthorizeQuery): LoginClient {
  if (query.client === "mobile") {
    if (query.code_challenge === undefined) {
      throw new ApiError(400, "invalid_request", "code_challenge est obligatoire pour le mobile",
        [{ path: "querystring/code_challenge", message: "obligatoire avec client=mobile" }]);
    }
    return { kind: "mobile", codeChallenge: query.code_challenge, clientState: query.client_state ?? null };
  }
  if (query.code_challenge !== undefined || query.client_state !== undefined) {
    throw new ApiError(400, "invalid_request", "code_challenge et client_state sont réservés au mobile");
  }
  return { kind: "web" };
}

export function registerOidcRoutes(app: FastifyInstance, config: AppConfig): void {
  app.get<{ Params: ProviderParams; Querystring: AuthorizeQuery }>("/auth/oidc/:provider/authorize",
    { schema: operationSchema("startOidcLogin") }, async (request, reply) => {
      const { google } = config;
      if (!google) throw new ApiError(404, "not_found", "Le login Google n'est pas configuré sur ce serveur");
      const client = loginClient(request.query);
      const { url, binding } = await startGoogleLogin(db, google, request.query.accepted_terms === true,
        loginCallbackUrl(config.webUrl), client);
      if (binding !== null) reply.setCookie(BINDING_COOKIE, binding, { ...COOKIE_OPTIONS, maxAge: LOGIN_TTL_MS / 1000 });
      return { url };
    });

  app.get<{ Params: ProviderParams; Querystring: CallbackQuery }>("/auth/oidc/:provider/callback",
    { schema: operationSchema("finishOidcLogin") }, async (request, reply) => {
      const { state, code, error } = request.query;
      // Web : toujours la page /auth/callback du site, l'utilisateur est dans son navigateur.
      const backToWeb = (failure?: string): FastifyReply => {
        const url = new URL("/auth/callback", config.webUrl);
        if (failure) url.searchParams.set("error", failure);
        return reply.clearCookie(BINDING_COOKIE, COOKIE_OPTIONS).redirect(url.toString(), 302);
      };
      // Mobile : l'application, avec son state (pour retrouver sa demande) et soit le code, soit l'erreur.
      const backToApp = (clientState: string | null, result: { code: string } | { error: string }): FastifyReply => {
        const url = new URL(MOBILE_CALLBACK_URL);
        for (const [name, value] of Object.entries(result)) url.searchParams.set(name, value);
        if (clientState !== null) url.searchParams.set("state", clientState);
        return reply.redirect(url.toString(), 302);
      };

      const { google } = config;
      if (!google) return backToWeb("invalid_state");
      const consumed = await consumeLoginState(db, state, request.cookies[BINDING_COOKIE]);
      // Demande inconnue : on ne sait pas quel client l'a lancée, le navigateur revient sur le web.
      if (!consumed) return backToWeb("invalid_state");
      const back = (failure: string): FastifyReply => consumed.client === "mobile"
        ? backToApp(consumed.clientState, { error: failure })
        : backToWeb(failure);

      const { pending } = consumed;
      if (!pending) return back("invalid_state");
      // Annulé chez Google (`?error=access_denied`) : la demande est consommée, rien n'est créé.
      if (error !== undefined || code === undefined) return back("access_denied");

      let userId: string;
      try {
        const identity = await exchangeGoogleCode(google, code, pending, loginCallbackUrl(config.webUrl),
          config.fetch ?? fetch);
        userId = await db.transaction((tx) => findOrCreateGoogleUser(tx, identity, pending.acceptedTerms));
      } catch (failure) {
        if (!(failure instanceof OidcError)) throw failure;
        request.log.warn({ reason: failure.code, client: consumed.client }, "login Google refusé"); // jamais les jetons ni l'email
        return back(failure.code);
      }

      if (consumed.client === "mobile") {
        const exchangeCode = await createExchangeCode(db, userId, consumed.codeChallenge);
        return backToApp(consumed.clientState, { code: exchangeCode });
      }
      const session = await createSession(db, userId);
      reply.setCookie(SESSION_COOKIE, session.token, { ...COOKIE_OPTIONS, expires: session.expiresAt });
      return backToWeb();
    });

  app.post<{ Body: ExchangeBody }>("/auth/oidc/exchange", { schema: operationSchema("exchangeOidcCode") },
    async (request) => {
      const session = await db.transaction(async (tx) => {
        const userId = await consumeExchangeCode(tx, request.body.code, request.body.code_verifier);
        return userId === null ? null : createSession(tx, userId);
      });
      // Même réponse pour un code inconnu, expiré, déjà utilisé ou un mauvais code_verifier : rien à deviner.
      if (!session) throw new ApiError(422, "invalid_code", "Code de connexion invalide ou expiré");
      return { token: session.token, expires_at: session.expiresAt.toISOString() };
    });
}
