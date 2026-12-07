// L'api des tests : même app que la prod, avec un mailer de test au lieu du SMTP.
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/api/app.js";
import type { Mailer } from "../../src/mail/mailer.js";

export const TEST_WEB_URL = "http://localhost:8081";

// Par défaut, un envoi de mail fait échouer le test : il n'était pas prévu.
const noMailExpected: Mailer = async () => {
  throw new Error("Aucun mail attendu dans ce test");
};

export function buildTestApp(mailer: Mailer = noMailExpected): Promise<FastifyInstance> {
  return buildApp({ mailer, webUrl: TEST_WEB_URL });
}
