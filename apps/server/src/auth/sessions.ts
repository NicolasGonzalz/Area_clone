// Sessions : jeton opaque donné au client (cookie ou Bearer), hash stocké dans `sessions`.
import { and, eq, gt } from "drizzle-orm";
import type { Executor } from "../db/executor.js";
import { sessions } from "../db/schema.js";
import { hashToken, newToken } from "./tokens.js";

export const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours, sans prolongation

export async function createSession(executor: Executor, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  await executor.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt });
  return { token, expiresAt };
}

/** L'utilisateur de la session, ou null si le jeton est inconnu ou expiré. */
export async function findSessionUserId(executor: Executor, token: string): Promise<string | null> {
  const [session] = await executor
    .select({ userId: sessions.userId })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())));
  return session ? session.userId : null;
}

export async function deleteSession(executor: Executor, token: string): Promise<void> {
  await executor.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}