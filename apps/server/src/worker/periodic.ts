/**
 * Enveloppe une tâche pour qu'elle ne s'exécute qu'une fois par `intervalMs`, quel que soit le rythme
 * auquel on l'appelle. Le premier appel l'exécute tout de suite.
 *
 * L'état est en mémoire : avec plusieurs workers, chacun lance la tâche de son côté. Les tâches
 * confiées ici doivent donc pouvoir tourner deux fois de suite sans effet de bord (c'est le cas
 * de failInterruptedJobs et de purgeOldEvents : la seconde exécution ne trouve plus rien).
 *
 * Une tâche qui échoue n'est retentée qu'à l'intervalle suivant : une base injoignable ne produit
 * donc pas une erreur par tour de boucle dans les logs.
 */
export function every(intervalMs: number, task: () => Promise<unknown>, now: () => number = Date.now): () => Promise<void> {
  let lastRun = -Infinity;
  return async () => {
    if (now() - lastRun < intervalMs) return;
    lastRun = now();
    await task();
  };
}
