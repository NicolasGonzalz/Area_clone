// Les services à connecter avant d'activer un workflow : chaque service en OAuth2 qu'il utilise
// (déclencheur, étapes, branches) doit avoir une connexion active pour cet utilisateur.
import { and, eq } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { serviceConnections } from "../db/schema.js";
import type { Service } from "../services/types.js";
import type { WorkflowInput } from "./types.js";
import type { ValidationIssue } from "./validate.js";

/** Une erreur par service OAuth2 sans connexion active, sur le premier nœud qui l'utilise. */
export async function missingConnections(executor: Executor, userId: string, input: WorkflowInput,
  services: Service[]): Promise<ValidationIssue[]> {
  const { condition } = input;
  const nodes = [
    { path: "trigger.service", service: input.trigger.service },
    ...input.steps.map((step, index) => ({ path: `steps[${index}].service`, service: step.service })),
    ...(condition?.then ?? []).map((step, index) => ({ path: `condition.then[${index}].service`, service: step.service })),
    ...(condition?.else ?? []).map((step, index) => ({ path: `condition.else[${index}].service`, service: step.service })),
  ];

  // FOR SHARE : une déconnexion lancée au même moment attend la fin de l'activation, puis désactive ce workflow
  // (connections/store.ts). Sans ce verrou, il resterait activé sans connexion.
  const connected = new Set((await executor.select({ service: serviceConnections.service }).from(serviceConnections)
    .where(and(eq(serviceConnections.userId, userId), eq(serviceConnections.status, "active"))).for("share"))
    .map((connection) => connection.service));

  const issues: ValidationIssue[] = [];
  const reported = new Set<string>();
  for (const { path, service: id } of nodes) {
    const service = services.find((candidate) => candidate.id === id)!; // le workflow vient d'être validé
    if (service.auth !== "oauth2" || connected.has(id) || reported.has(id)) continue;
    reported.add(id);
    issues.push({ path, message: `Connecte ${service.name.fr} avant d'activer ce workflow` });
  }
  return issues;
}
