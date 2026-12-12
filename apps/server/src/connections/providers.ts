// Fournisseurs OAuth2 des services connectables (#25) : où envoyer l'utilisateur, où échanger le code.
// Ajouter un service (ex. GitHub, #90) : écrire son OAuthProvider ici, le lire dans providersFromEnv,
// et déclarer l'adresse de retour `<WEB_URL>/api/connections/<service>/callback` chez le fournisseur.
import { z } from "zod";

export type OAuthProvider = {
  /** Id du service dans le catalogue (/about.json). */
  service: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  clientId: string;
  clientSecret: string;
  /** Paramètres propres au fournisseur, ajoutés à l'URL d'autorisation. */
  authorizeParams?: Record<string, string>;
  /** Données NON secrètes à garder de la réponse d'échange (colonne `extra`). Lève si elles manquent. */
  extra?: (tokenResponse: unknown) => Record<string, unknown>;
};

// Permissions du bot invité, rien de plus : voir les salons (1 << 10), envoyer des messages (1 << 11),
// lire l'historique (1 << 16).
const DISCORD_BOT_PERMISSIONS = String((1 << 10) | (1 << 11) | (1 << 16));

// Le serveur où le bot a été invité est dans la réponse d'échange, que seul notre serveur reçoit.
// Jamais le `guild_id` de l'URL de retour : le navigateur peut le modifier.
const discordGuild = z.object({ guild: z.object({ id: z.string().regex(/^\d{17,20}$/) }) });

/** Discord : l'utilisateur invite notre bot sur son serveur (doc/adr/0004-services-calendar-et-discord-bot.md). */
export function discordProvider(clientId: string, clientSecret: string): OAuthProvider {
  return {
    service: "discord",
    authorizeUrl: "https://discord.com/oauth2/authorize",
    tokenUrl: "https://discord.com/api/v10/oauth2/token",
    scopes: ["identify", "bot"],
    clientId,
    clientSecret,
    authorizeParams: { permissions: DISCORD_BOT_PERMISSIONS },
    extra: (response) => ({ guild_id: discordGuild.parse(response).guild.id }),
  };
}

/** Les fournisseurs dont les identifiants sont dans l'environnement. Sans eux, le service ne se connecte pas (404). */
export function providersFromEnv(): OAuthProvider[] {
  const providers: OAuthProvider[] = [];
  const { DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: clientSecret } = process.env;
  // Un seul des deux : c'est une erreur de configuration, pas un choix.
  if (Boolean(clientId) !== Boolean(clientSecret)) {
    throw new Error("DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET vont ensemble : renseigne les deux, ou aucun");
  }
  if (clientId && clientSecret) providers.push(discordProvider(clientId, clientSecret));
  return providers;
}
