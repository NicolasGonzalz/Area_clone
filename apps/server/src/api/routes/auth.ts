// Comptes locaux et sessions : inscription, confirmation, connexion web (cookie) et mobile (jeton), logout, /me.
import type { FastifyInstance, FastifyReply } from "fastify";
import { eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import { users } from "../../db/schema.js";
import { checkPassword, hashPassword } from "../../auth/password.js";
import { createSession, deleteSession } from "../../auth/sessions.js";
import {
  consumeEmailVerification, createEmailVerification, lockAccountOfToken, renewEmailVerification,
} from "../../auth/email-verification.js";
import { TERMS_VERSION } from "../../auth/terms.js";
import type { Mail } from "../../mail/mailer.js";
import type { AppConfig } from "../app.js";
import { SESSION_COOKIE, sessionOf } from "../authenticate.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";
import { webhookSetup } from "../webhook-setup.js";
import { deleteAccount, servicesWithWebhooks } from "../../auth/account.js";
import type { Credentials as ServiceCredentials } from "../../services/types.js";
import { unsubscribeAll } from "../../triggers/subscribe.js";

// Corps déjà validés par le contrat (RegisterInput, Credentials, VerifyEmail).
type Credentials = { email: string; password: string };
type VerifyEmail = { token: string };
type ResendVerification = { email: string };

export const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

// « Marin@Mail.fr » et « marin@mail.fr » sont le même compte.
function normalizeEmail(email: string): string {
  return email.toLowerCase();
}

function toUser(user: typeof users.$inferSelect) {
  return {
    id: user.id,
    email: user.email,
    email_verified: user.emailVerifiedAt !== null,
    created_at: user.createdAt.toISOString(),
  };
}

function verificationMail(to: string, token: string, webUrl: string): Mail {
  const link = new URL("/verify-email", webUrl);
  link.searchParams.set("token", token);
  return {
    to,
    subject: "Confirme ton compte AREA",
    text: `Bienvenue sur AREA !\n\nPour confirmer ton adresse, ouvre ce lien (valable 24 h) :\n${link}\n\n`
      + "Si tu n'as pas créé de compte, ignore ce message.",
  };
}

/** Vérifie les identifiants et ouvre une session. Même réponse pour un email inconnu et un mauvais mot de passe. */
async function logIn({ email, password }: Credentials): Promise<{ token: string; expiresAt: Date }> {
  const [user] = await db.select().from(users).where(eq(users.email, normalizeEmail(email)));
  const valid = await checkPassword(user?.passwordHash ?? null, password);
  if (!user || !valid) throw new ApiError(401, "invalid_credentials", "Email ou mot de passe incorrect");
  if (user.emailVerifiedAt === null) throw new ApiError(403, "email_not_verified", "Compte pas encore confirmé");
  return createSession(db, user.id);
}

/** Routes publiques (`security: []` dans le contrat). */
export function registerAuthRoutes(app: FastifyInstance, config: AppConfig): void {
  app.post<{ Body: Credentials }>("/auth/register",
    { schema: operationSchema("register"), config: { rateLimit: config.authRateLimits.register } }, async (request, reply) => {
    const passwordHash = await hashPassword(request.body.password); // lent : hors de la transaction
    // Compte, jeton et mail réussissent ensemble : si le mail ne part pas, aucun compte n'est créé.
    const user = await db.transaction(async (tx) => {
      const [created] = await tx.insert(users)
        .values({
          email: normalizeEmail(request.body.email), passwordHash,
          termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION,
        })
        .onConflictDoNothing({ target: users.email })
        .returning();
      if (!created) throw new ApiError(409, "email_taken", "Un compte existe déjà avec cet email");
      const token = await createEmailVerification(tx, created.id);
      await config.mailer(verificationMail(created.email, token, config.webUrl));
      return created;
    });
    return reply.code(201).send(toUser(user));
  });

  app.post<{ Body: VerifyEmail }>("/auth/verify-email", { schema: operationSchema("verifyEmail") }, async (request, reply) => {
    await db.transaction(async (tx) => {
      // Le compte est verrouillé AVANT le jeton, dans le même ordre que le renvoi du lien : sinon un clic sur le lien
      // pendant une demande de renvoi pourrait bloquer les deux transactions l'une contre l'autre.
      await lockAccountOfToken(tx, request.body.token);
      const userId = await consumeEmailVerification(tx, request.body.token);
      if (userId === null) throw new ApiError(422, "invalid_token", "Lien de confirmation inconnu, déjà utilisé ou expiré");
      await tx.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
    });
    return reply.code(204).send();
  });

  // Nouveau lien de confirmation (#126). Toujours 204 : la réponse ne dit pas si un compte existe pour cet email.
  app.post<{ Body: ResendVerification }>("/auth/resend-verification",
    { schema: operationSchema("resendVerification"), config: { rateLimit: config.authRateLimits.resend } },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const renewed = await db.transaction(async (tx) => {
        // Verrouillé : deux demandes simultanées ne créent pas deux liens.
        const [user] = await tx.select({ id: users.id, email: users.email, verifiedAt: users.emailVerifiedAt })
          .from(users).where(eq(users.email, email)).for("update");
        if (!user || user.verifiedAt !== null) return null; // inconnu ou déjà confirmé : rien n'est envoyé
        const token = await renewEmailVerification(tx, user.id);
        return token === null ? null : { to: user.email, token };
      });
      if (renewed) {
        // Envoyé sans attendre la réponse du serveur mail : la durée de la requête ne trahit pas un compte existant.
        // Un échec est journalisé (sans l'adresse) ; l'utilisateur pourra redemander un lien.
        config.mailer(verificationMail(renewed.to, renewed.token, config.webUrl)).catch((error: unknown) => {
          // Le code de nodemailer (ECONNECTION, EENVELOPE…) suffit ; son message peut contenir l'adresse.
          const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "inconnu";
          request.log.error({ code }, "mail de confirmation non envoyé");
        });
      }
      return reply.code(204).send();
    });

  // Web : le jeton part dans un cookie HttpOnly, jamais dans le corps (inaccessible au JavaScript de la page).
  app.post<{ Body: Credentials }>("/auth/login",
    { schema: operationSchema("login"), config: { rateLimit: config.authRateLimits.login } }, async (request, reply: FastifyReply) => {
    const session = await logIn(request.body);
    return reply.setCookie(SESSION_COOKIE, session.token, { ...COOKIE_OPTIONS, expires: session.expiresAt }).code(204).send();
  });

  // Mobile : le jeton est renvoyé, l'application le garde et l'envoie en `Authorization: Bearer`.
  app.post<{ Body: Credentials }>("/auth/token",
    { schema: operationSchema("createToken"), config: { rateLimit: config.authRateLimits.token } }, async (request) => {
    const session = await logIn(request.body);
    return { token: session.token, expires_at: session.expiresAt.toISOString() };
  });
}

