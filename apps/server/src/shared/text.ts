// Texte reçu d'un service, rendu stockable par Postgres (colonnes text et jsonb).

// Moitié de paire UTF-16 sans son autre moitié : JavaScript l'accepte, Postgres la refuse dans du jsonb.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Retire le caractère NUL et remplace les moitiés de paire UTF-16 isolées par « � ». Sans ça, un seul caractère
 * venu d'un mail ou d'un message ferait échouer l'écriture, et le run ou le poll échouerait à chaque essai.
 */
export function storableText(text: string): string {
  return text.replaceAll("\u0000", "").replace(LONE_SURROGATE, "�");
}

/** storableText appliqué à tous les textes d'une valeur (clés d'objets comprises), à toute profondeur. */
export function storable(value: unknown): unknown {
  if (typeof value === "string") return storableText(value);
  if (Array.isArray(value)) return value.map(storable);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [storableText(key), storable(item)]));
  }
  return value;
}
