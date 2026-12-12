// Purge des jetons expirés (#127) : sessions, liens de confirmation d'email, logins et connexions OAuth en cours,
// codes d'échange du mobile. Ils sont déjà refusés à la lecture (`expires_at > now()`) : la purge évite seulement
// qu'ils s'accumulent. Tâche périodique du worker, sans effet de bord si elle tourne deux fois.
import { lte, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { emailVerifications, oauthStates, oidcExchangeCodes, sessions } from "../db/schema.js";

/**
 * Les demandes de login ou de connexion expirées sont gardées un jour : un retour tardif de Google les lit encore pour
 * savoir à quel client (web ou application) renvoyer l'erreur (src/auth/oidc.ts, consumeLoginState).
 */
const OAUTH_STATE_GRACE = sql`interval '1 day'`;

/** Supprime les lignes expirées des 4 tables, et renvoie le nombre supprimé par table. */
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
  };
}
