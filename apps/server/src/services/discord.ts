// Service Discord, par un bot unique (doc/adr/0004-services-calendar-et-discord-bot.md).
// Le jeton du bot est global (DISCORD_BOT_TOKEN) : c'est toujours le bot qui lit et poste. L'utilisateur
// connecte Discord par OAuth2 pour inviter le bot sur son serveur ; son propre jeton ne sert pas aux appels.
//
// Sécurité : le bot est présent sur les serveurs de tous les utilisateurs. Le `channel_id` d'un workflow doit
// donc appartenir au serveur de l'utilisateur, ce que ce service ne peut pas savoir seul (il ne connaît pas
// l'utilisateur). C'est à l'api de le vérifier à l'enregistrement, en refusant toute référence `{{ }}` dans
// `channel_id`, et au worker de le revérifier à l'exécution (#128, doc/schema-db.md, section 6).
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { JobError } from "../worker/errors.js";
import type { CallContext, Occurrence, PollingAction, Reaction, Service } from "./types.js";

const API_URL = "https://discord.com/api/v10";
// Discord exige ce format d'en-tête pour les bots : « DiscordBot (url, version) ».
const USER_AGENT = "DiscordBot (https://discord.com/developers/docs, 1.0)";
/** Types de message écrits par des personnes : message normal (0) et réponse (19). Les messages système sont ignorés. */
const USER_MESSAGE_TYPES = new Set([0, 19]);
/** Attente maximale acceptée sur un 429 avant de réessayer une fois : l'appel entier reste sous les 10 s de callService. */
const MAX_RETRY_AFTER_MS = 5_000;

export type DiscordDependencies = {
  /** Client HTTP, remplacé dans les tests. */
  fetch?: typeof fetch;
  /** Jeton du bot, lu à chaque appel : l'api peut démarrer et publier le catalogue sans lui. */
  botToken?: () => string | undefined;
};

// Codes d'erreur stables, stockés tels quels sur le job (voir src/worker/errors.ts).
const HTTP_ERRORS: Record<number, string> = {
  400: "discord_bad_request",
  401: "discord_unauthorized",
  403: "discord_forbidden",
  404: "discord_channel_not_found",
  429: "discord_rate_limited",
};

export const channelId = z.string().regex(/^\d{17,20}$/);

const message = z.object({
  id: z.string().regex(/^\d+$/),
  type: z.number(),
  content: z.string(),
  channel_id: z.string(),
  timestamp: z.string(),
  author: z.object({ id: z.string(), username: z.string(), bot: z.boolean().optional() }),
  webhook_id: z.string().optional(),
});
// Une liste est d'abord lue avec le seul `id` : un message de forme inattendue est ignoré au lieu de bloquer
// tout le salon, et le curseur avance quand même au-delà.
const messageIds = z.array(z.looseObject({ id: z.string().regex(/^\d+$/) }));

/**
 * Revalide le salon juste avant de l'insérer dans l'URL. Le schéma `params` le vérifie déjà à l'enregistrement,
 * mais une config qui arriverait ici sans être revalidée (référence `{{ }}` résolue, base modifiée) pourrait,
 * avec `../` ou `?`, viser une autre route de l'API Discord avec le jeton du bot.
 */
export function checkedChannel(value: unknown): string {
  const parsed = channelId.safeParse(value);
  if (!parsed.success) throw new JobError("discord_invalid_channel");
  return parsed.data;
}

/** Délai demandé par Discord sur un 429 (en-tête `retry-after`, en secondes), en millisecondes. */
function retryAfterMs(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  if (header === null || header.trim() === "") return undefined; // absent : Number(null) vaudrait 0
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : undefined;
}

const text = (fr: string, en: string) => ({ fr, en });

/** Nonce Discord (25 caractères au plus) tiré de la clé d'idempotence : la même clé donne toujours le même nonce. */
export function discordNonce(idempotencyKey: string): string {
  return createHash("sha256").update(idempotencyKey).digest("base64url").slice(0, 25);
}

/** Appel à l'API Discord avec le jeton du bot, réponse validée par `schema`. */
export type DiscordRequest = <T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, body?: unknown) => Promise<T>;

/** Le client HTTP du bot, partagé par le service et par la vérification des salons (src/services/discord-channels.ts). */
export function createDiscordClient(dependencies: DiscordDependencies = {}): DiscordRequest {
  const fetchImpl = dependencies.fetch ?? fetch;
  const botToken = dependencies.botToken ?? (() => process.env.DISCORD_BOT_TOKEN);

  /**
   * Appelle l'API Discord et valide la réponse. Les erreurs ne contiennent jamais le jeton.
   * Sur un 429 avec un délai court, attend ce délai et réessaie une fois : une rafale d'envois vers un même
   * salon ne perd pas de message. Au-delà, ou au second 429, l'appel échoue avec `discord_rate_limited`.
   */
  async function request<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, body?: unknown, retried = false): Promise<T> {
    const token = botToken();
    if (!token) throw new JobError("discord_not_configured");

    let response: Response;
    try {
      response = await fetchImpl(`${API_URL}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bot ${token}`,
          "user-agent": USER_AGENT,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw error; // délai dépassé ou arrêt : callService donne la raison
      throw new JobError("discord_unreachable");
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined); // libère la connexion sans lire le corps
      const wait = response.status === 429 ? retryAfterMs(response) : undefined;
      if (wait !== undefined && wait <= MAX_RETRY_AFTER_MS && !retried) {
        await sleep(wait, undefined, { signal });
        return request(path, schema, signal, body, true);
      }
      throw new JobError(HTTP_ERRORS[response.status] ?? "discord_unavailable");
    }

    const data: unknown = await response.json().catch(() => undefined);
    if (signal.aborted) throw signal.reason; // annulé pendant la lecture du corps : ce n'est pas une réponse invalide
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new JobError("discord_bad_response");
    return parsed.data;
  }
  return (path, schema, signal, body) => request(path, schema, signal, body);
}

