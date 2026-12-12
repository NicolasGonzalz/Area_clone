// Identifiants passés aux services par le moteur et le polling : le jeton OAuth de la connexion de l'utilisateur,
// déchiffré au dernier moment (SEC-CRYPTO, doc/adr/0012-chiffrement-des-jetons.md). Le jeton en clair ne quitte
// jamais l'appel au service : il n'est ni journalisé ni écrit dans un run.
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { serviceConnections } from "../db/schema.js";
import type { Credentials, Service } from "../services/types.js";
import type { TokenCipher } from "../shared/token-cipher.js";
import { JobError } from "../worker/errors.js";

export type CredentialsLookup = (userId: string, service: Service) => Promise<Credentials>;

/** Le service appelle-t-il son API avec le jeton de l'utilisateur ? Non pour une clé globale ou un bot (Discord). */
const needsUserToken = (service: Service) => service.auth === "oauth2" && service.usesUserToken !== false;

/**
 * Par défaut : null pour un service à clé globale. Un service OAuth2 échoue avec `credentials_not_configured` :
 * le worker doit brancher connectionCredentials, et un oubli doit se voir au lieu d'appeler le service sans jeton.
 */
export const noUserCredentials: CredentialsLookup = async (_userId, service) => {
  if (!needsUserToken(service)) return null;
  throw new JobError("credentials_not_configured");
};

/**
 * Le jeton de la connexion active de l'utilisateur, déchiffré, ou null s'il n'en a pas (le service échoue alors
 * avec son propre code, ex. `github_not_connected`). Rien pour un service à clé globale.
 */
export function connectionCredentials(cipher: Pick<TokenCipher, "decrypt">): CredentialsLookup {
  return async (userId, service) => {
    if (!needsUserToken(service)) return null;
    const [connection] = await db
      .select({ accessToken: serviceConnections.accessToken })
      .from(serviceConnections)
      .where(and(
        eq(serviceConnections.userId, userId), eq(serviceConnections.service, service.id),
        eq(serviceConnections.status, "active"),
      ));
    if (!connection) return null;
    try {
      return { accessToken: cipher.decrypt(connection.accessToken) };
    } catch {
      // Clé retirée de TOKEN_ENCRYPTION_OLD_KEYS ou valeur modifiée en base : un code stable, jamais le détail.
      throw new JobError("credentials_unreadable");
    }
  };
}
