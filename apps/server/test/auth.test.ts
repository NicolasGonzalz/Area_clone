// Routes de l'authentification locale, de bout en bout : HTTP -> routes -> vrai Postgres.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, like, sql } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { emailVerifications, users } from "../src/db/schema.js";
import { hashToken, newToken } from "../src/auth/tokens.js";
import { TERMS_VERSION } from "../src/auth/terms.js";
import type { Mail } from "../src/mail/mailer.js";
import { buildTestApp, TEST_WEB_URL } from "./helpers/app.js";

const PASSWORD = "un-mot-de-passe-long";
const sentMails: Mail[] = [];
let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp({
    mailer: async (mail) => {
      sentMails.push(mail);
    },
  });
});

afterAll(async () => {
  await db.delete(users).where(like(users.email, "%@auth-routes.test"));
  await app.close();
  await pool.end();
});

const newEmail = () => `user-${randomUUID()}@auth-routes.test`;

function register(email: string) {
  return app.inject({ method: "POST", url: "/auth/register", payload: { email, password: PASSWORD, accepted_terms: true } });
}

/** Le jeton du lien de confirmation, tel que reçu dans le dernier mail envoyé à `email`. */
function tokenFromMail(email: string): string {
  const mail = sentMails.findLast((sent) => sent.to === email);
  const link = mail?.text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error(`Aucun lien de confirmation envoyé à ${email}`);
  expect(link.startsWith(`${TEST_WEB_URL}/verify-email?token=`)).toBe(true);
  return new URL(link).searchParams.get("token")!;
}

function verify(token: string) {
  return app.inject({ method: "POST", url: "/auth/verify-email", payload: { token } });
}

/** Un compte inscrit et confirmé. */
async function verifiedAccount(): Promise<string> {
  const email = newEmail();
  expect((await register(email)).statusCode).toBe(201);
  expect((await verify(tokenFromMail(email))).statusCode).toBe(204);
  return email;
}

function webLogin(email: string, password = PASSWORD) {
  return app.inject({ method: "POST", url: "/auth/login", payload: { email, password } });
}

async function mobileToken(email: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/auth/token", payload: { email, password: PASSWORD } });
  expect(response.statusCode).toBe(200);
  return response.json().token;
}

