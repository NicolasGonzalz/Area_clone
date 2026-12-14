// Limites de débit des routes publiques sensibles, par adresse IP : deviner un mot de passe en boucle
// (/auth/login, /auth/token), créer des comptes et envoyer des mails en masse (/auth/register,
// /auth/resend-verification).
// Au-delà : 429 `too_many_requests` avec l'en-tête Retry-After (secondes avant de réessayer).
import type { FastifyInstance } from "fastify";
import rateLimit from "@fastify/rate-limit";
import { ApiError } from "./errors.js";

/** `max` requêtes par fenêtre de `timeWindow` millisecondes. */
export type RateLimit = { max: number; timeWindow: number };
export type AuthRateLimits = { login: RateLimit; token: RateLimit; register: RateLimit; resend: RateLimit };

const MINUTE = 60_000;

/** Les limites de production. Si elles changent, mettre à jour leur description dans openapi.yaml (un test le vérifie). */
export const AUTH_RATE_LIMITS: AuthRateLimits = {
  login: { max: 10, timeWindow: MINUTE },
  token: { max: 10, timeWindow: MINUTE },
  register: { max: 5, timeWindow: 15 * MINUTE },
  resend: { max: 5, timeWindow: 15 * MINUTE },
};

export async function registerRateLimit(app: FastifyInstance): Promise<void> {
  await app.register(rateLimit, {
    global: false, // seulement les routes qui le demandent, avec `config: { rateLimit }`
    // Erreur au format du contrat. Le plugin a déjà posé Retry-After avant de la lever.
    errorResponseBuilder: (_request, context) =>
      new ApiError(429, "too_many_requests", `Trop de tentatives : réessaie dans ${Math.ceil(context.ttl / 1000)} s`),
  });
}
