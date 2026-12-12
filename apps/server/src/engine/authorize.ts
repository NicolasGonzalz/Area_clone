// Vérifications propres aux services, faites par le worker avant chaque appel (hook `authorize` du moteur et du
// polling). Une JobError refuse l'appel : le run ou le poll échoue avec ce code, rien n'est envoyé au service.
import { discordChannelOf, type DiscordChannelCheck } from "../services/discord-channels.js";
import type { NodeCheck } from "./run.js";

/** Discord : le salon doit être sur le serveur de l'utilisateur (#128). */
export function serviceChecks(discordChannel: DiscordChannelCheck): (check: NodeCheck) => Promise<void> {
  return async ({ userId, service, config }) => {
    const channel = discordChannelOf(service, config);
    if (channel !== undefined) await discordChannel(userId, channel);
  };
}
