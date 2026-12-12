// Connexions des utilisateurs à leurs services OAuth2 (#25). Les jetons ne sortent jamais d'ici vers le client.
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { serviceConnections, workflowNodes, workflows } from "../db/schema.js";
import type { RemovedSubscription } from "../triggers/webhooks.js";
import { deactivateWorkflow } from "../workflows/store.js";

/** La forme `Connection` du contrat : jamais les jetons. */
export type Connection = { service: string; status: "active" | "revoked"; scopes: string[]; created_at: string };

export async function listConnections(executor: Executor, userId: string): Promise<Connection[]> {
  const rows = await executor
    .select({
      service: serviceConnections.service, status: serviceConnections.status,
      scopes: serviceConnections.scopes, createdAt: serviceConnections.createdAt,
    })
    .from(serviceConnections)
    .where(eq(serviceConnections.userId, userId))
    .orderBy(asc(serviceConnections.service));
  return rows.map(({ createdAt, ...row }) => ({ ...row, created_at: createdAt.toISOString() }));
}

/**
 * Supprime la connexion, puis désactive les workflows activés de cet utilisateur qui utilisent ce service.
 * Renvoie les abonnements webhook retirés (à supprimer ensuite chez le service), ou null si ce service n'était
 * pas connecté. À appeler dans une transaction.
 */
export async function deleteConnection(executor: Executor, userId: string, service: string):
  Promise<RemovedSubscription[] | null> {
  // Supprimer en premier : si une activation lit cette connexion au même moment (FOR SHARE, voir
  // workflows/connections.ts), on attend qu'elle se termine, puis on voit son workflow activé juste en dessous.
  const deleted = await executor.delete(serviceConnections)
    .where(and(eq(serviceConnections.userId, userId), eq(serviceConnections.service, service)))
    .returning({ id: serviceConnections.id });
  if (deleted.length === 0) return null;

  const usingService = executor.select({ id: workflowNodes.workflowId }).from(workflowNodes)
    .where(eq(workflowNodes.service, service));
  const enabled = await executor.select({ id: workflows.id }).from(workflows)
    .where(and(eq(workflows.userId, userId), eq(workflows.enabled, true), inArray(workflows.id, usingService)))
    .orderBy(asc(workflows.id))
    .for("update");
  const removed: RemovedSubscription[] = [];
  for (const { id } of enabled) removed.push(...await deactivateWorkflow(executor, id));
  return removed;
}
