// Vérification « ce salon Discord appartient au serveur de l'utilisateur » (#128, doc/schema-db.md, section 6).
//
// Le bot est présent sur les serveurs de tous les utilisateurs : sans cette vérification, un workflow pourrait lire
// ou poster dans le salon d'un autre. Le serveur de l'utilisateur est le `guild_id` gardé à la connexion OAuth2
// (colonne `extra`), lu dans la réponse d'échange du jeton, jamais dans un paramètre renvoyé par le navigateur.
// Le serveur d'un salon est lu chez Discord (GET /channels/{id}) avec le jeton du bot.
//
// Utilisée par l'api à l'activation (refus 422) et par le worker avant chaque appel à Discord : l'utilisateur peut
// reconnecter Discord sur un autre serveur après l'activation. Un salon, lui, ne change jamais de serveur : son
// serveur est gardé en cache quelques minutes, celui de l'utilisateur est relu en base à chaque fois.
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.js";
import { serviceConnections } from "../db/schema.js";
import { JobError } from "../worker/errors.js";
import { callService } from "./call.js";
import { checkedChannel, createDiscordClient, type DiscordDependencies, type DiscordRequest } from "./discord.js";

/** Lève une JobError si le salon n'est pas sur le serveur Discord de l'utilisateur. */
export type DiscordChannelCheck = (userId: string, channelId: unknown, signal?: AbortSignal) => Promise<void>;

/** Durée pendant laquelle le serveur d'un salon est gardé en mémoire. */
const CHANNEL_CACHE_MS = 10 * 60_000;
const CHANNEL_CACHE_SIZE = 1_000;

// `guild_id` est absent pour un salon privé (message direct avec le bot) : il n'appartient à aucun serveur.
const channel = z.looseObject({ id: z.string(), guild_id: z.string().optional() });

/** Le `guild_id` gardé à la connexion Discord active de l'utilisateur, ou null. */
export async function connectedGuild(userId: string): Promise<string | null> {
  const [connection] = await db.select({ extra: serviceConnections.extra }).from(serviceConnections)
    .where(and(
      eq(serviceConnections.userId, userId), eq(serviceConnections.service, "discord"),
      eq(serviceConnections.status, "active"),
    ));
  const guild = (connection?.extra as { guild_id?: unknown } | null | undefined)?.guild_id;
  return typeof guild === "string" ? guild : null;
}

export type DiscordChannelCheckOptions = DiscordDependencies & {
  /** Client HTTP du bot ; par défaut, celui de src/services/discord.ts. */
  request?: DiscordRequest;
  /** Serveur de l'utilisateur ; par défaut, lu dans sa connexion Discord. */
  guildOf?: (userId: string) => Promise<string | null>;
  /** Délai de l'appel à Discord (10 s par défaut, comme tout appel à un service). */
  timeoutMs?: number;
  now?: () => number;
};

export function createDiscordChannelCheck(options: DiscordChannelCheckOptions = {}): DiscordChannelCheck {
  const request = options.request ?? createDiscordClient(options);
  const guildOf = options.guildOf ?? connectedGuild;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { guild: string | null; until: number }>();

  async function channelGuild(id: string, signal?: AbortSignal): Promise<string | null> {
    const cached = cache.get(id);
    if (cached && cached.until > now()) return cached.guild;
    const found = await callService((callSignal) => request(`/channels/${id}`, channel, callSignal),
      { timeoutMs: options.timeoutMs, signal });
    const guild = found.guild_id ?? null;
    cache.delete(id); // réinsérée à la fin : le plus ancien est toujours le premier de la Map
    cache.set(id, { guild, until: now() + CHANNEL_CACHE_MS });
    if (cache.size > CHANNEL_CACHE_SIZE) cache.delete(cache.keys().next().value!);
    return guild;
  }

  return async (userId, channelId, signal) => {
    const id = checkedChannel(channelId);
    const userGuild = await guildOf(userId);
    if (userGuild === null) throw new JobError("discord_not_connected");
    // 404 : salon inconnu ou invisible pour le bot (discord_channel_not_found), levé par le client.
    if ((await channelGuild(id, signal)) !== userGuild) throw new JobError("discord_channel_not_owned");
  };
}

/** Les nœuds Discord dont le salon est à vérifier : tous ceux qui ont un `channel_id`. */
export function discordChannelOf(service: string, config: unknown): unknown {
  if (service !== "discord" || config === null || typeof config !== "object") return undefined;
  return (config as { channel_id?: unknown }).channel_id;
}
