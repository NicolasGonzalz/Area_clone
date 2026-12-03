// Ce qu'on garde d'une erreur de job : un code stable, jamais le message brut.
//
// Pourquoi pas le message : celui d'une erreur de requête Drizzle contient la requête ET ses paramètres
// (`Failed query: … params: …`), donc potentiellement un jeton ou le contenu d'un mail. Une erreur venue
// d'une bibliothèque tierce peut aussi contenir une URL ou un corps de réponse. Seules les JobError,
// levées par notre code avec un code choisi, passent telles quelles.
import { DrizzleQueryError } from "drizzle-orm";

/** Échec attendu d'un job, avec un code stable (ex. `engine_not_implemented`, `missing_value`). */
export class JobError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "JobError";
  }
}

/** Longueur maximale d'une erreur enregistrée sur un job. */
const MAX_ERROR_LENGTH = 1000;

/** Code enregistré dans `jobs.error` : sûr à stocker et à afficher dans l'historique. */
export function toStoredError(error: unknown): string {
  let code = "internal_error";
  if (error instanceof JobError) code = error.code;
  else if (error instanceof DrizzleQueryError) code = "database_error";
  // Postgres refuse le caractère NUL dans un texte : il ferait échouer l'enregistrement de l'échec lui-même.
  return code.replaceAll("\u0000", "").slice(0, MAX_ERROR_LENGTH);
}

/** Description pour les logs du worker : assez pour diagnostiquer, sans paramètres de requête. */
export function describeError(error: unknown): string {
  if (error instanceof JobError) return error.code;
  if (error instanceof DrizzleQueryError) {
    const cause = error.cause as { code?: string } | undefined;
    return `database_error (code ${cause?.code ?? "inconnu"})`;
  }
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return "unknown_error";
}
