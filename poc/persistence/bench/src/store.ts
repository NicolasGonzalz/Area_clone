// Contrat commun aux trois bases : chaque scénario n'utilise que ces méthodes.

/** "safe" = mécanisme qu'on défend ; "naive" = contrôle négatif qui doit échouer. */
export type Mode = "safe" | "naive";

export type JobCounts = { once: number; several: number; never: number };
export type RunCounts = { occurrences: number; runs: number };

export interface Store {
  name: string;

  /** Vrai si l'erreur est un conflit de concurrence (deadlock, write conflict) : la transaction est à rejouer. */
  isConflict(error: unknown): boolean;

  resetJobs(count: number): Promise<void>;
  /** Prend un job en attente et le traite. false quand il n'y en a plus. */
  processNextJob(mode: Mode): Promise<boolean>;
  jobCounts(): Promise<JobCounts>;

  resetOccurrences(): Promise<void>;
  /** Enregistre une occurrence vue par un poll et crée un run si elle est nouvelle. */
  recordOccurrence(mode: Mode, workflowId: number, externalId: string): Promise<void>;
  runCounts(mode: Mode): Promise<RunCounts>;

  /** Message d'erreur si une transaction multi-tables/documents est refusée, sinon null. */
  transactionError(): Promise<string | null>;

  resetUsers(): Promise<void>;
  /** Requête construite par concaténation de chaînes. Absent si la base n'a pas de langage texte. */
  loginConcatenated?(username: unknown, password: unknown): Promise<string | null>;
  /** Requête paramétrée (SQL) ou filtre objet du driver (MongoDB). */
  loginParameterized(username: unknown, password: unknown): Promise<string | null>;

  close(): Promise<void>;
}

export const TEST_USER = { username: "admin", password: "s3cret" };

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} manquant`);
  return value;
}
