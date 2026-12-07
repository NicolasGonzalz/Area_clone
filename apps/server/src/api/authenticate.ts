// Contrôle de session des routes protégées (toutes sauf celles marquées `security: []` dans le contrat).
// Web : cookie `area_session`, plus contrôle de l'Origin contre le CSRF. Mobile : `Authorization: Bearer`.
import type { FastifyRequest } from "fastify";
import { db } from "../db/client.js";
import { findSessionUserId } from "../auth/sessions.js";
import { ApiError } from "./errors.js";

export const SESSION_COOKIE = "area_session";

export type AuthSession = { userId: string; token: string };

// Session de chaque requête authentifiée, lue par les routes avec `sessionOf`.
const sessionsByRequest = new WeakMap<FastifyRequest, AuthSession>();

// Le navigateur joint le cookie même aux requêtes lancées par un autre site : pour celles qui modifient,
// on exige que l'Origin soit le front. Un en-tête Bearer, lui, ne peut pas être ajouté par un autre site.
const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function bearerToken(header: string | undefined): string | undefined {
  return header?.match(/^Bearer (\S+)$/)?.[1];
}

export function createAuthenticate(webUrl: string): (request: FastifyRequest) => Promise<void> {
  const allowedOrigin = new URL(webUrl).origin;

  return async function authenticate(request) {
    const bearer = bearerToken(request.headers.authorization);
    const cookie = request.cookies[SESSION_COOKIE];
    if (bearer === undefined && cookie !== undefined && STATE_CHANGING_METHODS.has(request.method)
      && request.headers.origin !== allowedOrigin) {
      throw new ApiError(403, "invalid_origin", "Requête par cookie venant d'une origine non autorisée");
    }
    const token = bearer ?? cookie;
    if (token === undefined) throw new ApiError(401, "unauthorized", "Aucune session");
    const userId = await findSessionUserId(db, token);
    if (userId === null) throw new ApiError(401, "unauthorized", "Session inconnue, expirée ou révoquée");
    sessionsByRequest.set(request, { userId, token });
  };
}

/** La session de la requête. Plante si la route n'est pas protégée : c'est un bug, pas une erreur client. */
export function sessionOf(request: FastifyRequest): AuthSession {
  const session = sessionsByRequest.get(request);
  if (!session) throw new Error(`Route sans contrôle de session : ${request.routeOptions.url}`);
  return session;
}