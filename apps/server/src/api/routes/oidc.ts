// Login OIDC « Se connecter avec Google », web uniquement pour l'instant (#21). Routes publiques : on n'a pas
// encore de session, c'est elles qui la créent. Le mobile (client=mobile, puis /auth/oidc/exchange) viendra avec #89.
import type { FastifyInstance, FastifyReply } from "fastify";
import { db } from "../../db/client.js";
import { createSession } from "../../auth/sessions.js";
import {
  consumeLoginState, exchangeGoogleCode, findOrCreateGoogleUser, LOGIN_TTL_MS, loginCallbackUrl, OidcError,
  startGoogleLogin,
} from "../../auth/oidc.js";
import type { AppConfig } from "../app.js";
import { SESSION_COOKIE } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";
import { COOKIE_OPTIONS } from "./auth.js";

type ProviderParams = { provider: "google" }; // seul fournisseur du contrat
type AuthorizeQuery = { client: "web" | "mobile"; accepted_terms?: boolean };
type CallbackQuery = { state: string; code?: string; error?: string };

/** Cookie temporaire qui lie un login en cours au navigateur qui l'a lancé. */
const BINDING_COOKIE = "area_oidc";

export function registerOidcRoutes(app: FastifyInstance, config: AppConfig): void {
  app.get<{ Params: ProviderParams; Querystring: AuthorizeQuery }>("/auth/oidc/:provider/authorize",
    { schema: operationSchema("startOidcLogin") }, async (request, reply) => {
      const { google } = config;
      if (!google) throw new ApiError(404, "not_found", "Le login Google n'est pas configuré sur ce serveur");
      if (request.query.client !== "web") {
        throw new ApiError(400, "invalid_request", "Le login Google n'est pas encore disponible sur le mobile");
      }
      const { url, binding } = await startGoogleLogin(db, google, request.query.accepted_terms === true,
        loginCallbackUrl(config.webUrl));
      reply.setCookie(BINDING_COOKIE, binding, { ...COOKIE_OPTIONS, maxAge: LOGIN_TTL_MS / 1000 });
      return { url };
    });

  app.get<{ Params: ProviderParams; Querystring: CallbackQuery }>("/auth/oidc/:provider/callback",
    { schema: operationSchema("finishOidcLogin") }, async (request, reply) => {
      const { state, code, error } = request.query;
      // Toujours une redirection vers la page /auth/callback du web : l'utilisateur est dans son navigateur.
      const back = (failure?: string): FastifyReply => {
        const url = new URL("/auth/callback", config.webUrl);
        if (failure) url.searchParams.set("error", failure);
        return reply.clearCookie(BINDING_COOKIE, COOKIE_OPTIONS).redirect(url.toString(), 302);
      };

      const { google } = config;
      if (!google) return back("invalid_state");
      const pending = await consumeLoginState(db, state, request.cookies[BINDING_COOKIE]);
      if (!pending) return back("invalid_state");
      // Annulé chez Google (`?error=access_denied`) : la demande est consommée, rien n'est créé.
      if (error !== undefined || code === undefined) return back("access_denied");

      try {
        const identity = await exchangeGoogleCode(google, code, pending, loginCallbackUrl(config.webUrl),
          config.fetch ?? fetch);
        const session = await db.transaction(async (tx) =>
          createSession(tx, await findOrCreateGoogleUser(tx, identity, pending.acceptedTerms)));
        reply.setCookie(SESSION_COOKIE, session.token, { ...COOKIE_OPTIONS, expires: session.expiresAt });
      } catch (failure) {
        if (!(failure instanceof OidcError)) throw failure;
        request.log.warn({ reason: failure.code }, "login Google refusé"); // jamais les jetons ni l'email
        return back(failure.code);
      }
      return back();
    });
}
