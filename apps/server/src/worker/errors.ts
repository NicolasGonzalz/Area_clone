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

/**
 * Code d'une JobError, jamais vide. Le code vient de notre code, mais un appel JavaScript peut quand
 * même passer undefined, "" ou un autre type : l'enregistrement de l'échec ne doit jamais planter à son tour.
 * Le caractère NUL est retiré : Postgres le refuse dans un texte.
 */
function jobErrorCode(error: JobError): string {
  const code = typeof error.code === "string" ? error.code.replaceAll("\u0000", "") : "";
  return code || "job_error";
}

/** Code enregistré dans `jobs.error` : sûr à stocker et à afficher dans l'historique. */
export function toStoredError(error: unknown): string {
  let code = "internal_error";
  if (error instanceof JobError) code = jobErrorCode(error);
  else if (error instanceof DrizzleQueryError) code = "database_error";
  return code.slice(0, MAX_ERROR_LENGTH);
}

/** Description pour les logs du worker : assez pour diagnostiquer, sans paramètres de requête. */
export function describeError(error: unknown): string {
  if (error instanceof JobError) return jobErrorCode(error);
  if (error instanceof DrizzleQueryError) {
    const cause = error.cause as { code?: string } | undefined;
    return `database_error (code ${cause?.code ?? "inconnu"})`;
  }
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return "unknown_error";
}
