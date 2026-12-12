// Connexions des services OAuth2 (#25). Routes protégées : chaque utilisateur ne voit que ses propres connexions.
import type { FastifyInstance } from "fastify";
import { db } from "../../db/client.js";
import { deleteConnection, listConnections } from "../../connections/store.js";
import { sessionOf } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";

export function registerConnectionRoutes(app: FastifyInstance): void {
  app.get("/connections", { schema: operationSchema("listConnections") }, async (request) =>
    listConnections(db, sessionOf(request).userId));

  app.delete<{ Params: { service: string } }>("/connections/:service", { schema: operationSchema("deleteConnection") },
    async (request, reply) => {
      const { userId } = sessionOf(request);
      const deleted = await db.transaction((tx) => deleteConnection(tx, userId, request.params.service));
      if (!deleted) throw new ApiError(404, "not_found", "Ce service n'est pas connecté");
      return reply.code(204).send();
    });
}
