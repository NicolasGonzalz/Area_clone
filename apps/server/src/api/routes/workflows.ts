// CRUD des workflows. Routes protégées : chaque requête ne voit que les workflows de son utilisateur.
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import type { Executor } from "../../db/executor.js";
import { workflows } from "../../db/schema.js";
import type { Service } from "../../services/types.js";
import { missingConnections } from "../../workflows/connections.js";
import {
  activateWorkflow, createWorkflow, deactivateWorkflow, deleteWorkflow, findWorkflow, listWorkflows, replaceWorkflow,
  type Workflow,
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
 * Le workflow de cet utilisateur, verrouillé jusqu'à la fin de la transaction : une modification et une
 * activation lancées en même temps s'attendent, au lieu de voir un workflow à moitié modifié.
 */
async function lockWorkflow(executor: Executor, userId: string, workflowId: string): Promise<Workflow> {
  const [locked] = await executor.select({ id: workflows.id }).from(workflows)
    .where(and(eq(workflows.id, workflowId), eq(workflows.userId, userId))).for("update");
  const workflow = locked && await findWorkflow(executor, userId, workflowId);
  if (!workflow) throw new ApiError(404, "not_found", "Workflow introuvable");
  return workflow;
}

/** Comme lockWorkflow, pour modifier ou supprimer : refusé tant que le workflow est activé. */
async function lockEditableWorkflow(executor: Executor, userId: string, workflowId: string): Promise<Workflow> {
  const workflow = await lockWorkflow(executor, userId, workflowId);
  // Un workflow actif a un webhook ou un curseur chez le service : il faut d'abord le désactiver.
  if (workflow.enabled) throw new ApiError(422, "workflow_enabled", "Désactive le workflow avant de le modifier ou de le supprimer");
  return workflow;
}

/** La forme `WorkflowSummary` du contrat, renvoyée par l'activation et la désactivation. */
function summaryOf(workflow: Workflow, enabled: boolean) {
  const { id, name, created_at, trigger } = workflow;
  return { id, name, enabled, created_at, trigger: { service: trigger.service, type: trigger.type } };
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

  // Activer et désactiver sont idempotents : un double clic ne renvoie pas d'erreur.
  app.post<{ Params: WorkflowParams }>("/workflows/:workflowId/enable", { schema: operationSchema("enableWorkflow") }, async (request) => {
    const { userId } = sessionOf(request);
    const { workflowId } = request.params;
    return db.transaction(async (tx) => {
      const workflow = await lockWorkflow(tx, userId, workflowId);
      if (workflow.enabled) return summaryOf(workflow, true);

      // Le catalogue a pu changer depuis l'enregistrement (service retiré, paramètre renommé).
      assertValid(workflow, services);
      const missing = await missingConnections(tx, userId, workflow, services);
      if (missing.length > 0) throw new ApiError(422, "service_not_connected", "Des services sont à connecter", missing);
      const trigger = services.find((service) => service.id === workflow.trigger.service)!
        .actions.find((action) => action.type === workflow.trigger.type)!;
      // L'abonnement chez le service a besoin du jeton de l'utilisateur : il arrive avec les connexions OAuth2.
      if (trigger.mode === "webhook") {
        throw new ApiError(422, "trigger_not_supported", "Ce déclencheur ne peut pas encore être activé");
      }
      await activateWorkflow(tx, workflowId);
      return summaryOf(workflow, true);
    });
  });

  app.post<{ Params: WorkflowParams }>("/workflows/:workflowId/disable", { schema: operationSchema("disableWorkflow") }, async (request) => {
    const { userId } = sessionOf(request);
    const { workflowId } = request.params;
    return db.transaction(async (tx) => {
      const workflow = await lockWorkflow(tx, userId, workflowId);
      if (workflow.enabled) await deactivateWorkflow(tx, workflowId);
      return summaryOf(workflow, false);
    });
  });
}
