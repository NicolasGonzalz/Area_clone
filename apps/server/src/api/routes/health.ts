import type { FastifyInstance } from "fastify";
import { contractVersion, operationSchema } from "../contract.js";

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get("/health", { schema: operationSchema("getHealth") }, async () => ({ status: "ok", version: contractVersion }));
}
