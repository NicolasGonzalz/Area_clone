// CRUD des workflows. Routes protégées : chaque requête ne voit que les workflows de son utilisateur.
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import type { Executor } from "../../db/executor.js";
import { workflows } from "../../db/schema.js";
import type { Service } from "../../services/types.js";
import {
  createWorkflow, deleteWorkflow, findWorkflow, listWorkflows, replaceWorkflow, type Workflow,
} from "../../workflows/store.js";
import type { WorkflowInput } from "../../workflows/types.js";
import { validateWorkflow } from "../../workflows/validate.js";
import { sessionOf } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";

type WorkflowParams = { workflowId: string };

function assertValid(input: WorkflowInput, services: Service[]): void {
  const issues = validateWorkflow(input, services);
  if (issues.length > 0) throw new ApiError(422, "workflow_invalid", "Le workflow est invalide", issues);
}

/**
 * Le workflow à modifier ou supprimer, verrouillé jusqu'à la fin de la transaction : une activation
 * lancée en même temps attend, au lieu de voir un workflow à moitié modifié.
 */
async function lockEditableWorkflow(executor: Executor, userId: string, workflowId: string): Promise<Workflow> {
  const [locked] = await executor.select({ id: workflows.id }).from(workflows)
    .where(and(eq(workflows.id, workflowId), eq(workflows.userId, userId))).for("update");
  const workflow = locked && await findWorkflow(executor, userId, workflowId);
  if (!workflow) throw new ApiError(404, "not_found", "Workflow introuvable");
  // Un workflow actif a un webhook ou un curseur chez le service : il faut d'abord le désactiver.
  if (workflow.enabled) throw new ApiError(422, "workflow_enabled", "Désactive le workflow avant de le modifier ou de le supprimer");
  return workflow;
}

export function registerWorkflowRoutes(app: FastifyInstance, services: Service[]): void {
  app.get("/workflows", { schema: operationSchema("listWorkflows") }, async (request) =>
    listWorkflows(db, sessionOf(request).userId));

  app.post<{ Body: WorkflowInput }>("/workflows", { schema: operationSchema("createWorkflow") }, async (request, reply) => {
    assertValid(request.body, services);
    const workflow = await db.transaction((tx) => createWorkflow(tx, sessionOf(request).userId, request.body));
    return reply.code(201).send(workflow);
  });

  app.get<{ Params: WorkflowParams }>("/workflows/:workflowId", { schema: operationSchema("getWorkflow") }, async (request) => {
    const workflow = await findWorkflow(db, sessionOf(request).userId, request.params.workflowId);
    if (!workflow) throw new ApiError(404, "not_found", "Workflow introuvable");
    return workflow;
  });

  app.put<{ Params: WorkflowParams; Body: WorkflowInput }>("/workflows/:workflowId",
    { schema: operationSchema("updateWorkflow") }, async (request) => {
      const { userId } = sessionOf(request);
      const { workflowId } = request.params;
      return db.transaction(async (tx) => {
        const current = await lockEditableWorkflow(tx, userId, workflowId);
        // Le curseur et les événements appartiennent au déclencheur : en changer, c'est un autre workflow.
        if (current.trigger.service !== request.body.trigger.service || current.trigger.type !== request.body.trigger.type) {
          throw new ApiError(422, "trigger_changed", "Le service ou le type du déclencheur ne change pas : crée un nouveau workflow");
        }
        assertValid(request.body, services);
        await replaceWorkflow(tx, workflowId, request.body);
        return (await findWorkflow(tx, userId, workflowId))!;
      });
    });

  app.delete<{ Params: WorkflowParams }>("/workflows/:workflowId", { schema: operationSchema("deleteWorkflow") }, async (request, reply) => {
    const { userId } = sessionOf(request);
    await db.transaction(async (tx) => {
      await lockEditableWorkflow(tx, userId, request.params.workflowId);
      await deleteWorkflow(tx, request.params.workflowId);
    });
    return reply.code(204).send();
  });
}