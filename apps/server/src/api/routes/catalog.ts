import type { FastifyInstance } from "fastify";
import { operationSchema } from "../contract.js";
import { buildCatalog } from "../../services/catalog.js";
import type { Service } from "../../services/types.js";


export function registerCatalogRoutes(app: FastifyInstance, services: Service[]): void {
  // Le registre ne change pas pendant que le serveur tourne : on construit la réponse une seule fois.
  const catalog = buildCatalog(services);
  app.get("/about.json", { schema: operationSchema("getCatalog") }, async () => catalog);
}