// Validation du sens d'un workflow à l'enregistrement (la forme est déjà validée par le contrat).
// Fonction pure, sans base : elle renvoie toutes les erreurs d'un coup, chacune avec son chemin dans le corps
// envoyé (`steps[1].config.subject`), pour que le builder les affiche sur la bonne étape.
import type { z } from "zod";
import type { OutputField, Service, TriggerNode } from "../services/types.js";
import { containsReference, parseReferences, textsIn } from "./references.js";
import type { NodeConfig, ReactionInput, WorkflowInput } from "./types.js";

export type ValidationIssue = { path: string; message: string };

// Ce qu'une étape peut lire : les champs déclarés par chaque nœud exécuté avant elle.
// null = nœud dont le type est inconnu (déjà signalé) : on ne signale pas en plus chaque référence vers lui.
type Scope = Map<string, OutputField[] | null>;

type NodeDefinition = {
  params: z.ZodType; literalParams?: string[]; outputs: OutputField[];
  loopsWith?: (trigger: TriggerNode, config: Record<string, unknown>) => boolean;
};

function findNode(services: Service[], kind: "actions" | "reactions", service: string, type: string, path: string,
  issues: ValidationIssue[]): NodeDefinition | null {
  const found = services.find((candidate) => candidate.id === service);
  if (!found) {
    issues.push({ path: `${path}.service`, message: `Service inconnu : ${service}` });
    return null;
  }
  const node = found[kind].find((candidate) => candidate.type === type);
  if (!node) {
    const what = kind === "actions" ? "Déclencheur" : "Réaction";
    issues.push({ path: `${path}.type`, message: `${what} inconnu(e) pour ${service} : ${type}` });
    return null;
  }
  return node;
}

function checkReference(key: string, field: string, scope: Scope, path: string, issues: ValidationIssue[]): OutputField | null {
  if (!scope.has(key)) {
    issues.push({ path, message: `{{ ${key}.${field} }} : aucune étape « ${key} » n'est exécutée avant celle-ci` });
    return null;
  }
  const outputs = scope.get(key);
  if (outputs === null || outputs === undefined) return null;
  const output = outputs.find((candidate) => candidate.key === field);
  if (!output) issues.push({ path, message: `{{ ${key}.${field} }} : l'étape « ${key} » ne produit pas « ${field} »` });
  return output ?? null;
}

function checkConfig(definition: NodeDefinition | null, config: NodeConfig, scope: Scope, path: string,
  issues: ValidationIssue[]): void {
  const literal = new Set(definition?.literalParams);
  for (const { path: field, text } of textsIn(config)) {
    const fieldPath = `${path}.config.${field}`;
    // `field` vaut `channel_id`, `labels[0]` ou `options.mode` : le paramètre est ce qui précède `[` ou `.`.
    if (literal.has(field.split(/[[.]/)[0]!) && containsReference(text)) {
      issues.push({ path: fieldPath, message: "Ce champ doit être écrit en dur : une référence {{ }} n'y est pas autorisée" });
      continue;
    }
    const references = parseReferences(text);
    if (references === null) {
      issues.push({ path: fieldPath, message: "Référence mal écrite : la forme attendue est {{ etape.champ }}" });
      continue;
    }
    for (const { key, field: name } of references) checkReference(key, name, scope, fieldPath, issues);
  }
  if (!definition) return;

  // Un champ qui contient une référence n'a sa valeur qu'à l'exécution : il y est vérifié, pas ici.
  const result = definition.params.safeParse(config);
  if (result.success) return;
  for (const issue of result.error.issues) {
    const value = issue.path.reduce<unknown>((current, part) => (current as Record<PropertyKey, unknown>)?.[part], config);
    if (containsReference(value)) continue;
    const field = issue.path.map((part) => (typeof part === "number" ? `[${part}]` : `.${String(part)}`)).join("");
    issues.push({ path: `${path}.config${field}`, message: issue.message });
  }
}

function checkReactions(services: Service[], reactions: ReactionInput[], scope: Scope, path: string,
  issues: ValidationIssue[], trigger: TriggerNode): void {
  reactions.forEach((reaction, index) => {
    const reactionPath = `${path}[${index}]`;
    const definition = findNode(services, "reactions", reaction.service, reaction.type, reactionPath, issues);
    checkConfig(definition, reaction.config, scope, reactionPath, issues);
    // Boucle évidente (#128) : la réaction redéclencherait le workflow à chaque exécution.
    if (definition?.loopsWith?.(trigger, reaction.config)) {
      issues.push({ path: reactionPath, message: "Boucle : cette réaction redéclencherait ce même workflow à chaque exécution" });
    }
    scope.set(reaction.key, definition ? definition.outputs : null);
  });
}

function checkKeys(input: WorkflowInput, issues: ValidationIssue[]): void {
  const keyed = [
    ...input.steps.map((step, index) => ({ key: step.key, path: `steps[${index}].key` })),
    ...(input.condition ? [{ key: input.condition.key, path: "condition.key" }] : []),
    ...(input.condition?.then ?? []).map((step, index) => ({ key: step.key, path: `condition.then[${index}].key` })),
    ...(input.condition?.else ?? []).map((step, index) => ({ key: step.key, path: `condition.else[${index}].key` })),
  ];
  const seen = new Set<string>();
  for (const { key, path } of keyed) {
    if (key === "trigger") issues.push({ path, message: "« trigger » est réservé au déclencheur" });
    else if (seen.has(key)) issues.push({ path, message: `Clé déjà utilisée : ${key}` });
    seen.add(key);
  }
}

export function validateWorkflow(input: WorkflowInput, services: Service[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  checkKeys(input, issues);

  const { condition } = input;
  const reactionCount = input.steps.length + (condition ? condition.then.length + condition.else.length : 0);
  if (reactionCount === 0) issues.push({ path: "steps", message: "Il faut au moins une réaction" });

  // Le déclencheur s'exécute en premier : il ne peut rien référencer.
  const trigger = findNode(services, "actions", input.trigger.service, input.trigger.type, "trigger", issues);
  checkConfig(trigger, input.trigger.config, new Map(), "trigger", issues);

  const scope: Scope = new Map([["trigger", trigger ? trigger.outputs : null]]);
  checkReactions(services, input.steps, scope, "steps", issues, input.trigger);
  if (!condition) return issues;

  const [key = "", field = ""] = condition.ref.split(".");
  const compared = checkReference(key, field, scope, "condition.ref", issues);
  if (condition.operator !== "exists" && condition.value === undefined) {
    issues.push({ path: "condition.value", message: `Une valeur est obligatoire avec ${condition.operator}` });
  }
  if (condition.operator === "greater_than") {
    if (compared && compared.type !== "number") {
      issues.push({ path: "condition.ref", message: `greater_than compare des nombres : « ${condition.ref} » est de type ${compared.type}` });
    }
    if (condition.value !== undefined && (condition.value.trim() === "" || !Number.isFinite(Number(condition.value)))) {
      issues.push({ path: "condition.value", message: "greater_than compare des nombres : la valeur doit être un nombre" });
    }
  }

  // Chaque branche lit le déclencheur et les étapes, jamais l'autre branche : une seule des deux s'exécute.
  checkReactions(services, condition.then, new Map(scope), "condition.then", issues, input.trigger);
  checkReactions(services, condition.else, new Map(scope), "condition.else", issues, input.trigger);
  return issues;
}