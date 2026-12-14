// CRUD des workflows. Routes protégées : chaque requête ne voit que les workflows de son utilisateur.
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import type { Executor } from "../../db/executor.js";
import { workflowNodes, workflows } from "../../db/schema.js";
import { discordChannelOf, type DiscordChannelCheck } from "../../services/discord-channels.js";
import type { Service } from "../../services/types.js";
import type { TokenCipher } from "../../shared/token-cipher.js";
import { SubscribeError, subscribeTrigger, unsubscribeAll, type WebhookSetup } from "../../triggers/subscribe.js";
import { findWebhookAction, saveSubscription } from "../../triggers/webhooks.js";
import { JobError } from "../../worker/errors.js";
import { missingConnections } from "../../workflows/connections.js";
import {
  activateWorkflow, createWorkflow, deactivateWorkflow, deleteWorkflow, findTriggerError, findWorkflow, listWorkflows,
  replaceWorkflow, type TriggerError, type Workflow,
} from "../../workflows/store.js";
import type { WorkflowInput } from "../../workflows/types.js";
import { validateWorkflow } from "../../workflows/validate.js";
import { sessionOf } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError, type ErrorDetail } from "../errors.js";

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

/**
 * La forme `WorkflowSummary` du contrat, renvoyée par l'activation et la désactivation. Un workflow qu'on vient
 * d'activer ou de désactiver n'a pas d'échec de déclencheur ; un workflow déjà activé garde le sien.
 */
function summaryOf(workflow: Workflow, enabled: boolean, triggerError: TriggerError = null) {
  const { id, name, created_at, trigger } = workflow;
  return { id, name, enabled, created_at, trigger: { service: trigger.service, type: trigger.type }, trigger_error: triggerError };
}

/**
 * Les salons Discord du workflow qui ne sont pas sur le serveur de l'utilisateur (#128), un détail par nœud.
 * Appel réseau : à faire hors transaction. Discord injoignable : 502, le workflow reste désactivé.
 */
async function foreignDiscordChannels(workflow: Workflow, userId: string, check: DiscordChannelCheck): Promise<ErrorDetail[]> {
  const { condition } = workflow;
  const nodes = [
    { path: "trigger.config.channel_id", service: workflow.trigger.service, config: workflow.trigger.config },
    ...workflow.steps.map((step, index) => ({ path: `steps[${index}].config.channel_id`, ...step })),
    ...(condition?.then ?? []).map((step, index) => ({ path: `condition.then[${index}].config.channel_id`, ...step })),
    ...(condition?.else ?? []).map((step, index) => ({ path: `condition.else[${index}].config.channel_id`, ...step })),
  ];
  const issues: ErrorDetail[] = [];
  for (const node of nodes) {
    const channel = discordChannelOf(node.service, node.config);
    if (channel === undefined) continue;
    try {
      await check(userId, channel);
    } catch (error) {
      if (!(error instanceof JobError)) throw error; // erreur de la base : 500, pas une panne de Discord
      // Discord pas connecté : c'est la vérification des connexions qui répond (service_not_connected).
      if (error instanceof JobError && error.code === "discord_not_connected") continue;
      const message = error instanceof JobError ? CHANNEL_REFUSALS[error.code] : undefined;
      if (error instanceof JobError && error.code === "discord_not_configured") {
        throw new ApiError(502, "service_unavailable", "Le bot Discord n'est pas configuré sur ce serveur (DISCORD_BOT_TOKEN)");
      }
      if (!message) throw new ApiError(502, "service_unavailable", "Discord ne répond pas : réessaie dans un instant");
      issues.push({ path: node.path, message });
    }
  }
  return issues;
}

/** Refus de la vérification des salons, traduits pour la réponse 422 (les autres codes sont des pannes : 502). */
const CHANNEL_REFUSALS: Record<string, string> = {
  discord_channel_not_owned: "Ce salon n'est pas sur le serveur Discord connecté à ton compte",
  discord_channel_not_found: "Salon introuvable, ou le bot n'y a pas accès",
  discord_forbidden: "Le bot n'a pas accès à ce salon",
  discord_invalid_channel: "Identifiant de salon invalide",
};

export type WorkflowRouteOptions = {
  /** Vérification « ce salon Discord est sur le serveur de l'utilisateur », faite à l'activation. */
  discordChannel: DiscordChannelCheck;
  /** Création et suppression des webhooks des déclencheurs, avec le jeton de l'utilisateur. */
  webhooks: WebhookSetup;
  /** Chiffre le secret des webhooks en base. */
  tokenCipher: TokenCipher;
};