/** Routes protégées : à enregistrer dans le contexte qui contrôle la session (voir app.ts). */
export function registerSessionRoutes(app: FastifyInstance, config: AppConfig): void {
  app.post("/auth/logout", { schema: operationSchema("logout") }, async (request, reply) => {
    await deleteSession(db, sessionOf(request).token);
    return reply.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS).code(204).send();
  });

  app.get("/me", { schema: operationSchema("getMe") }, async (request) => {
    const [user] = await db.select().from(users).where(eq(users.id, sessionOf(request).userId));
    if (!user) throw new Error("Session valide sans utilisateur"); // impossible : la cascade supprime ses sessions
    return toUser(user);
  });

  app.delete("/me", { schema: operationSchema("deleteMe") }, async (request, reply) => {
    const { userId } = sessionOf(request);
    const setup = webhookSetup(config);
    // Les jetons sont lus AVANT la suppression : ils servent ensuite à retirer les webhooks chez les services.
    const credentials = new Map<string, ServiceCredentials>();
    for (const id of await servicesWithWebhooks(db, userId)) {
      const service = config.services.find((candidate) => candidate.id === id);
      if (!service) continue;
      try {
        credentials.set(id, await setup.credentialsFor(userId, service));
      } catch {
        credentials.set(id, null); // jeton illisible : le compte est supprimé quand même, le webhook restera
      }
    }

    const removed = await db.transaction((tx) => deleteAccount(tx, userId));
    if (removed && removed.length > 0) {
      await unsubscribeAll({ ...setup, credentialsFor: async (_owner, service) => credentials.get(service.id) ?? null },
        userId, removed, (message) => request.log.warn(message));
    }
    // Déjà supprimé par une requête simultanée : le résultat voulu est atteint, même réponse.
    return reply.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS).code(204).send();
  });
}