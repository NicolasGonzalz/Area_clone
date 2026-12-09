// Vérification manuelle du service Discord contre le vrai Discord (pas lancée par la CI).
// Usage, depuis apps/server :
//   npx tsx --env-file=.env test/manual/discord.smoke.ts [channel_id]               lecture seule
//   npx tsx --env-file=.env test/manual/discord.smoke.ts [channel_id] --send "texte" poste aussi un message
// Le salon par défaut est DISCORD_TEST_CHANNEL_ID. Le jeton est lu dans DISCORD_BOT_TOKEN et n'est jamais affiché.
import { callService } from "../../src/services/call.js";
import { createDiscordService } from "../../src/services/discord.js";
import type { PollingAction, Reaction } from "../../src/services/types.js";
import { describeError } from "../../src/worker/errors.js";

const args = process.argv.slice(2);
const sendIndex = args.indexOf("--send");
const textToSend = sendIndex >= 0 ? args[sendIndex + 1] : undefined;
const channelId = (args[0] && args[0] !== "--send" ? args[0] : undefined) ?? process.env.DISCORD_TEST_CHANNEL_ID ?? "";

const service = createDiscordService();
const newMessage = service.actions.find((a) => a.type === "new_message") as PollingAction;
const sendMessage = service.reactions.find((r) => r.type === "send_message") as Reaction;
const context = (signal: AbortSignal) => ({ credentials: null, signal });

async function check(label: string, run: (signal: AbortSignal) => Promise<unknown>) {
  try {
    const result = await callService(run);
    console.log(`${label} :`, JSON.stringify(result, null, 2));
    return result;
  } catch (error) {
    console.log(`${label} : échec — ${describeError(error)}`);
    process.exitCode = 1;
    return undefined;
  }
}

// 1. Baseline : le curseur part du message le plus récent.
const baseline = await check("new_message, premier poll", (signal) => newMessage.poll({ channel_id: channelId }, null, context(signal))) as
  { cursor: string } | undefined;

// 2. Poll suivant depuis un curseur un peu plus ancien : relit les derniers messages des personnes.
if (baseline) {
  const earlier = (BigInt(baseline.cursor) - (1n << 22n) * 3_600_000n).toString(); // une heure avant
  await check("new_message, messages de la dernière heure", (signal) => newMessage.poll({ channel_id: channelId }, earlier, context(signal)));
}

// 3. Envoi, seulement si demandé explicitement.
if (textToSend) {
  await check("send_message", (signal) => sendMessage.execute({ channel_id: channelId, content: textToSend }, context(signal)));
}
