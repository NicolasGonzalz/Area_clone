// Connexions des services OAuth2 (#25). Toutes les routes sont protégées, sauf le retour du fournisseur :
// c'est le navigateur qui y revient, et l'utilisateur est retrouvé grâce au state et au cookie temporaire.
import type { FastifyInstance, FastifyReply } from "fastify";
import { db } from "../../db/client.js";
import { deleteConnection, listConnections } from "../../connections/store.js";
import {
  callbackUrl, ConnectionError, consumeState, exchangeCode, saveConnection, startConnection, STATE_TTL_MS,
} from "../../connections/oauth.js";
import type { AppConfig } from "../app.js";
import { sessionOf } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";
import { webhookSetup } from "../webhook-setup.js";
import { connectionCredentials } from "../../engine/credentials.js";
import type { Credentials, Service } from "../../services/types.js";
import { unsubscribeAll } from "../../triggers/subscribe.js";

type ServiceParams = { service: string };
type CallbackQuery = { state: string; code?: string; error?: string };

/** Cookie temporaire qui lie une connexion en cours au navigateur qui l'a lancée. */
const BINDING_COOKIE = "area_oauth";
const BINDING_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

export function registerConnectionRoutes(app: FastifyInstance, config: AppConfig): void {
  app.get("/connections", { schema: operationSchema("listConnections") }, async (request) =>
    listConnections(db, sessionOf(request).userId));

  app.get<{ Params: ServiceParams }>("/connections/:service/authorize", { schema: operationSchema("startConnection") },
    async (request, reply) => {
      const provider = config.oauthProviders.find((candidate) => candidate.service === request.params.service);
      if (!provider) throw new ApiError(404, "not_found", "Ce service ne se connecte pas par OAuth2");
      const { url, binding } = await startConnection(db, provider, sessionOf(request).userId,
        callbackUrl(config.webUrl, provider.service));
      reply.setCookie(BINDING_COOKIE, binding, { ...BINDING_COOKIE_OPTIONS, maxAge: STATE_TTL_MS / 1000 });
      return { url };
    });

  app.delete<{ Params: ServiceParams }>("/connections/:service", { schema: operationSchema("deleteConnection") },
    async (request, reply) => {
      const { userId } = sessionOf(request);
      // Le jeton est lu avant d'être supprimé : il sert ensuite à retirer les webhooks chez le service.
      const service = config.services.find((candidate) => candidate.id === request.params.service);
      const credentials = service ? await readCredentials(config, userId, service) : null;
      const removed = await db.transaction((tx) => deleteConnection(tx, userId, request.params.service));
      if (!removed) throw new ApiError(404, "not_found", "Ce service n'est pas connecté");
      if (removed.length > 0) {
        // Le jeton gardé ne sert qu'aux webhooks de CE service ; ceux des autres services (ex. un déclencheur GitHub
        // d'un workflow qui poste sur Discord) gardent chacun le jeton de leur propre connexion.
        const setup = webhookSetup(config);
        const credentialsFor: typeof setup.credentialsFor = (owner, target) =>
          target.id === service?.id ? Promise.resolve(credentials) : setup.credentialsFor(owner, target);
        await unsubscribeAll({ ...setup, credentialsFor }, userId, removed, (message) => request.log.warn(message));
      }
      return reply.code(204).send();
    });
}

/** Le jeton déchiffré de l'utilisateur pour ce service, ou null (pas connecté, ou illisible). */
async function readCredentials(config: AppConfig, userId: string, service: Service): Promise<Credentials> {
  try {
    return await (config.credentialsFor ?? connectionCredentials(config.tokenCipher))(userId, service);
  } catch {
    return null; // illisible : la connexion est supprimée quand même, le webhook restera chez le service
  }
}

/** Route publique : à enregistrer hors du bloc protégé. */
export function registerConnectionCallbackRoute(app: FastifyInstance, config: AppConfig): void {
  app.get<{ Params: ServiceParams; Querystring: CallbackQuery }>("/connections/:service/callback",
    { schema: operationSchema("finishConnection") }, async (request, reply) => {
      const { service } = request.params;
      const { state, code, error } = request.query;
      // Toujours une redirection vers la page Services du web : l'utilisateur est dans son navigateur.
      const back = (result: Record<string, string>): FastifyReply => {
        const url = new URL("/services", config.webUrl);
        for (const [name, value] of Object.entries(result)) url.searchParams.set(name, value);
        return reply.clearCookie(BINDING_COOKIE, BINDING_COOKIE_OPTIONS).redirect(url.toString(), 302);
      };

      const provider = config.oauthProviders.find((candidate) => candidate.service === service);
      if (!provider) return back({ connection_error: "unknown_service" });
      const pending = await consumeState(db, service, state, request.cookies[BINDING_COOKIE]);
      if (!pending) return back({ service, connection_error: "invalid_state" });
      // Annulé chez le fournisseur (`?error=access_denied`) : la demande est consommée, rien n'est enregistré.
      if (error !== undefined || code === undefined) return back({ service, connection_error: "access_denied" });

      try {
        const tokens = await exchangeCode(provider, code, pending.codeVerifier,
          callbackUrl(config.webUrl, service), config.fetch ?? fetch);
        await saveConnection(db, pending.userId, service, tokens, config.tokenCipher);
      } catch (failure) {
        if (!(failure instanceof ConnectionError)) throw failure;
        request.log.warn({ service, reason: failure.code }, "connexion OAuth2 échouée"); // jamais les jetons
        return back({ service, connection_error: failure.code });
      }
      return back({ connected: service });
    });
}
