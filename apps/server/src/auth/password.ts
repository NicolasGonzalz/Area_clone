// Hachage des mots de passe avec argon2id, l'algorithme par défaut de la bibliothèque
// (19 Mio, 2 passes : le minimum recommandé par l'OWASP). Un test vérifie le préfixe `$argon2id$`.
import { hash, verify } from "@node-rs/argon2";

export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

// Hash factice, vérifié quand l'email est inconnu : la réponse prend alors le même temps que pour
// un mauvais mot de passe, et la durée ne révèle pas si un compte existe.
const unknownAccountHash = await hashPassword("compte-inexistant");

/** Vrai seulement si le compte existe, a un mot de passe, et que celui-ci correspond. */
export async function checkPassword(storedHash: string | null, password: string): Promise<boolean> {
  if (storedHash === null) {
    await verify(unknownAccountHash, password);
    return false;
  }
  return verify(storedHash, password);
}