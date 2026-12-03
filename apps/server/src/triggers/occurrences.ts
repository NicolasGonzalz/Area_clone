// Enregistrement d'une occurrence détectée par un déclencheur : une occurrence = un seul job.
// Utilisé par le polling du worker et par la route webhook de l'api (même règle, même code).
//
// La dédup repose sur la base, pas sur le code : `trigger_events` a un UNIQUE (node_id, external_id).
// Si deux polls (ou un poll et un renvoi du service) voient la même occurrence en même temps,
// un seul INSERT passe, et seul celui-là crée le job. Prouvé dans poc/persistence (0 doublon).
import { and, eq } from "drizzle-orm";
import { jobs, triggerEvents, workflowNodes } from "../db/schema.js";
import type { Executor } from "../db/executor.js";
import type { NodeOutput, Occurrence } from "../services/types.js";

/**
 * Enregistre une occurrence du nœud déclencheur `nodeId` et crée son job, ou ne fait rien si elle
 * est déjà connue. Renvoie l'id du job créé, ou null pour une occurrence déjà enregistrée (ce n'est
 * pas une erreur). Le workflow du job est lu dans la base : un job ne peut pas viser le mauvais workflow.
 *
 * Les deux INSERT sont dans une même transaction : jamais d'événement sans job, ni l'inverse.
 * Appelée avec une transaction ouverte (le polling, qui met à jour son curseur au même moment),
 * elle s'y inscrit via un SAVEPOINT : tout est validé ou annulé avec la transaction de l'appelant.
 * Sur une même transaction, les appels doivent se suivre (`for … of`), jamais être lancés en
 * parallèle : ils partageraient le même SAVEPOINT, et l'échec de l'un annulerait les autres.
 */
export async function recordOccurrence(executor: Executor, nodeId: string, occurrence: Occurrence): Promise<string | null> {
  return executor.transaction(async (tx) => {
    const [trigger] = await tx
      .select({ workflowId: workflowNodes.workflowId })
      .from(workflowNodes)
      .where(and(eq(workflowNodes.id, nodeId), eq(workflowNodes.kind, "trigger")));
    if (!trigger) throw new Error(`Nœud déclencheur inconnu : ${nodeId}`);

    const inserted = await tx
      .insert(triggerEvents)
      .values({ nodeId, externalId: withoutNul(occurrence.externalId) })
      .onConflictDoNothing({ target: [triggerEvents.nodeId, triggerEvents.externalId] })
      .returning({ id: triggerEvents.id });

    const event = inserted[0];
    if (!event) return null; // déjà vue : un autre poll ou un renvoi l'a enregistrée avant

    const [job] = await tx
      .insert(jobs)
      .values({ workflowId: trigger.workflowId, eventId: event.id, payload: outputWithoutNul(occurrence.output) })
      .returning({ id: jobs.id });
    return job!.id;
  });
}

// Postgres refuse le caractère NUL dans un texte et dans du jsonb. Un service peut en renvoyer
// (sujet d'un mail, message Discord) : on le retire plutôt que de perdre l'occurrence.
function withoutNul(text: string): string {
  return text.replaceAll("\u0000", "");
}

function outputWithoutNul(output: NodeOutput): NodeOutput {
  return Object.fromEntries(Object.entries(output).map(([key, value]) => (
    [withoutNul(key), typeof value === "string" ? withoutNul(value) : value]
  )));
}
