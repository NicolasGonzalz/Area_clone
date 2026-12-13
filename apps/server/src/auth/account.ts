// Suppression d'un compte (DELETE /me) : promise par la politique de confidentialité (« à la suppression du compte,
// [les données] sont effacées et les accès aux services connectés sont révoqués »).
//
// La base fait le gros du travail : supprimer la ligne `users` supprime en cascade workflows, nœuds, jobs, runs,
// connexions (jetons chiffrés compris), sessions et liens en attente. Ce qui vit HORS de la base, les webhooks créés
// chez GitHub, doit être retiré à part : leurs abonnements sont renvoyés à l'appelant, qui les supprime chez le
// service après la transaction (appel réseau), avec les jetons lus AVANT la suppression.
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { users, webhookSubscriptions, workflowNodes, workflows } from "../db/schema.js";
import type { RemovedSubscription } from "../triggers/webhooks.js";
import { deactivateWorkflow } from "../workflows/store.js";

/** Les services dont l'utilisateur a des webhooks : leurs jetons sont à lire avant de supprimer le compte. */
export async function servicesWithWebhooks(executor: Executor, userId: string): Promise<string[]> {
  const rows = await executor.selectDistinct({ service: webhookSubscriptions.service }).from(webhookSubscriptions)
    .innerJoin(workflowNodes, eq(workflowNodes.id, webhookSubscriptions.nodeId))
    .innerJoin(workflows, eq(workflows.id, workflowNodes.workflowId))
    .where(eq(workflows.userId, userId));
  return rows.map((row) => row.service);
}

/**
 * Désactive les workflows de l'utilisateur (abonnements webhook retirés de la base, jobs en attente annulés), puis
 * supprime le compte. Renvoie les abonnements retirés, ou null si le compte n'existe plus (déjà supprimé par une
 * requête simultanée). À appeler dans une transaction.
 */
export async function deleteAccount(executor: Executor, userId: string): Promise<RemovedSubscription[] | null> {
  // Verrou sur le compte : deux suppressions simultanées ne désactivent pas deux fois les mêmes workflows.
  const [user] = await executor.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
  if (!user) return null;

  const enabled = await executor.select({ id: workflows.id }).from(workflows)
    .where(and(eq(workflows.userId, userId), eq(workflows.enabled, true)))
    .orderBy(asc(workflows.id))
    .for("update");
  const removed: RemovedSubscription[] = [];
  for (const { id } of enabled) removed.push(...await deactivateWorkflow(executor, id));

  // Un abonnement d'un workflow désactivé ne devrait pas exister ; s'il en reste un, il est retiré aussi.
  const userNodes = executor.select({ id: workflowNodes.id }).from(workflowNodes)
    .innerJoin(workflows, eq(workflows.id, workflowNodes.workflowId)).where(eq(workflows.userId, userId));
  const leftover = await executor.select({
    nodeId: webhookSubscriptions.nodeId, service: webhookSubscriptions.service, externalId: webhookSubscriptions.externalId,
    type: workflowNodes.type, config: workflowNodes.config,
  }).from(webhookSubscriptions).innerJoin(workflowNodes, eq(workflowNodes.id, webhookSubscriptions.nodeId))
    .where(inArray(webhookSubscriptions.nodeId, userNodes));
  removed.push(...leftover.map((row) => ({ ...row, type: row.type ?? "" })));

  await executor.delete(users).where(eq(users.id, userId));
  return removed;
}
