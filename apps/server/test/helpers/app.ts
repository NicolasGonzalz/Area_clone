// L'api des tests : même app que la prod, avec un mailer de test au lieu du SMTP.
import type { FastifyInstance } from "fastify";
import { buildApp, type AppConfig } from "../../src/api/app.js";
import { services } from "../../src/services/registry.js";

export const TEST_WEB_URL = "http://localhost:8081";

// Par défaut, un envoi de mail fait échouer le test : il n'était pas prévu.
const noMailExpected: AppConfig["mailer"] = async () => {
  throw new Error("Aucun mail attendu dans ce test");
};

/** Par défaut : aucun mail attendu, et le vrai registre des services. Un test remplace ce dont il a besoin. */
export function buildTestApp(overrides: Partial<AppConfig> = {}): Promise<FastifyInstance> {
  return buildApp({ mailer: noMailExpected, webUrl: TEST_WEB_URL, services, ...overrides });
}
