// Fournisseurs OAuth2 des services connectables (#25) : où envoyer l'utilisateur, où échanger le code.
// Ajouter un service : écrire son OAuthProvider ici, le lire dans providersFromEnv,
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

/**
 * GitHub (OAuth App) : le jeton de l'utilisateur sert à tous les appels. `repo` pour lire et créer des issues, y
 * compris sur un dépôt privé ; `admin:repo_hook` pour créer et supprimer le webhook des déclencheurs.
 * Le jeton d'une OAuth App GitHub n'expire pas : pas de refresh token.
 */
export function githubProvider(clientId: string, clientSecret: string): OAuthProvider {
  return {
    service: "github",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scopes: ["repo", "admin:repo_hook"],
    clientId,
    clientSecret,
  };
}

/** Les identifiants d'un fournisseur dans l'environnement, ou null. Un seul des deux est une erreur de configuration. */
function credentialsFromEnv(prefix: string): { clientId: string; clientSecret: string } | null {
  const clientId = process.env[`${prefix}_CLIENT_ID`];
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
  if (Boolean(clientId) !== Boolean(clientSecret)) {
    throw new Error(`${prefix}_CLIENT_ID et ${prefix}_CLIENT_SECRET vont ensemble : renseigne les deux, ou aucun`);
  }
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Les fournisseurs dont les identifiants sont dans l'environnement. Sans eux, le service ne se connecte pas (404). */
export function providersFromEnv(): OAuthProvider[] {
  const providers: OAuthProvider[] = [];
  const discord = credentialsFromEnv("DISCORD");
  if (discord) providers.push(discordProvider(discord.clientId, discord.clientSecret));
  const github = credentialsFromEnv("GITHUB");
  if (github) providers.push(githubProvider(github.clientId, github.clientSecret));
  return providers;
}
