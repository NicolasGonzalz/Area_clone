// Les références `{{ key.champ }}` écrites dans la config d'un nœud. On ne fait que les repérer :
// à l'exécution, elles sont remplacées par des données, jamais évaluées comme du code.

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