// Jetons secrets (sessions, liens de confirmation) : on donne le jeton au client, on ne garde que son hash.
import { createHash, randomBytes } from "node:crypto";

/** 256 bits aléatoires, en base64url (utilisable tel quel dans un cookie ou une URL). */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Ce qui est stocké en base à la place du jeton. SHA-256 suffit ici, contrairement aux mots de passe :
 * le jeton est aléatoire, il n'existe pas de liste de valeurs probables à essayer.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}