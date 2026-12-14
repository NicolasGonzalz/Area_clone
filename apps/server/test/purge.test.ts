// Purge des jetons expirés (#127) : une ligne expirée est supprimée, une ligne encore valide est gardée.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { emailVerifications, oauthStates, oidcExchangeCodes, sessions, users } from "../src/db/schema.js";
import { purgeExpiredTokens } from "../src/worker/purge.js";

let userId: string;
beforeEach(async () => {
  const [user] = await db.insert(users).values({
    email: `purge-${randomUUID()}@area.test`, passwordHash: "x", termsAcceptedAt: new Date(), termsVersion: "test",
  }).returning({ id: users.id });
  userId = user!.id;
});
afterEach(async () => {
  await db.delete(users).where(eq(users.id, userId));
  // Les logins n'ont pas d'utilisateur : supprimés à part, même si une assertion a échoué.
  await db.delete(oauthStates).where(inArray(oauthStates.stateHash, loginRows.splice(0)));
  await db.delete(users).where(inArray(users.id, extraUsers.splice(0)));
});
const loginRows: string[] = [];
const extraUsers: string[] = [];
afterAll(() => pool.end());

const past = () => new Date(Date.now() - 1000);
const future = () => new Date(Date.now() + 60 * 60_000);
const longAgo = () => new Date(Date.now() - 2 * 24 * 60 * 60_000);
const login = (stateHash: string, expiresAt: Date) => (loginRows.push(stateHash), {
  stateHash, purpose: "login" as const, provider: "google", client: "web" as const, codeVerifier: "v", nonce: "n",
  browserBindingHash: "b", expiresAt,
});

describe("comptes jamais confirmés", () => {
  const account = async (values: { verified: boolean; ageHours: number }) => {
    const [user] = await db.insert(users).values({
      email: `purge-${randomUUID()}@area.test`, passwordHash: "x", termsAcceptedAt: new Date(), termsVersion: "test",
      emailVerifiedAt: values.verified ? new Date() : null,
      createdAt: new Date(Date.now() - values.ageHours * 60 * 60_000),
    }).returning({ id: users.id });
    extraUsers.push(user!.id);
    return user!.id;
  };
  const exists = async (id: string) => (await db.select().from(users).where(eq(users.id, id))).length === 1;

  it("supprime un compte jamais confirmé dont le lien a expiré, garde les autres", async () => {
    const stale = await account({ verified: false, ageHours: 30 });
    const fresh = await account({ verified: false, ageHours: 1 });
    const verified = await account({ verified: true, ageHours: 300 });
    // Le cas normal : l'inscription a créé un lien, il a expiré sans être utilisé.
    const expiredLink = await account({ verified: false, ageHours: 30 });
    await db.insert(emailVerifications).values({ tokenHash: `e-${randomUUID()}`, userId: expiredLink, expiresAt: past() });
    // Inscrit il y a longtemps, mais un nouveau lien vient de lui être envoyé (#126) : gardé.
    const resent = await account({ verified: false, ageHours: 30 });
    await db.insert(emailVerifications).values({ tokenHash: `r-${randomUUID()}`, userId: resent, expiresAt: future() });

    const counts = await purgeExpiredTokens();
    expect(counts.unverified_users).toBeGreaterThanOrEqual(1);
    expect(await exists(stale)).toBe(false);
    expect(await exists(expiredLink)).toBe(false);
    expect({ fresh: await exists(fresh), verified: await exists(verified), resent: await exists(resent) })
      .toEqual({ fresh: true, verified: true, resent: true });
  });
});

describe("purgeExpiredTokens", () => {
  it("supprime les lignes expirées des 4 tables et garde les lignes valides", async () => {
    const tag = randomUUID();
    await db.insert(sessions).values([
      { tokenHash: `s-old-${tag}`, userId, expiresAt: past() }, { tokenHash: `s-new-${tag}`, userId, expiresAt: future() },
    ]);
    await db.insert(emailVerifications).values([
      { tokenHash: `e-old-${tag}`, userId, expiresAt: past() }, { tokenHash: `e-new-${tag}`, userId, expiresAt: future() },
    ]);
    // Un login expiré est gardé un jour (retour tardif de Google renvoyé au bon client), puis supprimé.
    await db.insert(oauthStates).values([
      login(`o-old-${tag}`, longAgo()), login(`o-recent-${tag}`, past()), login(`o-new-${tag}`, future()),
    ]);
    await db.insert(oidcExchangeCodes).values([
      { codeHash: `c-old-${tag}`, userId, codeChallenge: "x", expiresAt: past() },
      { codeHash: `c-new-${tag}`, userId, codeChallenge: "x", expiresAt: future() },
    ]);

    const counts = await purgeExpiredTokens();
    for (const table of ["sessions", "email_verifications", "oauth_states", "oidc_exchange_codes"]) {
      expect(counts[table], table).toBeGreaterThanOrEqual(1);
    }

    const left = async () => ({
      sessions: (await db.select({ id: sessions.tokenHash }).from(sessions)
        .where(inArray(sessions.tokenHash, [`s-old-${tag}`, `s-new-${tag}`]))).map((row) => row.id),
      emails: (await db.select({ id: emailVerifications.tokenHash }).from(emailVerifications)
        .where(inArray(emailVerifications.tokenHash, [`e-old-${tag}`, `e-new-${tag}`]))).map((row) => row.id),
      states: (await db.select({ id: oauthStates.stateHash }).from(oauthStates)
        .where(inArray(oauthStates.stateHash, [`o-old-${tag}`, `o-recent-${tag}`, `o-new-${tag}`]))).map((row) => row.id).sort(),
      codes: (await db.select({ id: oidcExchangeCodes.codeHash }).from(oidcExchangeCodes)
        .where(inArray(oidcExchangeCodes.codeHash, [`c-old-${tag}`, `c-new-${tag}`]))).map((row) => row.id),
    });
    expect(await left()).toEqual({
      sessions: [`s-new-${tag}`], emails: [`e-new-${tag}`], states: [`o-new-${tag}`, `o-recent-${tag}`], codes: [`c-new-${tag}`],
    });

    // Un second passage ne trouve plus rien de ces lignes, et garde toujours les valides.
    await purgeExpiredTokens();
    expect((await left()).sessions).toEqual([`s-new-${tag}`]);
  });
});
