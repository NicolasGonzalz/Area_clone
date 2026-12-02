import { setTimeout as sleep } from "node:timers/promises";

/** Appelle tick() en boucle, avec une pause entre deux tours, jusqu'à ce que `signal` soit déclenché. */
export async function runLoop(tick: () => Promise<void>, intervalMs: number, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    await tick();
    try {
      await sleep(intervalMs, undefined, { signal });
    } catch (error) {
      // La pause est interrompue par l'arrêt demandé : c'est normal. Toute autre erreur remonte.
      if (!signal.aborted) throw error;
    }
  }
}