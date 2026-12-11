// Évaluation de l'unique condition d'un workflow (#34). Règles fixes, documentées dans doc/schema-db.md (section 5) :
// - `exists`       : le champ a une valeur non vide ;
// - `equals`       : égalité exacte du texte ; si la valeur lue est un nombre et `value` un nombre, égalité numérique ;
// - `contains`     : `value` apparaît dans le texte, sans tenir compte des majuscules ni des accents (« meteo » trouve « Météo ») ;
// - `greater_than` : comparaison numérique stricte ; une valeur non numérique fait échouer le run.
// Pour tout opérateur sauf `exists`, une valeur absente fait échouer le run avec `missing_value`.
import { z } from "zod";
import { JobError } from "../worker/errors.js";
import { lookupPath, REFERENCE_PATH, type RunValues } from "../workflows/references.js";

/** Config d'un nœud `condition` en base (écrite par l'api à partir de `Condition` du contrat). */
export const conditionConfig = z.object({
  ref: z.string().regex(REFERENCE_PATH),
  operator: z.enum(["equals", "contains", "greater_than", "exists"]),
  value: z.string().optional(),
});
export type ConditionConfig = z.infer<typeof conditionConfig>;

export type ConditionResult = {
  branch: "then" | "else";
  /** Valeur lue, gardée dans l'historique pour comprendre le choix de branche. */
  actual: string | number | boolean | null;
};

/**
 * Lecture d'un nombre, avec la même règle que la validation à l'enregistrement (src/workflows/validate.ts) :
 * un texte non vide que Number() lit comme un nombre fini (« 10 », « -2.5 », « 1e3 »). Ainsi, une valeur
 * acceptée à l'enregistrement est toujours comparable à l'exécution. Un booléen n'est jamais un nombre.
 */
function asNumber(value: string | number | boolean): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Texte comparable sans majuscules ni accents : « Météo » et « METEO » donnent tous deux « meteo ». */
function folded(text: string): string {
  // Après NFD, un accent est une marque combinante séparée (\p{M}) : seules celles-ci sont retirées.
  // (\p{Diacritic} retirerait aussi « ^ » ou « ` », et « ^ » se trouverait alors dans n'importe quel texte.)
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function evaluateCondition(rawConfig: unknown, values: RunValues): ConditionResult {
  const parsed = conditionConfig.safeParse(rawConfig);
  if (!parsed.success) throw new JobError("invalid_condition");
  const { ref, operator, value } = parsed.data;
  const actual = lookupPath(values, ref);

  if (operator === "exists") {
    return { branch: actual !== undefined && actual !== "" ? "then" : "else", actual: actual ?? null };
  }
  if (actual === undefined) throw new JobError("missing_value");
  if (value === undefined) throw new JobError("invalid_condition");

  let holds: boolean;
  switch (operator) {
    case "equals": {
      const actualNumber = typeof actual === "number" ? actual : undefined;
      const expectedNumber = asNumber(value);
      holds = actualNumber !== undefined && expectedNumber !== undefined ? actualNumber === expectedNumber : String(actual) === value;
      break;
    }
    case "contains":
      holds = folded(String(actual)).includes(folded(value));
      break;
    case "greater_than": {
      const left = asNumber(actual);
      const right = asNumber(value);
      if (left === undefined || right === undefined) throw new JobError("condition_not_a_number");
      holds = left > right;
      break;
    }
  }
  return { branch: holds ? "then" : "else", actual };
}
