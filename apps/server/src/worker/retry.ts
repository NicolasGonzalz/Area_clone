// Politique de retry (ENG-RETRY, doc/eng-retry.md) : un job dont une étape échoue pour une raison passagère est
// remis dans la file, avec un délai qui grandit, un nombre borné de fois. Sans broker : c'est la même table `jobs`,
// le job repasse simplement `pending` avec un `run_at` dans le futur.
//
// Au-delà du nombre de tentatives, ou pour une erreur qui ne se corrige pas seule, le job reste `failed` en base :
// c'est la dead letter, consultable et rejouable (GET /dead-letters, POST /dead-letters/{jobId}/replay).
export type RetryPolicy = {
  /** Nombre total de tentatives d'un job, la première comprise. 1 = aucun nouvel essai. */
  maxAttempts: number;
  /** Attente avant le 2e essai. */
  baseDelayMs: number;
  /** Chaque attente suivante est multipliée par ce facteur. */
  multiplier: number;
  /** Attente maximale entre deux essais. */
  maxDelayMs: number;
};

/** Valeurs par défaut : 4 tentatives, puis 30 s, 1 min, 2 min d'attente avant chaque nouvel essai. */
export const DEFAULT_RETRY_POLICY: RetryPolicy = { maxAttempts: 4, baseDelayMs: 30_000, multiplier: 2, maxDelayMs: 10 * 60_000 };

/** Aucun nouvel essai : un échec est définitif tout de suite (comportement d'avant ENG-RETRY, utilisé par les tests). */
export const NO_RETRY: RetryPolicy = { maxAttempts: 1, baseDelayMs: 0, multiplier: 1, maxDelayMs: 0 };

/**
 * Attente avant la tentative suivante, quand `attempts` tentatives ont déjà eu lieu (à partir de 1) :
 * base × multiplicateur^(attempts − 1), plafonnée.
 */
export function retryDelayMs(policy: RetryPolicy, attempts: number): number {
  return Math.min(policy.baseDelayMs * policy.multiplier ** Math.max(0, attempts - 1), policy.maxDelayMs);
}

/**
 * Erreurs passagères, qui peuvent réussir au prochain essai sans que personne ne corrige rien : délai dépassé,
 * service injoignable ou indisponible, limite de débit, réponse illisible, worker interrompu, base indisponible.
 * Toutes les autres (config invalide, valeur absente, salon d'un autre serveur, droits refusés…) échoueraient de la
 * même façon : le job va directement en dead letter, où il attend qu'on corrige la cause puis qu'on le rejoue.
 */
export function isTransient(code: string): boolean {
  // `internal_error` n'en fait pas partie : c'est un bug de notre code, il échouerait pareil.
  return ["service_timeout", "interrupted", "database_error"].includes(code)
    || /_(unreachable|unavailable|rate_limited|bad_response)$/.test(code);
}

/** Vrai s'il faut réessayer après cet échec, sinon le job part en dead letter. */
export function shouldRetry(policy: RetryPolicy, code: string, attempts: number): boolean {
  return isTransient(code) && attempts < policy.maxAttempts;
}

/** La politique en clair, journalisée au démarrage du worker : elle est connue avant qu'un échec arrive. */
export function describePolicy(policy: RetryPolicy): string {
  if (policy.maxAttempts <= 1) return "aucun nouvel essai";
  const delays = Array.from({ length: policy.maxAttempts - 1 }, (_, index) => formatDelay(retryDelayMs(policy, index + 1)));
  return `${policy.maxAttempts} tentatives au plus, attente avant chaque nouvel essai : ${delays.join(", ")}`;
}

function formatDelay(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${Math.round((ms / 60_000) * 10) / 10} min`;
}

/**
 * La politique de l'environnement, ou les valeurs par défaut pour une variable absente. Une valeur invalide arrête
 * le worker au démarrage : une politique de retry mal réglée doit se voir tout de suite.
 */
export function retryPolicyFromEnv(env: NodeJS.ProcessEnv = process.env): RetryPolicy {
  const read = (name: string, fallback: number, min: number, max: number, integer = true): number => {
    if (env[name] === undefined || env[name] === "") return fallback;
    const value = Number(env[name]);
    if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
      throw new Error(`${name} doit être un nombre entre ${min} et ${max}`);
    }
    return value;
  };
  const policy = {
    maxAttempts: read("RETRY_MAX_ATTEMPTS", DEFAULT_RETRY_POLICY.maxAttempts, 1, 20),
    baseDelayMs: read("RETRY_BASE_DELAY_MS", DEFAULT_RETRY_POLICY.baseDelayMs, 0, 24 * 60 * 60_000),
    multiplier: read("RETRY_MULTIPLIER", DEFAULT_RETRY_POLICY.multiplier, 1, 10, false),
    maxDelayMs: read("RETRY_MAX_DELAY_MS", DEFAULT_RETRY_POLICY.maxDelayMs, 0, 24 * 60 * 60_000),
  };
  if (policy.maxDelayMs < policy.baseDelayMs) throw new Error("RETRY_MAX_DELAY_MS doit être au moins RETRY_BASE_DELAY_MS");
  return policy;
}