describe("inscription", () => {
  it("crée le compte non confirmé, garde la preuve des CGU et envoie le lien de confirmation", async () => {
    const email = newEmail();
    const response = await register(email);
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ email, email_verified: false });

    const [stored] = await db.select().from(users).where(eq(users.email, email));
    expect(stored!.termsVersion).toBe(TERMS_VERSION);
    expect(stored!.termsAcceptedAt).toBeInstanceOf(Date);
    expect(stored!.passwordHash!.startsWith("$argon2id$")).toBe(true);
    expect(tokenFromMail(email)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("refuse sans acceptation des CGU (400), sans rien créer", async () => {
    const email = newEmail();
    const response = await app.inject({
      method: "POST", url: "/auth/register", payload: { email, password: PASSWORD, accepted_terms: false },
    });
    expect(response.statusCode).toBe(400);
    expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(0);
  });

  it("refuse un email déjà pris, même écrit avec des majuscules (409 email_taken)", async () => {
    const email = newEmail();
    await register(email);
    const response = await register(email.toUpperCase());
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toBe("email_taken");
  });

  it("ne crée aucun compte si le mail ne part pas", async () => {
    const failingApp = await buildTestApp({
      mailer: async () => {
        throw new Error("SMTP injoignable");
      },
    });
    try {
      const email = newEmail();
      const response = await failingApp.inject({
        method: "POST", url: "/auth/register", payload: { email, password: PASSWORD, accepted_terms: true },
      });
      expect(response.statusCode).toBe(500);
      expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(0);
    } finally {
      await failingApp.close();
    }
  });
});

describe("confirmation de l'email", () => {
  it("le lien confirme le compte, puis ne resert pas (422 invalid_token)", async () => {
    const email = newEmail();
    await register(email);
    const token = tokenFromMail(email);
    expect((await verify(token)).statusCode).toBe(204);
    const [stored] = await db.select().from(users).where(eq(users.email, email));
    expect(stored!.emailVerifiedAt).toBeInstanceOf(Date);

    const reused = await verify(token);
    expect(reused.statusCode).toBe(422);
    expect(reused.json().error).toBe("invalid_token");
  });

  it("refuse un jeton inconnu ou expiré (422 invalid_token)", async () => {
    const email = newEmail();
    await register(email);
    const [user] = await db.select().from(users).where(eq(users.email, email));
    const expired = newToken();
    await db.insert(emailVerifications)
      .values({ tokenHash: hashToken(expired), userId: user!.id, expiresAt: new Date(Date.now() - 1000) });

    for (const token of [expired, newToken()]) {
      const response = await verify(token);
      expect(response.statusCode).toBe(422);
      expect(response.json().error).toBe("invalid_token");
    }
  });
});

describe("connexion", () => {
  it("refuse un compte pas encore confirmé (403 email_not_verified)", async () => {
    const email = newEmail();
    await register(email);
    const response = await webLogin(email);
    expect(response.statusCode).toBe(403);
    expect(response.json().error).toBe("email_not_verified");
  });

  it("même réponse pour un mauvais mot de passe et un email inconnu (401 invalid_credentials)", async () => {
    const email = await verifiedAccount();
    for (const response of [await webLogin(email, "mauvais-mot-de-passe"), await webLogin(newEmail())]) {
      expect(response.statusCode).toBe(401);
      expect(response.json().error).toBe("invalid_credentials");
    }
  });

  it("web : pose un cookie HttpOnly, Secure, SameSite=Lax, sans jeton dans la réponse", async () => {
    const email = await verifiedAccount();
    const response = await webLogin(email.toUpperCase());
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    const cookie = String(response.headers["set-cookie"]);
    expect(cookie).toMatch(/^area_session=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");

    const session = response.cookies[0]!.value;
    const me = await app.inject({ method: "GET", url: "/me", cookies: { area_session: session } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email, email_verified: true });
  });

  it("mobile : renvoie un jeton utilisable en Bearer", async () => {
    const email = await verifiedAccount();
    const response = await app.inject({ method: "POST", url: "/auth/token", payload: { email, password: PASSWORD } });
    expect(response.statusCode).toBe(200);
    const { token, expires_at } = response.json();
    expect(new Date(expires_at).getTime()).toBeGreaterThan(Date.now());

    const me = await app.inject({ method: "GET", url: "/me", headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json().email).toBe(email);
  });
});

describe("routes protégées", () => {
  it("refusent une requête sans session ou avec un jeton inconnu (401 unauthorized)", async () => {
    for (const headers of [{}, { authorization: `Bearer ${newToken()}` }]) {
      const response = await app.inject({ method: "GET", url: "/me", headers });
      expect(response.statusCode).toBe(401);
      expect(response.json().error).toBe("unauthorized");
    }
  });

  it("CSRF : avec le cookie, une requête qui modifie exige l'Origin du front (403 invalid_origin)", async () => {
    const email = await verifiedAccount();
    const session = (await webLogin(email)).cookies[0]!.value;
    const logout = (origin?: string) => app.inject({
      method: "POST", url: "/auth/logout", cookies: { area_session: session }, headers: origin ? { origin } : {},
    });

    for (const response of [await logout(), await logout("https://site-malveillant.example")]) {
      expect(response.statusCode).toBe(403);
      expect(response.json().error).toBe("invalid_origin");
    }
    // Les tentatives refusées n'ont rien fait : la session marche encore.
    const me = await app.inject({ method: "GET", url: "/me", cookies: { area_session: session } });
    expect(me.statusCode).toBe(200);

    expect((await logout(TEST_WEB_URL)).statusCode).toBe(204);
  });
});

describe("déconnexion", () => {
  it("web : efface le cookie, et l'ancien jeton ne marche plus", async () => {
    const email = await verifiedAccount();
    const session = (await webLogin(email)).cookies[0]!.value;
    const response = await app.inject({
      method: "POST", url: "/auth/logout", cookies: { area_session: session }, headers: { origin: TEST_WEB_URL },
    });
    expect(response.statusCode).toBe(204);
    expect(response.cookies[0]).toMatchObject({ name: "area_session", value: "" });
    expect(response.cookies[0]!.expires!.getTime()).toBeLessThan(Date.now());

    const me = await app.inject({ method: "GET", url: "/me", cookies: { area_session: session } });
    expect(me.statusCode).toBe(401);
  });

  it("mobile : le jeton Bearer est révoqué tout de suite", async () => {
    const token = await mobileToken(await verifiedAccount());
    const headers = { authorization: `Bearer ${token}` };
    expect((await app.inject({ method: "POST", url: "/auth/logout", headers })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: "/me", headers })).statusCode).toBe(401);
  });
});

describe("renvoyer le mail de confirmation (#126)", () => {
  const resend = (email: string) =>
    app.inject({ method: "POST", url: "/auth/resend-verification", payload: { email } });
  /** Le lien d'il y a 3 minutes : assez vieux pour qu'un nouveau puisse partir. */
  const ageLinks = (email: string) => db.execute(sql`
    UPDATE email_verifications SET expires_at = expires_at - interval '3 minutes'
    WHERE user_id = (SELECT id FROM users WHERE email = ${email})`);
  const mailsTo = (email: string) => sentMails.filter((mail) => mail.to === email).length;

  it("envoie un nouveau lien qui confirme le compte ; l'ancien ne marche plus", async () => {
    const email = newEmail();
    await register(email);
    const first = tokenFromMail(email);
    await ageLinks(email);

    const response = await resend(email.toUpperCase()); // même compte, quelle que soit la casse
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    expect(mailsTo(email)).toBe(2);
    const second = tokenFromMail(email);
    expect(second).not.toBe(first);

    expect((await verify(first)).statusCode).toBe(422);
    expect((await verify(second)).statusCode).toBe(204);
    expect((await webLogin(email)).statusCode).toBe(204);
  });

  it("même réponse que le compte existe ou non, et rien n'est envoyé pour un compte inconnu ou déjà confirmé", async () => {
    const unknown = newEmail();
    const verified = await verifiedAccount();
    await ageLinks(verified);
    const before = sentMails.length;
    for (const email of [unknown, verified]) {
      const response = await resend(email);
      expect(response.statusCode).toBe(204);
      expect(response.body).toBe("");
    }
    expect(sentMails.length).toBe(before);
  });

  it("au plus un lien toutes les 2 minutes pour un même compte", async () => {
    const email = newEmail();
    await register(email);
    const first = tokenFromMail(email);
    expect((await resend(email)).statusCode).toBe(204); // trop tôt : rien n'est envoyé
    expect(mailsTo(email)).toBe(1);
    expect((await verify(first)).statusCode).toBe(204); // le premier lien reste valable
  });

  it("un serveur mail en panne ne change rien à la réponse (204) : rien ne dit que le compte existe", async () => {
    const email = newEmail();
    await register(email);
    await ageLinks(email);
    const broken = await buildTestApp({ mailer: async () => { throw Object.assign(new Error(`refusé : ${email}`), { code: "EENVELOPE" }); } });
    try {
      const response = await broken.inject({ method: "POST", url: "/auth/resend-verification", payload: { email } });
      expect(response.statusCode).toBe(204);
    } finally {
      await broken.close();
    }
  });

  it("refuse un corps hors contrat (400)", async () => {
    for (const payload of [{}, { email: "pas-un-email" }, { email: newEmail(), password: "x" }]) {
      expect((await app.inject({ method: "POST", url: "/auth/resend-verification", payload })).statusCode).toBe(400);
    }
  });
});
