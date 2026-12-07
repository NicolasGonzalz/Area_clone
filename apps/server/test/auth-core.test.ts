// Briques de l'authentification : mots de passe, jetons, sessions (sur le vrai Postgres).
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { sessions, users } from "../src/db/schema.js";
import { checkPassword, hashPassword } from "../src/auth/password.js";
import { hashToken, newToken } from "../src/auth/tokens.js";
import { createSession, deleteSession, findSessionUserId } from "../src/auth/sessions.js";

afterAll(() => pool.end());

async function createUser(): Promise<{ id: string; cleanup: () => Promise<void> }> {
  const [user] = await db.insert(users)
    .values({ email: `auth-${randomUUID()}@area.test`, passwordHash: "x", termsAcceptedAt: new Date(), termsVersion: "test" })
    .returning({ id: users.id });
  return { id: user!.id, cleanup: async () => { await db.delete(users).where(eq(users.id, user!.id)); } };
}

describe("mots de passe", () => {
  it("le hash est en argon2id et ne contient pas le mot de passe", async () => {
    const stored = await hashPassword("mon-mot-de-passe");
    expect(stored.startsWith("$argon2id$")).toBe(true);
    expect(stored).not.toContain("mon-mot-de-passe");
  });

  it("accepte le bon mot de passe, refuse le mauvais et un compte inconnu", async () => {
    const stored = await hashPassword("mon-mot-de-passe");
    expect(await checkPassword(stored, "mon-mot-de-passe")).toBe(true);
    expect(await checkPassword(stored, "autre-chose")).toBe(false);
    expect(await checkPassword(null, "mon-mot-de-passe")).toBe(false);
  });
});

describe("jetons", () => {
  it("deux jetons ne se ressemblent jamais, et le hash ne révèle pas le jeton", () => {
    const first = newToken();
    expect(first).not.toBe(newToken());
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashToken(first)).not.toContain(first);
    expect(hashToken(first)).toBe(hashToken(first));
  });
});

describe("sessions", () => {
  it("une session retrouve son utilisateur, puis plus rien après suppression", async () => {
    const user = await createUser();
    try {
      const { token } = await createSession(db, user.id);
      expect(await findSessionUserId(db, token)).toBe(user.id);
      await deleteSession(db, token);
      expect(await findSessionUserId(db, token)).toBeNull();
    } finally {
      await user.cleanup();
    }
  });

  it("une session expirée ou un jeton inconnu ne donnent rien", async () => {
    const user = await createUser();
    try {
      const token = newToken();
      await db.insert(sessions).values({ tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(Date.now() - 1000) });
      expect(await findSessionUserId(db, token)).toBeNull();
      expect(await findSessionUserId(db, newToken())).toBeNull();
    } finally {
      await user.cleanup();
    }
  });

  it("la base ne contient que le hash, jamais le jeton", async () => {
    const user = await createUser();
    try {
      const { token } = await createSession(db, user.id);
      const stored = await db.select().from(sessions).where(eq(sessions.userId, user.id));
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored)).not.toContain(token);
    } finally {
      await user.cleanup();
    }
  });
});
