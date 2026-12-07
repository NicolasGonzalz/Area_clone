// Liens de confirmation d'email : jeton envoyé par mail, hash stocké dans `email_verifications`.
import { and, eq, gt } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { emailVerifications } from "../db/schema.js";
import { hashToken, newToken } from "./tokens.js";

export const EMAIL_VERIFICATION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 h

export async function createEmailVerification(executor: Executor, userId: string): Promise<string> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_DURATION_MS);
  await executor.insert(emailVerifications).values({ tokenHash: hashToken(token), userId, expiresAt });
  return token;
}

/** Consomme le jeton (supprimé : il ne sert qu'une fois). L'utilisateur, ou null si inconnu ou expiré. */
export async function consumeEmailVerification(executor: Executor, token: string): Promise<string | null> {
  const [verification] = await executor
    .delete(emailVerifications)
    .where(and(eq(emailVerifications.tokenHash, hashToken(token)), gt(emailVerifications.expiresAt, new Date())))
    .returning({ userId: emailVerifications.userId });
  return verification ? verification.userId : null;
}