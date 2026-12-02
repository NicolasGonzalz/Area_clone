// Lecture des variables d'environnement au démarrage.
// Une variable absente ou invalide arrête le processus tout de suite (fail fast) :
// mieux vaut planter au lancement qu'au milieu d'un workflow.

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

export function requireIntEnv(name: string): number {
  const value = Number(requireEnv(name));
  if (!Number.isInteger(value)) throw new Error(`Variable d'environnement non entière : ${name}`);
  return value;
}