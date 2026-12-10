// Toutes les erreurs sortent au format Error du contrat : { error, message, details? }.
import type { FastifyError, FastifyInstance } from "fastify";

// Erreurs levées par Fastify avant nos routes, traduites en codes du contrat.
const FASTIFY_CLIENT_ERRORS: Record<string, { status: number; error: string }> = {
  FST_ERR_CTP_INVALID_JSON_BODY: { status: 400, error: "invalid_request" },
  FST_ERR_CTP_EMPTY_JSON_BODY: { status: 400, error: "invalid_request" },
  FST_ERR_CTP_BODY_TOO_LARGE: { status: 413, error: "payload_too_large" },
  FST_ERR_CTP_INVALID_MEDIA_TYPE: { status: 415, error: "unsupported_media_type" },
};

export type ErrorDetail = { path: string; message: string };

/** Erreur prévue, renvoyée telle quelle au client (ex. 409 `email_taken`), avec le détail si besoin. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: ErrorDetail[]) {
    super(message);
  }
}

export function registerErrorHandlers(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
      if (error instanceof ApiError) {
        return reply.code(error.status).send({ error: error.code, message: error.message, details: error.details });
    }
    if (error.validation) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "La requête ne respecte pas le contrat",
        details: error.validation.map((issue) => ({
          path: `${error.validationContext}${issue.instancePath}`,
          message: issue.message ?? "invalide",
        })),
      });
    }
    const known = FASTIFY_CLIENT_ERRORS[error.code];
    if (known) {
      return reply.code(known.status).send({ error: known.error, message: error.message });
    }
    // Tout le reste est un bug : on le journalise et on ne renvoie aucun détail interne.
    request.log.error(error);
    return reply.code(500).send({ error: "internal_error", message: "Erreur interne" });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: "not_found", message: "Route inconnue" }),
  );
}