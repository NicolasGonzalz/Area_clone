// Salon Discord sur le serveur de l'utilisateur (#128) : la règle, son cache, le hook du worker et l'activation.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { serviceConnections, triggerStates, users, workflowNodes, workflows } from "../src/db/schema.js";
import { createSession } from "../src/auth/sessions.js";
import { serviceChecks } from "../src/engine/authorize.js";
import { connectedGuild, createDiscordChannelCheck, type DiscordChannelCheck } from "../src/services/discord-channels.js";
import type { DiscordRequest } from "../src/services/discord.js";
import { createTokenCipher } from "../src/shared/token-cipher.js";
import { JobError } from "../src/worker/errors.js";
import type { WorkflowInput } from "../src/workflows/types.js";
import { buildTestApp } from "./helpers/app.js";

const MY_GUILD = "111111111111111111";
const OTHER_GUILD = "222222222222222222";
const MY_CHANNEL = "333333333333333333";
const OTHER_CHANNEL = "444444444444444444";
const DM_CHANNEL = "555555555555555555";

/** Faux Discord : le serveur de chaque salon, chaque appel noté. */
function fakeDiscord(failure?: string) {
  const calls: string[] = [];
  const guilds: Record<string, string | undefined> = { [MY_CHANNEL]: MY_GUILD, [OTHER_CHANNEL]: OTHER_GUILD, [DM_CHANNEL]: undefined };
  const request = (async (path: string) => {
    calls.push(path);
    if (failure) throw new JobError(failure);
    const id = path.replace("/channels/", "");
    if (!(id in guilds)) throw new JobError("discord_channel_not_found");
    return { id, ...(guilds[id] ? { guild_id: guilds[id] } : {}) };
  }) as DiscordRequest;
  return { request, calls };
}

const refusal = (promise: Promise<unknown>) => promise.then(() => "ok", (error: unknown) =>
  error instanceof JobError ? error.code : `inattendu : ${String(error)}`);

describe("règle : le salon doit être sur le serveur connecté par l'utilisateur", () => {
  const check = (request: DiscordRequest, guild: string | null = MY_GUILD, now?: () => number) =>
    createDiscordChannelCheck({ request, guildOf: async () => guild, now });

  it("accepte un salon de son serveur, refuse celui d'un autre serveur et un message privé", async () => {
    const { request } = fakeDiscord();
    expect(await refusal(check(request)("u", MY_CHANNEL))).toBe("ok");
    expect(await refusal(check(request)("u", OTHER_CHANNEL))).toBe("discord_channel_not_owned");
    expect(await refusal(check(request)("u", DM_CHANNEL))).toBe("discord_channel_not_owned");
  });

  it("refuse sans connexion Discord, sans appeler Discord", async () => {
    const { request, calls } = fakeDiscord();
    expect(await refusal(check(request, null)("u", MY_CHANNEL))).toBe("discord_not_connected");
    expect(calls).toEqual([]);
  });

  it("refuse un identifiant qui n'est pas un salon avant toute requête (pas de chemin injecté)", async () => {
    const { request, calls } = fakeDiscord();
    for (const value of ["../users/@me", `${MY_CHANNEL}?x=1`, 42, undefined]) {
      expect(await refusal(check(request)("u", value))).toBe("discord_invalid_channel");
    }
    expect(calls).toEqual([]);
  });

  it("transmet les erreurs de Discord (salon inconnu, panne)", async () => {
    expect(await refusal(check(fakeDiscord().request)("u", "666666666666666666"))).toBe("discord_channel_not_found");
    expect(await refusal(check(fakeDiscord("discord_unreachable").request)("u", MY_CHANNEL))).toBe("discord_unreachable");
  });

  it("garde le serveur d'un salon 10 minutes, mais relit toujours le serveur de l'utilisateur", async () => {
    const { request, calls } = fakeDiscord();
    let clock = 0;
    let userGuild = MY_GUILD;
    const cached = createDiscordChannelCheck({ request, guildOf: async () => userGuild, now: () => clock });
    await cached("u", MY_CHANNEL);
    await cached("u", MY_CHANNEL);
    expect(calls).toHaveLength(1);

    // Reconnecté sur un autre serveur : le salon, même en cache, est refusé.
    userGuild = OTHER_GUILD;
    expect(await refusal(cached("u", MY_CHANNEL))).toBe("discord_channel_not_owned");
    expect(calls).toHaveLength(1);

    clock += 10 * 60_000 + 1;
    userGuild = MY_GUILD;
    await cached("u", MY_CHANNEL);
    expect(calls).toHaveLength(2);
  });

  it("un Discord qui ne répond pas est coupé au délai (service_timeout)", async () => {
    const hanging = (async (_path: string, _schema: unknown, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)))) as DiscordRequest;
    const slow = createDiscordChannelCheck({ request: hanging, guildOf: async () => MY_GUILD, timeoutMs: 20 });
    expect(await refusal(slow("u", MY_CHANNEL))).toBe("service_timeout");
  });
});

