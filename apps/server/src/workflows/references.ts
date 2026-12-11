// Les références `{{ key.champ }}` écrites dans la config d'un nœud : un seul module pour l'enregistrement
// (api : les repérer et les vérifier) et l'exécution (worker : les remplacer, #105). Une seule syntaxe.
// À l'exécution, elles sont remplacées par des données, jamais évaluées comme du code : la valeur insérée
// n'est pas relue, donc un texte reçu qui contient lui-même `{{ … }}` ou du code reste du texte.
import type { NodeOutput } from "../services/types.js";
import { JobError } from "../worker/errors.js";

export type Reference = { key: string; field: string };
const REFERENCE = /\{\{\s*([a-z][a-z0-9_]*)\.([A-Za-z0-9_]+)\s*\}\}/g;

/** Les références d'un texte, ou null si un `{{` ou un `}}` ne forme pas une référence valide. */
export function parseReferences(text: string): Reference[] | null {
  const references = [...text.matchAll(REFERENCE)].map((match) => ({ key: match[1]!, field: match[2]! }));
  const rest = text.replace(REFERENCE, "");
  return rest.includes("{{") || rest.includes("}}") ? null : references;
}

/** Vrai si la valeur est un texte qui contient au moins une référence. */
export function containsReference(value: unknown): boolean {
  return typeof value === "string" && value.includes("{{");
}

/** Chaque texte d'une config (objets et tableaux compris), avec son chemin (`subject`, `labels[0]`). */
export function textsIn(value: unknown, path = ""): { path: string; text: string }[] {
  if (typeof value === "string") return [{ path, text: value }];
  if (Array.isArray(value)) return value.flatMap((item, index) => textsIn(item, `${path}[${index}]`));
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([name, item]) => textsIn(item, path ? `${path}.${name}` : name));
  }
  return [];
}

// ===== Exécution (#105) =====

/** Chemin d'une valeur sans accolades, comme dans `condition.ref` : `trigger.title`. */
export const REFERENCE_PATH = /^([a-z][a-z0-9_]*)\.([A-Za-z0-9_]+)$/;

/** Taille maximale d'un texte après résolution des références (64 Ko). */
export const MAX_RESOLVED_LENGTH = 64 * 1024;

/** Valeurs disponibles pendant un run : `trigger` (sorties du déclencheur) puis la clé de chaque étape exécutée. */
export type RunValues = Map<string, NodeOutput>;

/** Valeur d'une référence, ou undefined si le nœud n'a pas tourné ou n'a pas produit ce champ. */
export function lookup(values: RunValues, { key, field }: Reference): NodeOutput[string] | undefined {
  const output = values.get(key);
  // Object.hasOwn : un champ nommé `constructor` ou `toString` ne doit pas lire le prototype.
  return output !== undefined && Object.hasOwn(output, field) ? output[field] : undefined;
}

/** Valeur d'un chemin `key.champ` (sans accolades). */
export function lookupPath(values: RunValues, path: string): NodeOutput[string] | undefined {
  const match = REFERENCE_PATH.exec(path);
  return match ? lookup(values, { key: match[1]!, field: match[2]! }) : undefined;
}

/**
 * Remplace chaque référence d'un texte par sa valeur, en une seule passe. Une valeur manquante fait échouer
 * l'étape : `missing_value`. Un `{{` qui ne forme pas une référence (refusé à l'enregistrement) reste tel quel.
 */
export function resolveText(text: string, values: RunValues): string {
  let length = text.length;
  return text.replace(REFERENCE, (_match, key: string, field: string) => {
    const value = lookup(values, { key, field });
    if (value === undefined) throw new JobError("missing_value");
    const inserted = String(value); // nombres et booléens écrits tels quels : 7.9, true
    // Arrêt avant de construire un texte démesuré (une config qui répète une longue valeur), qui saturerait
    // la mémoire du worker avant que le schéma du nœud ne le refuse.
    length += inserted.length;
    if (length > MAX_RESOLVED_LENGTH) throw new JobError("value_too_large");
    return inserted;
  });
}

/** Résout toutes les valeurs texte d'une config, à toute profondeur. Le reste est recopié sans changement. */
export function resolveConfig(config: unknown, values: RunValues): unknown {
  if (typeof config === "string") return resolveText(config, values);
  if (Array.isArray(config)) return config.map((item) => resolveConfig(item, values));
  if (config !== null && typeof config === "object") {
    return Object.fromEntries(Object.entries(config).map(([key, value]) => [key, resolveConfig(value, values)]));
  }
  return config;
}
