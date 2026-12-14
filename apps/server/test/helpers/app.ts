// L'api des tests : même app que la prod, avec un mailer de test au lieu du SMTP.
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { buildApp, type AppConfig } from "../../src/api/app.js";
import type { AuthRateLimits } from "../../src/api/rate-limits.js";
import { services } from "../../src/services/registry.js";
import { createTokenCipher } from "../../src/shared/token-cipher.js";

export const TEST_WEB_URL = "http://localhost:8081";

// Par défaut, un envoi de mail fait échouer le test : il n'était pas prévu.
const noMailExpected: AppConfig["mailer"] = async () => {
  throw new Error("Aucun mail attendu dans ce test");
};

// Par défaut, un appel à un fournisseur OAuth2 fait échouer le test : jamais de réseau dans les tests.
const noFetchExpected: typeof fetch = async () => {
  throw new Error("Aucun appel réseau attendu dans ce test");
};

// Par défaut, une vérification de salon Discord fait échouer le test : elle appellerait Discord.
const noDiscordCheckExpected: AppConfig["discordChannel"] = async () => {
  throw new Error("Aucune vérification de salon Discord attendue dans ce test");
};

// Par défaut, pas de limite de débit en pratique : un fichier de tests se connecte bien plus de 10 fois par minute.
// test/rate-limits.test.ts vérifie les vraies limites (AUTH_RATE_LIMITS).
const unlimited = { max: 1_000_000, timeWindow: 60_000 };
const noRateLimits: AuthRateLimits = { login: unlimited, token: unlimited, register: unlimited, resend: unlimited };

/**
 * Par défaut : aucun mail attendu, le vrai registre des services, aucun fournisseur OAuth2 ni login Google, une clé
 * de chiffrement neuve et aucun appel réseau. Un test remplace ce dont il a besoin.
 */
export function buildTestApp(overrides: Partial<AppConfig> = {}): Promise<FastifyInstance> {
  return buildApp({
    mailer: noMailExpected, webUrl: TEST_WEB_URL, services, oauthProviders: [], google: null,
    tokenCipher: createTokenCipher({ id: "test", key: randomBytes(32) }), fetch: noFetchExpected,
    discordChannel: noDiscordCheckExpected, authRateLimits: noRateLimits, ...overrides,
  });
}
