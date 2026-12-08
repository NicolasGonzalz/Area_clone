// Appel borné à un service tiers : un service lent ne doit jamais bloquer un job ni le polling.
import { JobError } from "../worker/errors.js";

/** Délai maximal d'un appel à un service (doc/schema-db.md, section 3). */
export const SERVICE_CALL_TIMEOUT_MS = 10_000;

export type CallOptions = {
  /** Délai de l'appel, 10 s par défaut. */
  timeoutMs?: number;
  /** Annulation venue de l'appelant (arrêt du worker), en plus du délai. */
  signal?: AbortSignal;
};

/**
 * Exécute `call` avec un signal qui se déclenche au bout du délai ou à l'annulation de l'appelant.
 * Le service doit transmettre ce signal à ses requêtes HTTP pour qu'elles s'arrêtent vraiment. S'il ne le
 * fait pas, l'appel rend quand même la main à l'échéance (la requête continue alors en arrière-plan, sans
 * effet sur le job). Un dépassement de délai lève `JobError("service_timeout")` ; une annulation de
 * l'appelant garde sa raison.
 *
 * Le signal est construit à la main plutôt qu'avec `AbortSignal.any` : avec un signal d'appelant qui vit
 * aussi longtemps que le worker, `AbortSignal.any` garde chaque signal dérivé en mémoire pour toujours.
 * Ici, le minuteur et l'écouteur sont retirés dès que l'appel se termine.
 */
export async function callService<T>(call: (signal: AbortSignal) => Promise<T>, options: CallOptions = {}): Promise<T> {
  const { signal: callerSignal, timeoutMs = SERVICE_CALL_TIMEOUT_MS } = options;
  if (callerSignal?.aborted) throw callerSignal.reason;

  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const stop = (reason: unknown) => {
      controller.abort(reason);
      reject(reason);
    };
    const onCallerAbort = () => stop(callerSignal!.reason);
    const timer = setTimeout(() => stop(new JobError("service_timeout")), timeoutMs);
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });

    Promise.resolve()
      .then(() => call(controller.signal))
      // Après une annulation, la promesse est déjà rejetée avec la bonne raison : ce qui suit est ignoré.
      .then(resolve, reject)
      .finally(() => {
        clearTimeout(timer);
        callerSignal?.removeEventListener("abort", onCallerAbort);
      });
  });
}