export function registerWorkflowRoutes(app: FastifyInstance, services: Service[], options: WorkflowRouteOptions): void {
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

    // Les salons Discord sont vérifiés chez Discord avant la transaction : aucun verrou n'est gardé pendant l'appel.
    // Un workflow modifié entre les deux reste couvert : le worker refait la vérification avant chaque appel.
    const current = await findWorkflow(db, userId, workflowId);
    if (!current) throw new ApiError(404, "not_found", "Workflow introuvable");
    if (!current.enabled) {
      const foreign = await foreignDiscordChannels(current, userId, options.discordChannel);
      if (foreign.length > 0) throw new ApiError(422, "workflow_invalid", "Le workflow vise un salon Discord qui n'est pas le tien", foreign);
    }

    // Déclencheur webhook : le webhook est créé chez le service avant la transaction (appel réseau), puis
    // enregistré avec l'activation. Si l'activation échoue ensuite, il est supprimé chez le service.
    let subscription: { nodeId: string; created: { externalId: string; secret: string } } | null = null;
    if (!current.enabled && findWebhookAction(services, current.trigger.service, current.trigger.type)) {
      assertValid(current, services); // avant tout appel au service
      const missing = await missingConnections(db, userId, current, services);
      if (missing.length > 0) throw new ApiError(422, "service_not_connected", "Des services sont à connecter", missing);
      const nodeId = await triggerNodeId(workflowId);
      subscription = { nodeId, created: await subscribe(options.webhooks, userId, nodeId, current.trigger) };
    }
    const undoSubscription = async () => {
      if (!subscription) return;
      await unsubscribeAll(options.webhooks, userId, [{
        nodeId: subscription.nodeId, service: current.trigger.service, type: current.trigger.type,
        config: current.trigger.config, externalId: subscription.created.externalId,
      }], (message) => request.log.warn(message));
    };

    let result: { summary: ReturnType<typeof summaryOf>; usedSubscription: boolean };
    try {
      result = await db.transaction(async (tx) => {
        const workflow = await lockWorkflow(tx, userId, workflowId);
        // Activé entre-temps (double clic) : le webhook créé ici est en trop.
        if (workflow.enabled) {
          return { summary: summaryOf(workflow, true, await findTriggerError(tx, workflowId)), usedSubscription: false };
        }

        // Le catalogue a pu changer depuis l'enregistrement (service retiré, paramètre renommé).
        assertValid(workflow, services);
        const missing = await missingConnections(tx, userId, workflow, services);
        if (missing.length > 0) throw new ApiError(422, "service_not_connected", "Des services sont à connecter", missing);

        const webhook = findWebhookAction(services, workflow.trigger.service, workflow.trigger.type);
        if (!webhook) {
          await activateWorkflow(tx, workflowId);
          return { summary: summaryOf(workflow, true), usedSubscription: false };
        }
        // Modifié entre la création du webhook et ce verrou : le webhook vise peut-être un autre dépôt.
        if (!subscription || JSON.stringify(workflow.trigger) !== JSON.stringify(current.trigger)) {
          throw new ApiError(422, "workflow_changed", "Le workflow a changé pendant l'activation : réessaie");
        }
        await saveSubscription(tx, subscription.nodeId, workflow.trigger.service, subscription.created, options.tokenCipher);
        await activateWorkflow(tx, workflowId, "webhook");
        return { summary: summaryOf(workflow, true), usedSubscription: true };
      });
    } catch (error) {
      await undoSubscription();
      throw error;
    }
    if (!result.usedSubscription) await undoSubscription();
    return result.summary;
  });

  app.post<{ Params: WorkflowParams }>("/workflows/:workflowId/disable", { schema: operationSchema("disableWorkflow") }, async (request) => {
    const { userId } = sessionOf(request);
    const { workflowId } = request.params;
    const { summary, removed } = await db.transaction(async (tx) => {
      const workflow = await lockWorkflow(tx, userId, workflowId);
      const removedNow = workflow.enabled ? await deactivateWorkflow(tx, workflowId) : [];
      return { summary: summaryOf(workflow, false), removed: removedNow };
    });
    // Après la transaction : le workflow est déjà désactivé, même si le service ne répond pas.
    await unsubscribeAll(options.webhooks, userId, removed, (message) => request.log.warn(message));
    return summary;
  });
}

/** L'id du nœud déclencheur : c'est lui qui porte le webhook (et son adresse /webhooks/{service}/{nodeId}). */
async function triggerNodeId(workflowId: string): Promise<string> {
  const [trigger] = await db.select({ id: workflowNodes.id }).from(workflowNodes)
    .where(and(eq(workflowNodes.workflowId, workflowId), eq(workflowNodes.kind, "trigger")));
  // Supprimé entre-temps : comme un workflow introuvable.
  if (!trigger) throw new ApiError(404, "not_found", "Workflow introuvable");
  return trigger.id;
}

/** Création du webhook, avec les échecs traduits pour le client. */
async function subscribe(setup: WebhookSetup, userId: string, nodeId: string, trigger: Workflow["trigger"]) {
  try {
    return await subscribeTrigger(setup, userId, nodeId, trigger);
  } catch (error) {
    if (!(error instanceof SubscribeError)) throw error;
    if (error.code === "no_public_url") {
      throw new ApiError(422, "trigger_not_supported",
        "Ce déclencheur a besoin d'une adresse publique du serveur (PUBLIC_API_URL), absente de cette installation");
    }
    const detail = SUBSCRIBE_REFUSALS[error.code] ?? "Le service n'a pas pu créer le webhook";
    throw new ApiError(502, "webhook_failed", detail, [{ path: "trigger.config", message: detail }]);
  }
}

/** Échecs de création du webhook, traduits (les codes viennent des services). */
const SUBSCRIBE_REFUSALS: Record<string, string> = {
  github_not_found: "Dépôt introuvable, ou tu n'en es pas administrateur (il faut l'être pour y créer un webhook)",
  github_forbidden: "GitHub refuse : il faut être administrateur du dépôt pour y créer un webhook",
  github_unauthorized: "La connexion GitHub n'est plus valide : reconnecte GitHub",
  github_rejected: "GitHub refuse de créer le webhook (il existe peut-être déjà sur ce dépôt)",
  github_rate_limited: "GitHub limite les appels pour le moment : réessaie dans quelques minutes",
  credentials_unreadable: "La connexion au service est illisible : reconnecte le service",
};
