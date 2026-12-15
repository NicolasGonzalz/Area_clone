// Dead letter (ENG-RETRY) : consulter les jobs en échec définitif et les rejouer. Routes protégées : chaque requête
// ne voit que les jobs de ses workflows.
import type { FastifyInstance } from "fastify";
import { db } from "../../db/client.js";
import { listDeadLetters, replayDeadLetter } from "../../runs/dead-letters.js";
import { sessionOf } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";

type ReplayParams = { jobId: string };

export function registerDeadLetterRoutes(app: FastifyInstance): void {
  app.get("/dead-letters", { schema: operationSchema("listDeadLetters") }, async (request) =>
    listDeadLetters(db, sessionOf(request).userId));

  app.post<{ Params: ReplayParams }>("/dead-letters/:jobId/replay", { schema: operationSchema("replayDeadLetter") },
    async (request, reply) => {
      const result = await db.transaction((tx) => replayDeadLetter(tx, sessionOf(request).userId, request.params.jobId));
      if (result.status === "not_found") throw new ApiError(404, "not_found", "Aucun job en dead letter avec cet identifiant");
      if (result.status === "workflow_disabled") {
        throw new ApiError(422, "workflow_disabled", "Active le workflow avant de rejouer ce job");
      }
      return reply.code(202).send({ job_id: result.jobId, run_id: result.runId });
    });
}