describe("hook du worker", () => {
  it("vérifie le salon des nœuds Discord, et rien pour les autres services", async () => {
    const seen: unknown[] = [];
    const authorize = serviceChecks(async (userId, channel) => { seen.push([userId, channel]); });
    await authorize({ userId: "u", service: "discord", type: "send_message", config: { channel_id: MY_CHANNEL, content: "x" } });
    await authorize({ userId: "u", service: "weather", type: "get_weather", config: { city: "Paris" } });
    expect(seen).toEqual([["u", MY_CHANNEL]]);
  });

  it("un refus remonte tel quel, et refuse donc l'appel", async () => {
    const authorize = serviceChecks(async () => { throw new JobError("discord_channel_not_owned"); });
    expect(await refusal(authorize({ userId: "u", service: "discord", type: "new_message", config: { channel_id: OTHER_CHANNEL } })))
      .toBe("discord_channel_not_owned");
  });
});

// ===== Avec la base =====

const createdUsers: string[] = [];
afterEach(async () => {
  for (const id of createdUsers.splice(0)) await db.delete(users).where(eq(users.id, id));
});
afterAll(() => pool.end());

const cipher = createTokenCipher({ id: "test", key: randomBytes(32) });
async function userWithDiscord(guild: string | null, status: "active" | "revoked" = "active") {
  const [user] = await db.insert(users).values({
    email: `discord-${randomUUID()}@area.test`, passwordHash: "x", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "test",
  }).returning({ id: users.id });
  createdUsers.push(user!.id);
  if (guild !== null) {
    await db.insert(serviceConnections).values({
      userId: user!.id, service: "discord", status, accessToken: cipher.encrypt("jeton"), scopes: ["identify", "bot"],
      extra: { guild_id: guild },
    });
  }
  const { token } = await createSession(db, user!.id);
  return { id: user!.id, headers: { authorization: `Bearer ${token}` } };
}

describe("serveur de l'utilisateur, lu dans sa connexion", () => {
  it("lit le guild_id de la connexion Discord active, et rien pour une connexion révoquée ou absente", async () => {
    expect(await connectedGuild((await userWithDiscord(MY_GUILD)).id)).toBe(MY_GUILD);
    expect(await connectedGuild((await userWithDiscord(MY_GUILD, "revoked")).id)).toBeNull();
    expect(await connectedGuild((await userWithDiscord(null)).id)).toBeNull();
  });
});

describe("activation d'un workflow Discord (api)", () => {
  let app: FastifyInstance;
  let check: DiscordChannelCheck;
  beforeAll(async () => {
    // Le vrai catalogue (Discord, Météo), et la vraie règle sur un faux Discord.
    app = await buildTestApp({ discordChannel: (userId, channel, signal) => check(userId, channel, signal) });
  });
  afterAll(() => app.close());

  const workflowOn = (triggerChannel: string, replyChannel: string): WorkflowInput => ({
    name: "Salons",
    trigger: { service: "discord", type: "new_message", config: { channel_id: triggerChannel } },
    steps: [{ key: "node_1", service: "discord", type: "send_message", config: { channel_id: replyChannel, content: "Reçu" } }],
  });

  async function enable(input: WorkflowInput, guild: string | null) {
    const owner = await userWithDiscord(guild);
    const created = await app.inject({ method: "POST", url: "/workflows", headers: owner.headers, payload: input });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    const response = await app.inject({ method: "POST", url: `/workflows/${id}/enable`, headers: owner.headers });
    const [row] = await db.select({ enabled: workflows.enabled }).from(workflows).where(eq(workflows.id, id));
    const states = await db.select().from(triggerStates).innerJoin(workflowNodes, eq(workflowNodes.id, triggerStates.nodeId))
      .where(eq(workflowNodes.workflowId, id));
    return { response, enabled: row!.enabled, states: states.length };
  }

  it("active un workflow dont tous les salons sont sur le serveur de l'utilisateur", async () => {
    check = createDiscordChannelCheck({ request: fakeDiscord().request });
    const { response, enabled, states } = await enable(workflowOn(MY_CHANNEL, MY_CHANNEL), MY_GUILD);
    expect(response.statusCode).toBe(200);
    expect({ enabled, states }).toEqual({ enabled: true, states: 1 });
  });

  it("refuse (422 workflow_invalid) un salon d'un autre serveur, en indiquant le nœud, et ne l'active pas", async () => {
    check = createDiscordChannelCheck({ request: fakeDiscord().request });
    const { response, enabled, states } = await enable(workflowOn(MY_CHANNEL, OTHER_CHANNEL), MY_GUILD);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: "workflow_invalid", details: [{ path: "steps[0].config.channel_id" }] });
    expect({ enabled, states }).toEqual({ enabled: false, states: 0 });
  });

  it("Discord injoignable : 502, le workflow reste désactivé", async () => {
    check = createDiscordChannelCheck({ request: fakeDiscord("discord_unreachable").request });
    const { response, enabled } = await enable(workflowOn(MY_CHANNEL, MY_CHANNEL), MY_GUILD);
    expect(response.statusCode).toBe(502);
    expect(response.json().error).toBe("service_unavailable");
    expect(enabled).toBe(false);
  });

  it("Discord pas connecté : c'est service_not_connected qui répond, sans appeler Discord", async () => {
    const discord = fakeDiscord();
    check = createDiscordChannelCheck({ request: discord.request });
    const { response, enabled } = await enable(workflowOn(MY_CHANNEL, MY_CHANNEL), null);
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("service_not_connected");
    expect(enabled).toBe(false);
    expect(discord.calls).toEqual([]);
  });
});
