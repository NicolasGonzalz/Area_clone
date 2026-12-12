// Historique des exécutions (#36). Routes protégées : chaque requête ne voit que les runs de ses workflows.
import type { FastifyInstance } from "fastify";
import { db } from "../../db/client.js";
import { findRun, listRuns } from "../../runs/history.js";
import { sessionOf } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";

type ListParams = { workflowId: string };
type ListQuery = { limit?: number; before?: string };
type RunParams = { runId: string };

export function registerRunRoutes(app: FastifyInstance): void {
  app.get<{ Params: ListParams; Querystring: ListQuery }>("/workflows/:workflowId/runs",
    { schema: operationSchema("listRuns") }, async (request) => {
      // Le format date-time accepte l'an 0000, que Postgres refuse : sans ce contrôle, ce serait une erreur 500.
      const { before } = request.query;
      if (before !== undefined && Number(before.slice(0, 4)) < 1) {
        throw new ApiError(400, "invalid_request", "La date before doit être postérieure à l'an 1",
          [{ path: "querystring/before", message: "an 0001 au plus tôt" }]);
      }
      const found = await listRuns(db, sessionOf(request).userId, request.params.workflowId, request.query);
      if (!found) throw new ApiError(404, "not_found", "Workflow introuvable");
      return found;
    });

  app.get<{ Params: RunParams }>("/runs/:runId", { schema: operationSchema("getRun") }, async (request) => {
    const run = await findRun(db, sessionOf(request).userId, request.params.runId);
    if (!run) throw new ApiError(404, "not_found", "Exécution introuvable");
    return run;
  });
}
