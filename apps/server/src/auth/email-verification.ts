// Liens de confirmation d'email : jeton envoyé par mail, hash stocké dans `email_verifications`.
import { and, eq, gt, sql } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { emailVerifications, users } from "../db/schema.js";
import { hashToken, newToken } from "./tokens.js";

export const EMAIL_VERIFICATION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 h
/** Délai minimal entre deux liens envoyés à un même compte : la boîte d'un utilisateur ne peut pas être inondée. */
export const RESEND_INTERVAL_MS = 2 * 60 * 1000;

export async function createEmailVerification(executor: Executor, userId: string): Promise<string> {
  const token = newToken();
  // Horloge de la base, comme les contrôles d'expiration et le délai entre deux liens (renewEmailVerification).
  const expiresAt = sql`now() + ${EMAIL_VERIFICATION_DURATION_MS} * interval '1 millisecond'`;
  await executor.insert(emailVerifications).values({ tokenHash: hashToken(token), userId, expiresAt });
  return token;
}

/** Verrouille le compte auquel appartient ce jeton (s'il existe), avant de toucher au jeton. Dans une transaction. */
export async function lockAccountOfToken(executor: Executor, token: string): Promise<void> {
  const [owner] = await executor.select({ userId: emailVerifications.userId }).from(emailVerifications)
    .where(eq(emailVerifications.tokenHash, hashToken(token)));
  if (owner) await executor.select({ id: users.id }).from(users).where(eq(users.id, owner.userId)).for("update");
}

/**
 * Nouveau lien pour un compte pas encore confirmé (#126) : les anciens jetons du compte sont supprimés, ils ne marchent
 * plus. Null si un lien a été créé il y a moins de RESEND_INTERVAL_MS : rien n'est envoyé. À appeler dans une
 * transaction, sur le compte verrouillé.
 */
export async function renewEmailVerification(executor: Executor, userId: string): Promise<string | null> {
  // Un jeton créé il y a moins de RESEND_INTERVAL_MS expire après now() + durée - intervalle.
  const [recent] = await executor.select({ hash: emailVerifications.tokenHash }).from(emailVerifications)
    .where(and(
      eq(emailVerifications.userId, userId),
      gt(emailVerifications.expiresAt, sql`now() + ${EMAIL_VERIFICATION_DURATION_MS - RESEND_INTERVAL_MS} * interval '1 millisecond'`),
    ));
  if (recent) return null;
  await executor.delete(emailVerifications).where(eq(emailVerifications.userId, userId));
  return createEmailVerification(executor, userId);
}

/** Consomme le jeton (supprimé : il ne sert qu'une fois). L'utilisateur, ou null si inconnu ou expiré. */
export async function consumeEmailVerification(executor: Executor, token: string): Promise<string | null> {
  const [verification] = await executor
    .delete(emailVerifications)
    .where(and(eq(emailVerifications.tokenHash, hashToken(token)), gt(emailVerifications.expiresAt, new Date())))
    .returning({ userId: emailVerifications.userId });
  return verification ? verification.userId : null;
}