// Abonnements webhook des déclencheurs (doc/adr/0003-webhooks-recus-par-api.md) : créés chez le service à
// l'activation, supprimés à la désactivation, relus à chaque envoi reçu pour vérifier sa signature.
//
// Le secret partagé avec le service est chiffré en base comme les jetons OAuth (SEC-CRYPTO) : quelqu'un qui lit la
// base ne peut pas fabriquer un envoi accepté par la route.
import { and, eq, inArray } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { webhookSubscriptions, workflowNodes, workflows } from "../db/schema.js";
import type { Service, WebhookAction } from "../services/types.js";
import type { TokenCipher } from "../shared/token-cipher.js";

/** Adresse publique de l'api (vue depuis Internet), ou null : sans elle, un déclencheur webhook ne s'active pas. */
export function publicApiUrlFromEnv(): string | null {
  const value = process.env.PUBLIC_API_URL?.trim();
  if (!value) return null;
  const url = new URL(value); // lève sur une adresse mal écrite : erreur de configuration, au démarrage
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("PUBLIC_API_URL doit être une adresse http(s)");
  return value.replace(/\/+$/, "");
}

/** L'adresse que le service appellera pour ce nœud, déclarée dans le contrat (POST /webhooks/{service}/{nodeId}). */
export function webhookCallbackUrl(publicApiUrl: string, service: string, nodeId: string): string {
  return `${publicApiUrl}/webhooks/${service}/${nodeId}`;
}

/** Le déclencheur webhook d'un nœud dans le catalogue, ou undefined. */
export function findWebhookAction(services: readonly Service[], service: string | null, type: string | null):
  WebhookAction | undefined {
  const action = services.find((candidate) => candidate.id === service)?.actions.find((candidate) => candidate.type === type);
  return action?.mode === "webhook" ? action : undefined;
}

/** Enregistre l'abonnement créé chez le service. À appeler dans la transaction qui active le workflow. */
export async function saveSubscription(executor: Executor, nodeId: string, service: string,
  created: { externalId: string; secret: string }, cipher: TokenCipher): Promise<void> {
  await executor.insert(webhookSubscriptions).values({
    nodeId, service, externalId: created.externalId, secret: cipher.encrypt(created.secret),
  });
}

export type RemovedSubscription = { nodeId: string; service: string; type: string; config: unknown; externalId: string };

/**
 * Supprime les abonnements des nœuds d'un workflow et les renvoie : l'appelant les supprime ensuite chez le service,
 * après la transaction (appel réseau). À appeler dans la transaction qui désactive le workflow.
 */
export async function removeSubscriptions(executor: Executor, workflowId: string): Promise<RemovedSubscription[]> {
  const nodes = executor.select({ id: workflowNodes.id }).from(workflowNodes).where(eq(workflowNodes.workflowId, workflowId));
  const removed = await executor.delete(webhookSubscriptions).where(inArray(webhookSubscriptions.nodeId, nodes))
    .returning({ nodeId: webhookSubscriptions.nodeId, service: webhookSubscriptions.service, externalId: webhookSubscriptions.externalId });
  if (removed.length === 0) return [];
  const configs = await executor.select({ id: workflowNodes.id, type: workflowNodes.type, config: workflowNodes.config })
    .from(workflowNodes).where(inArray(workflowNodes.id, removed.map((row) => row.nodeId)));
  return removed.map((row) => {
    const node = configs.find((candidate) => candidate.id === row.nodeId)!;
    return { ...row, type: node.type ?? "", config: node.config };
  });
}

export type ActiveSubscription = {
  workflowId: string; userId: string; service: string; type: string | null; config: unknown; secret: string;
};

/**
 * L'abonnement d'un nœud déclencheur, secret déchiffré, ou null s'il n'existe pas, n'est pas de ce service, ou si
 * son workflow est désactivé : un envoi reçu après la désactivation est refusé (404), rien n'est écrit.
 * Lève UnreadableSecretError si le secret ne se déchiffre plus.
 */
export async function findActiveSubscription(executor: Executor, service: string, nodeId: string,
  cipher: TokenCipher): Promise<ActiveSubscription | null> {
  const [row] = await executor.select({
    workflowId: workflows.id, userId: workflows.userId, service: webhookSubscriptions.service,
    type: workflowNodes.type, config: workflowNodes.config, secret: webhookSubscriptions.secret,
  })
    .from(webhookSubscriptions)
    .innerJoin(workflowNodes, eq(workflowNodes.id, webhookSubscriptions.nodeId))
    .innerJoin(workflows, eq(workflows.id, workflowNodes.workflowId))
    .where(and(
      eq(webhookSubscriptions.nodeId, nodeId), eq(webhookSubscriptions.service, service),
      eq(workflowNodes.kind, "trigger"), eq(workflows.enabled, true),
    ));
  if (!row) return null;
  try {
    return { ...row, secret: cipher.decrypt(row.secret) };
  } catch {
    throw new UnreadableSecretError(); // jamais le détail du chiffrement
  }
}

/** Le secret d'un abonnement ne se déchiffre plus (clé retirée de TOKEN_ENCRYPTION_OLD_KEYS, valeur modifiée). */
export class UnreadableSecretError extends Error {}
