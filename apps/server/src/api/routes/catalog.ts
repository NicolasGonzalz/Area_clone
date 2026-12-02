import type { FastifyInstance } from "fastify";
import { operationSchema } from "../contract.js";
import { buildCatalog } from "../../services/catalog.js";
import { services } from "../../services/registry.js";

export function registerCatalogRoutes(app: FastifyInstance): void {
  // Le registre ne change pas pendant que le serveur tourne : on construit la réponse une seule fois.
  const catalog = buildCatalog(services);
  app.get("/about.json", { schema: operationSchema("getCatalog") }, async () => catalog);
}