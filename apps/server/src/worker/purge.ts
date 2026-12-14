// Purge des jetons expirés (#127) : sessions, liens de confirmation d'email, logins et connexions OAuth en cours,
// codes d'échange du mobile. Ils sont déjà refusés à la lecture (`expires_at > now()`) : la purge évite seulement
// qu'ils s'accumulent. Tâche périodique du worker, sans effet de bord si elle tourne deux fois.
import { and, inArray, isNull, lte, notExists, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { emailVerifications, oauthStates, oidcExchangeCodes, sessions, users } from "../db/schema.js";
import { EMAIL_VERIFICATION_DURATION_MS } from "../auth/email-verification.js";

/**
 * Les demandes de login ou de connexion expirées sont gardées un jour : un retour tardif de Google les lit encore pour
 * savoir à quel client (web ou application) renvoyer l'erreur (src/auth/oidc.ts, consumeLoginState).
 */
const OAUTH_STATE_GRACE = sql`interval '1 day'`;

/**
 * Comptes jamais confirmés, dont aucun lien n'est encore valable : supprimés. Sans ça, un mail perdu bloquerait
 * l'adresse pour toujours (réinscription refusée, email_taken), et n'importe qui pourrait réserver l'adresse d'un autre
 * en s'inscrivant avec. Un tel compte n'a rien : il n'a jamais pu se connecter. Il a au moins la durée d'un lien.
 */
async function purgeUnverifiedUsers(): Promise<number> {
  const validLink = db.select({ id: emailVerifications.tokenHash }).from(emailVerifications)
    .where(and(sql`${emailVerifications.userId} = ${users.id}`, sql`${emailVerifications.expiresAt} > now()`));
  // SKIP LOCKED : un compte verrouillé par un renvoi du lien en cours (POST /auth/resend-verification) est laissé pour
  // le passage suivant. Sinon la suppression, décidée avant que le nouveau lien soit enregistré, l'emporterait
  // quand même, et le mail partirait avec un lien mort.
  const stale = db.select({ id: users.id }).from(users).where(and(
    isNull(users.emailVerifiedAt),
    lte(users.createdAt, sql`now() - ${EMAIL_VERIFICATION_DURATION_MS} * interval '1 millisecond'`),
    notExists(validLink),
  )).for("update", { skipLocked: true });
  const deleted = await db.delete(users).where(inArray(users.id, stale)).returning({ id: users.id });
  return deleted.length;
}

/** Supprime les lignes expirées des 4 tables et les comptes jamais confirmés, et renvoie le nombre supprimé par table. */
export async function purgeExpiredTokens(): Promise<Record<string, number>> {
  // Une requête courte par table, hors transaction : aucune ligne valide n'est jamais touchée.
  const now = sql`now()`;
  return {
    sessions: (await db.delete(sessions).where(lte(sessions.expiresAt, now)).returning({ hash: sessions.tokenHash })).length,
    email_verifications: (await db.delete(emailVerifications).where(lte(emailVerifications.expiresAt, now))
      .returning({ hash: emailVerifications.tokenHash })).length,
    oauth_states: (await db.delete(oauthStates).where(lte(oauthStates.expiresAt, sql`now() - ${OAUTH_STATE_GRACE}`))
      .returning({ hash: oauthStates.stateHash })).length,
    oidc_exchange_codes: (await db.delete(oidcExchangeCodes).where(lte(oidcExchangeCodes.expiresAt, now))
      .returning({ hash: oidcExchangeCodes.codeHash })).length,
    unverified_users: await purgeUnverifiedUsers(),
  };
}