export function createDiscordService(dependencies: DiscordDependencies = {}): Service {
  const request = createDiscordClient(dependencies);

  const newMessageParams = z.strictObject({ channel_id: channelId });
  const newMessage: PollingAction<typeof newMessageParams> = {
    mode: "polling",
    type: "new_message",
    pollIntervalMs: 15_000, // une requête par salon toutes les 15 s, loin des limites de Discord
    name: text("Nouveau message dans un salon", "New message in a channel"),
    description: text(
      "Se déclenche pour chaque message texte posté par une personne dans le salon. Les messages des bots, les messages système et ceux sans texte (pièce jointe seule) sont ignorés.",
      "Fires for each text message posted by a person in the channel. Bot messages, system messages and messages without text (attachment only) are ignored.",
    ),
    params: newMessageParams,
    literalParams: ["channel_id"],
    outputs: [
      { key: "content", type: "string", description: text("Texte du message", "Message text") },
      { key: "author", type: "string", description: text("Nom de l'auteur", "Author name") },
      { key: "author_id", type: "string", description: text("Identifiant de l'auteur", "Author id") },
      { key: "message_id", type: "string", description: text("Identifiant du message", "Message id") },
      { key: "channel_id", type: "string", description: text("Identifiant du salon", "Channel id") },
      { key: "timestamp", type: "string", description: text("Date d'envoi (ISO 8601)", "Sent at (ISO 8601)") },
    ],
    async poll(config, cursor, { signal }: CallContext) {
      const channel = checkedChannel(config.channel_id);

      // Premier poll : le curseur part du message le plus récent ; dans un salon vide, de « 0 », donc le poll
      // suivant lira tout ce qui aura été posté depuis. Cet appel vérifie aussi que le bot a accès au salon.
      // Un curseur illisible (base modifiée à la main) est traité de même plutôt que d'échouer à chaque poll.
      if (typeof cursor !== "string" || !/^\d+$/.test(cursor)) {
        const [latest] = await request(`/channels/${channel}/messages?limit=1`, messageIds, signal);
        return { cursor: latest?.id ?? "0", occurrences: [] };
      }

      const listed = await request(`/channels/${channel}/messages?after=${cursor}&limit=100`, messageIds, signal);
      // Du plus ancien au plus récent. Les identifiants dépassent 2^53 : comparaison en BigInt.
      listed.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));

      const occurrences: Occurrence[] = [];
      for (const raw of listed) {
        const parsed = message.safeParse(raw);
        if (!parsed.success) continue; // forme inattendue : ignoré, le curseur passe quand même
        const m = parsed.data;
        if (!USER_MESSAGE_TYPES.has(m.type) || m.author.bot || m.webhook_id || m.content === "") continue;
        occurrences.push({
          externalId: m.id,
          output: {
            content: m.content,
            author: m.author.username,
            author_id: m.author.id,
            message_id: m.id,
            channel_id: m.channel_id,
            timestamp: m.timestamp,
          },
        });
      }
      // Le curseur avance sur tous les messages lus, ignorés compris. S'il y en avait plus de 100,
      // le poll suivant reprend à partir du dernier.
      return { cursor: listed.at(-1)?.id ?? cursor, occurrences };
    },
  };

  const sendMessageParams = z.strictObject({
    channel_id: channelId,
    // Discord refuse un message vide ou fait seulement d'espaces : refusé dès l'enregistrement.
    content: z.string().min(1).max(2000).regex(/\S/),
  });
  const sendMessage: Reaction<typeof sendMessageParams> = {
    type: "send_message",
    name: text("Envoyer un message", "Send a message"),
    description: text(
      "Le bot poste le texte dans le salon. Aucune mention ne notifie personne (@everyone, @here, rôles, membres).",
      "The bot posts the text in the channel. No mention notifies anyone (@everyone, @here, roles, members).",
    ),
    params: sendMessageParams,
    literalParams: ["channel_id"],
    outputs: [
      { key: "message_id", type: "string", description: text("Identifiant du message envoyé", "Sent message id") },
      { key: "channel_id", type: "string", description: text("Identifiant du salon", "Channel id") },
    ],
    async execute(config, { signal, idempotencyKey }: CallContext) {
      const channel = checkedChannel(config.channel_id);
      // `allowed_mentions` vide : un texte venu d'un mail ou d'un autre service ne peut notifier personne.
      const sent = await request(`/channels/${channel}/messages`, message, signal, {
        content: config.content,
        allowed_mentions: { parse: [] },
        // Idempotence (ENG-RETRY) : avec `enforce_nonce`, si le bot a déjà posté un message avec ce nonce dans les
        // dernières minutes, Discord renvoie ce message au lieu d'en créer un second. Un essai repris après un worker
        // tué entre l'envoi et l'enregistrement ne poste donc pas deux fois.
        ...(idempotencyKey === undefined ? {} : { nonce: discordNonce(idempotencyKey), enforce_nonce: true }),
      });
      return { message_id: sent.id, channel_id: sent.channel_id };
    },
  };

  return {
    id: "discord",
    name: text("Discord", "Discord"),
    auth: "oauth2", // l'utilisateur invite le bot par OAuth2 ; les appels passent par le jeton du bot
    usesUserToken: false,
    actions: [newMessage],
    reactions: [sendMessage],
  };
}
