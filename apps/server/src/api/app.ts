import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import scalar from "@scalar/fastify-api-reference";
import type { Mailer } from "../mail/mailer.js";
import type { Service } from "../services/types.js";
import type { OAuthProvider } from "../connections/providers.js";
import type { GoogleClient } from "../auth/oidc.js";
import type { TokenCipher } from "../shared/token-cipher.js";
import { createAuthenticate } from "./authenticate.js";
import { openapiDocument } from "./contract.js";
import { registerErrorHandlers } from "./errors.js";
import { validatorCompiler } from "./validation.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerCatalogRoutes } from "./routes/catalog.js";
import { registerAuthRoutes, registerSessionRoutes } from "./routes/auth.js";
import { registerWorkflowRoutes } from "./routes/workflows.js";
import { registerConnectionCallbackRoute, registerConnectionRoutes } from "./routes/connections.js";
import { registerOidcRoutes } from "./routes/oidc.js";

export type AppConfig = {
  mailer: Mailer;
  webUrl: string; // adresse du front : liens envoyés par mail et seule Origin acceptée avec le cookie
  services: Service[]; // le catalogue : /about.json et validation des workflows (le registre en prod)
  oauthProviders: OAuthProvider[]; // services connectables par OAuth2 (ceux dont les identifiants sont configurés)
  tokenCipher: TokenCipher; // chiffre les jetons OAuth avant de les stocker
  google: GoogleClient | null; // login « Se connecter avec Google », null s'il n'est pas configuré
  fetch?: typeof fetch; // appels aux fournisseurs OAuth2, remplacé dans les tests
};

export async function buildApp(config: AppConfig): Promise<FastifyInstance> {
  const app = Fastify({ logger: true });
  app.setValidatorCompiler(validatorCompiler);
  registerErrorHandlers(app);
  await app.register(cookie);

  // Documentation navigable du contrat.
  await app.register(scalar, { routePrefix: "/docs", configuration: { content: openapiDocument } });

  registerHealthRoutes(app);
  registerCatalogRoutes(app, config.services);
  registerAuthRoutes(app, config);
  registerOidcRoutes(app, config);
  registerConnectionCallbackRoute(app, config);

  // Toutes les routes enregistrées dans ce bloc exigent une session : le contrôle ne peut pas être oublié.
  await app.register(async (authenticated) => {
    authenticated.addHook("onRequest", createAuthenticate(config.webUrl));
    registerSessionRoutes(authenticated);
    registerWorkflowRoutes(authenticated, config.services);
    registerConnectionRoutes(authenticated, config);
  });
  return app;
}