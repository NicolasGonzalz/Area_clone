// Enregistrement d'une occurrence détectée par un déclencheur : une occurrence = un seul job.
// Utilisé par le polling du worker et par la route webhook de l'api (même règle, même code).
//
// La dédup repose sur la base, pas sur le code : `trigger_events` a un UNIQUE (node_id, external_id).
// Si deux polls (ou un poll et un renvoi du service) voient la même occurrence en même temps,
// un seul INSERT passe, et seul celui-là crée le job. Prouvé dans poc/persistence (0 doublon).
import { jobs, triggerEvents } from "../db/schema.js";
import type { Executor } from "../db/executor.js";
import type { Occurrence } from "../services/types.js";

export type OccurrenceTarget = {
  /** Nœud déclencheur qui a détecté l'occurrence. */
  nodeId: string;
  /** Workflow de ce nœud : le job est créé pour lui. */
  workflowId: string;
};

/**
 * Enregistre une occurrence et crée son job, ou ne fait rien si elle est déjà connue.
 * Renvoie l'id du job créé, ou null pour une occurrence déjà enregistrée (ce n'est pas une erreur).
 *
 * Les deux INSERT sont dans une même transaction : jamais d'événement sans job, ni l'inverse.
 * Appelée avec une transaction ouverte (le polling, qui met à jour son curseur au même moment),
 * elle s'y inscrit via un SAVEPOINT : tout est validé ou annulé avec la transaction de l'appelant.
 */
export async function recordOccurrence(
  executor: Executor,
  target: OccurrenceTarget,
  occurrence: Occurrence,
): Promise<string | null> {
  return executor.transaction(async (tx) => {
    const inserted = await tx
      .insert(triggerEvents)
      .values({ nodeId: target.nodeId, externalId: occurrence.externalId })
      .onConflictDoNothing({ target: [triggerEvents.nodeId, triggerEvents.externalId] })
      .returning({ id: triggerEvents.id });

    const event = inserted[0];
    if (!event) return null; // déjà vue : un autre poll ou un renvoi l'a enregistrée avant

    const [job] = await tx
      .insert(jobs)
      .values({ workflowId: target.workflowId, eventId: event.id, payload: occurrence.output })
      .returning({ id: jobs.id });
    return job!.id;
  });
}
