import Fastify, { type FastifyInstance } from "fastify";
import scalar from "@scalar/fastify-api-reference";
import { openapiDocument } from "./contract.js";
import { registerErrorHandlers } from "./errors.js";
import { validatorCompiler } from "./validation.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerCatalogRoutes } from "./routes/catalog.js"; 

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: true });
  app.setValidatorCompiler(validatorCompiler);
  registerErrorHandlers(app);

  // Documentation navigable du contrat.
  await app.register(scalar, { routePrefix: "/docs", configuration: { content: openapiDocument } });

  registerHealthRoutes(app);
  registerCatalogRoutes(app);
  return app;
}