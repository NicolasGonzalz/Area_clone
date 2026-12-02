// Construit la réponse de GET /about.json (schéma Catalog du contrat) à partir du registre.
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Action, Reaction, Service } from "./types.js";

function describeNode(node: Action | Reaction) {
  return {
    type: node.type,
    name: node.name,
    description: node.description,
    params: z.toJSONSchema(node.params),
    outputs: node.outputs,
  };
}

export function buildCatalog(registry: Service[]) {
  const services = registry.map((service) => ({
    id: service.id,
    name: service.name,
    auth: service.auth,
    actions: service.actions.map(describeNode),
    reactions: service.reactions.map(describeNode),
  }));
  // La version est une empreinte du contenu : elle change toute seule dès que le catalogue change.
  const catalogVersion = createHash("sha256").update(JSON.stringify(services)).digest("hex").slice(0, 12);
  return { catalog_version: catalogVersion, services };
}