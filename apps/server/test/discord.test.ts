// Service Discord avec un faux fetch : aucun appel réseau, aucun vrai jeton.
import { describe, expect, it } from "vitest";
import { Ajv2020 } from "ajv/dist/2020.js";
import { buildCatalog } from "../src/services/catalog.js";
import { callService } from "../src/services/call.js";
import { createDiscordService, discordNonce } from "../src/services/discord.js";
import { services } from "../src/services/registry.js";
import type { PollingAction, Reaction } from "../src/services/types.js";
import { JobError } from "../src/worker/errors.js";
import { testContext } from "./helpers/test-service.js";

const TOKEN = "test-bot-token.ABCDEF.0123456789";
const CHANNEL = "123456789012345678"; // identifiant fictif

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> } | Error | ((signal: AbortSignal) => Promise<Response>);
type Sent = { url: URL; method: string; headers: Record<string, string>; body: unknown; signal: AbortSignal | undefined };

/** Service Discord branché sur un faux fetch qui renvoie les réponses dans l'ordre et garde les requêtes. */
function setup(replies: Reply[], token: string | null = TOKEN) { // null = jeton absent
  const requests: Sent[] = [];
  const fakeFetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
    requests.push({
      url: new URL(String(input)),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      signal: init?.signal ?? undefined,
    });
    const reply = replies.shift() ?? { body: [] };
    if (reply instanceof Error) throw reply;
    if (typeof reply === "function") return reply(init!.signal!);
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200, headers: reply.headers });
  }) as typeof fetch;
  const service = createDiscordService({ fetch: fakeFetch, botToken: () => token ?? undefined });
  return {
    requests,
    newMessage: service.actions.find((a) => a.type === "new_message") as PollingAction,
    sendMessage: service.reactions.find((r) => r.type === "send_message") as Reaction,
    service,
  };
}

function msg(id: string, { content = `message ${id}`, type = 0, bot, webhook }: { content?: string; type?: number; bot?: boolean; webhook?: boolean } = {}) {
  return {
    id, type, content, channel_id: CHANNEL, timestamp: "2026-12-08T10:00:00.000000+00:00",
    author: { id: bot ? "99" : "42", username: bot ? "AREA" : "lea", ...(bot === undefined ? {} : { bot }) },
    ...(webhook ? { webhook_id: "77" } : {}),
  };
}

describe("new_message", () => {
  it("le premier poll part du message le plus récent, sans rien déclencher", async () => {
    const { newMessage, requests } = setup([{ body: [msg("1579912275156803655")] }]);

    expect(await newMessage.poll({ channel_id: CHANNEL }, null, testContext())).toEqual({ cursor: "1579912275156803655", occurrences: [] });
    expect(requests[0]!.url.pathname).toBe(`/api/v10/channels/${CHANNEL}/messages`);
    expect(requests[0]!.url.searchParams.get("limit")).toBe("1");
  });

  it("dans un salon vide, le premier poll part de 0 : tout message posté ensuite sera lu", async () => {
    const { newMessage } = setup([{ body: [] }]);
    expect(await newMessage.poll({ channel_id: CHANNEL }, null, testContext())).toEqual({ cursor: "0", occurrences: [] });
  });

  it("trie les identifiants comme des nombres, même de longueurs différentes", async () => {
    const { newMessage } = setup([{ body: [msg("1000"), msg("99"), msg("100")] }]);
    const result = await newMessage.poll({ channel_id: CHANNEL }, "1", testContext());
    expect(result.occurrences.map((o) => o.externalId)).toEqual(["99", "100", "1000"]);
    expect(result.cursor).toBe("1000");
  });

  it("ignore un message de forme inattendue sans bloquer le salon, et avance le curseur au-delà", async () => {
    const broken = { id: "102", type: 0, content: "sans auteur", channel_id: CHANNEL, timestamp: "2026-12-08T10:00:00Z" };
    const { newMessage } = setup([{ body: [broken, msg("101")] }]);
    const result = await newMessage.poll({ channel_id: CHANNEL }, "100", testContext());
    expect(result.occurrences.map((o) => o.externalId)).toEqual(["101"]);
    expect(result.cursor).toBe("102");
  });

  it("renvoie les nouveaux messages des personnes, du plus ancien au plus récent, et avance le curseur", async () => {
    // Discord renvoie du plus récent au plus ancien ; les identifiants dépassent 2^53.
    const { newMessage, requests } = setup([{ body: [msg("9007199254740995"), msg("9007199254740993"), msg("9007199254740994")] }]);

    const result = await newMessage.poll({ channel_id: CHANNEL }, "9007199254740992", testContext());

    expect(requests[0]!.url.searchParams.get("after")).toBe("9007199254740992");
    expect(requests[0]!.url.searchParams.get("limit")).toBe("100");
    expect(result.cursor).toBe("9007199254740995");
    expect(result.occurrences.map((o) => o.externalId)).toEqual(["9007199254740993", "9007199254740994", "9007199254740995"]);
    expect(result.occurrences[0]!.output).toEqual({
      content: "message 9007199254740993", author: "lea", author_id: "42",
      message_id: "9007199254740993", channel_id: CHANNEL, timestamp: "2026-12-08T10:00:00.000000+00:00",
    });
  });

  it("ignore les bots (dont lui-même), les webhooks, les messages système et ceux sans texte, mais avance le curseur", async () => {
    const { newMessage } = setup([{ body: [
      msg("105", { bot: true }), msg("104", { webhook: true }), msg("103", { type: 7 }), msg("102", { content: "" }),
      msg("101", { type: 19, content: "réponse" }),
    ] }]);

    const result = await newMessage.poll({ channel_id: CHANNEL }, "100", testContext());
    expect(result.occurrences.map((o) => o.externalId)).toEqual(["101"]);
    expect(result.cursor).toBe("105"); // les messages ignorés ne seront pas relus
  });

  it("garde le curseur quand il n'y a rien de nouveau", async () => {
    const { newMessage } = setup([{ body: [] }]);
    expect(await newMessage.poll({ channel_id: CHANNEL }, "100", testContext())).toEqual({ cursor: "100", occurrences: [] });
  });

  it("traite un curseur illisible comme un premier poll", async () => {
    const { newMessage, requests } = setup([{ body: [msg("200")] }]);
    expect(await newMessage.poll({ channel_id: CHANNEL }, "pas-un-id", testContext())).toEqual({ cursor: "200", occurrences: [] });
    expect(requests[0]!.url.searchParams.get("after")).toBeNull();
  });
});

describe("salon revalidé avant chaque appel", () => {
  it("refuse un salon invalide arrivé sans validation, sans rien envoyer à Discord", async () => {
    const { newMessage, sendMessage, requests } = setup([]);
    for (const bad of ["1/../../users/@me", "../../guilds/1/roles#", "{{ trigger.content }}"]) {
      await expect(newMessage.poll({ channel_id: bad }, "100", testContext())).rejects.toEqual(new JobError("discord_invalid_channel"));
      await expect(sendMessage.execute({ channel_id: bad, content: "a" }, testContext())).rejects.toEqual(new JobError("discord_invalid_channel"));
    }
    expect(requests).toEqual([]);
  });
});

describe("send_message", () => {
  it("poste le texte sans autoriser aucune mention, et renvoie les sorties déclarées", async () => {
    const { sendMessage, requests } = setup([{ body: msg("300", { content: "@everyone bonjour", bot: true }) }]);

    const output = await sendMessage.execute({ channel_id: CHANNEL, content: "@everyone bonjour" }, testContext());

    expect(output).toEqual({ message_id: "300", channel_id: CHANNEL });
    expect(Object.keys(output).sort()).toEqual(sendMessage.outputs.map((field) => field.key).sort());
    expect(requests[0]!.method).toBe("POST");
    expect(requests[0]!.url.pathname).toBe(`/api/v10/channels/${CHANNEL}/messages`);
    expect(requests[0]!.body).toEqual({ content: "@everyone bonjour", allowed_mentions: { parse: [] } });
  });

  it("envoie un nonce imposé, tiré de la clé d'idempotence : un nouvel essai ne poste pas deux fois (ENG-RETRY)", async () => {
    const { sendMessage, requests } = setup([{ body: msg("1") }, { body: msg("1") }, { body: msg("2") }]);
    const withKey = (idempotencyKey: string) => ({ ...testContext(), idempotencyKey });
    await sendMessage.execute({ channel_id: CHANNEL, content: "a" }, withKey("run-1:node_2"));
    await sendMessage.execute({ channel_id: CHANNEL, content: "a" }, withKey("run-1:node_2"));
    await sendMessage.execute({ channel_id: CHANNEL, content: "a" }, withKey("run-1:node_3"));

    const nonces = requests.map((request) => (request.body as { nonce: string }).nonce);
    expect(requests[0]!.body).toMatchObject({ enforce_nonce: true });
    expect(nonces[0]).toHaveLength(25); // la limite de Discord
    expect(nonces[0]).toBe(nonces[1]); // même nœud du même run : même nonce, Discord renvoie le message existant
    expect(nonces[2]).not.toBe(nonces[0]);
    expect(nonces[0]).toBe(discordNonce("run-1:node_2"));
  });
});

describe("requêtes vers Discord", () => {
  it("s'authentifie avec le jeton du bot, un User-Agent de bot, et transmet le signal", async () => {
    const { sendMessage, requests } = setup([{ body: msg("1") }]);
    const context = testContext();
    await sendMessage.execute({ channel_id: CHANNEL, content: "a" }, context);

    expect(requests[0]!.headers.authorization).toBe(`Bot ${TOKEN}`);
    expect(requests[0]!.headers["user-agent"]).toMatch(/^DiscordBot \(.+, .+\)$/);
    expect(requests[0]!.headers["content-type"]).toBe("application/json");
    expect(requests[0]!.signal).toBe(context.signal);
  });
});

describe("erreurs", () => {
  const send = (reply: Reply) => setup([reply]).sendMessage.execute({ channel_id: CHANNEL, content: "a" }, testContext());

  it.each([
    [400, "discord_bad_request"],
    [401, "discord_unauthorized"],
    [403, "discord_forbidden"],
    [404, "discord_channel_not_found"],
    [429, "discord_rate_limited"],
    [502, "discord_unavailable"],
  ])("HTTP %i donne %s", async (status, code) => {
    await expect(send({ status, body: { message: TOKEN } })).rejects.toEqual(new JobError(code));
  });

  it("une panne réseau donne discord_unreachable, une réponse inattendue discord_bad_response", async () => {
    await expect(send(new TypeError(`fetch failed ${TOKEN}`))).rejects.toEqual(new JobError("discord_unreachable"));
    await expect(send({ body: { id: "pas un message" } })).rejects.toEqual(new JobError("discord_bad_response"));
  });

  it("sans jeton, échoue avec discord_not_configured sans rien demander au réseau", async () => {
    const { sendMessage, requests } = setup([], null);
    await expect(sendMessage.execute({ channel_id: CHANNEL, content: "a" }, testContext())).rejects.toEqual(new JobError("discord_not_configured"));
    expect(requests).toEqual([]);
  });

  it("aucune erreur ne contient le jeton", async () => {
    for (const reply of [{ status: 401 }, { status: 500 }, new TypeError(TOKEN), { body: {} }] as Reply[]) {
      const error = await send(reply).catch((e: unknown) => e);
      expect(String(error)).not.toContain(TOKEN);
      expect(JSON.stringify(error)).not.toContain(TOKEN);
    }
  });

  it("une annulation n'est jamais prise pour une panne ou une réponse invalide", async () => {
    const aborted = new AbortController();
    aborted.abort(new Error("worker_stopping"));
    const { sendMessage } = setup([async (signal) => { throw signal.reason; }]);
    await expect(sendMessage.execute({ channel_id: CHANNEL, content: "a" }, testContext(aborted.signal))).rejects.toThrow("worker_stopping");

    // Annulé pendant la lecture du corps d'une réponse 200.
    const stalled = new AbortController();
    const { sendMessage: slowBody } = setup([async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode("{")); stalled.abort(new Error("worker_stopping")); controller.error(new Error("stream aborted")); },
    }))]);
    await expect(slowBody.execute({ channel_id: CHANNEL, content: "a" }, testContext(stalled.signal))).rejects.toThrow("worker_stopping");
  });

  it("sur un 429 court, attend le délai demandé et réessaie une seule fois", async () => {
    const limited = { status: 429, headers: { "retry-after": "0.02" } };
    const ok = setup([limited, { body: msg("400") }]);
    expect(await ok.sendMessage.execute({ channel_id: CHANNEL, content: "a" }, testContext())).toEqual({ message_id: "400", channel_id: CHANNEL });
    expect(ok.requests).toHaveLength(2);

    const twice = setup([limited, limited, { body: msg("401") }]);
    await expect(twice.sendMessage.execute({ channel_id: CHANNEL, content: "a" }, testContext())).rejects.toEqual(new JobError("discord_rate_limited"));
    expect(twice.requests).toHaveLength(2);
  });

  it("sur un 429 trop long, échoue tout de suite au lieu d'attendre", async () => {
    const { sendMessage, requests } = setup([{ status: 429, headers: { "retry-after": "30" } }]);
    await expect(sendMessage.execute({ channel_id: CHANNEL, content: "a" }, testContext())).rejects.toEqual(new JobError("discord_rate_limited"));
    expect(requests).toHaveLength(1);
  });

  it("libère le corps d'une réponse en erreur sans le lire", async () => {
    let cancelled = false;
    await expect(send(async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 503 })))
      .rejects.toEqual(new JobError("discord_unavailable"));
    expect(cancelled).toBe(true);
  });

  it("un Discord trop lent est coupé au délai par callService", async () => {
    const hanging = (signal: AbortSignal) => new Promise<Response>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    const { sendMessage } = setup([hanging]);
    const error = await callService((signal) => sendMessage.execute({ channel_id: CHANNEL, content: "a" }, testContext(signal)), { timeoutMs: 50 })
      .catch((e: unknown) => e);
    expect(error).toEqual(new JobError("service_timeout"));
  });
});

describe("paramètres et catalogue", () => {
  it("refuse un salon qui n'est pas un identifiant Discord, un texte vide ou trop long, un paramètre inconnu", () => {
    const { newMessage, sendMessage } = setup([]);
    for (const bad of ["#general", "123", "1579908787995938861/../users", ""]) {
      expect(newMessage.params.safeParse({ channel_id: bad }).success).toBe(false);
    }
    expect(sendMessage.params.safeParse({ channel_id: CHANNEL, content: "" }).success).toBe(false);
    expect(sendMessage.params.safeParse({ channel_id: CHANNEL, content: "   " }).success).toBe(false);
    expect(sendMessage.params.safeParse({ channel_id: CHANNEL, content: "x".repeat(2001) }).success).toBe(false);
    expect(sendMessage.params.safeParse({ channel_id: CHANNEL, content: "a", tts: true }).success).toBe(false);
  });

  it("le JSON Schema publié accepte exactement les mêmes configs que zod", () => {
    const ajv = new Ajv2020({ strict: true });
    const { service } = setup([]);
    const published = buildCatalog([service]).services[0]!;
    const samples: [string, unknown][] = [
      ["new_message", { channel_id: CHANNEL }], ["new_message", { channel_id: "abc" }], ["new_message", {}],
      ["send_message", { channel_id: CHANNEL, content: "a" }], ["send_message", { channel_id: CHANNEL, content: "" }],
      ["send_message", { channel_id: CHANNEL, content: "  \n " }], ["send_message", { channel_id: CHANNEL, content: " a " }],
      ["send_message", { channel_id: CHANNEL, content: "x".repeat(2001) }], ["send_message", { channel_id: CHANNEL }],
    ];
    for (const [type, config] of samples) {
      const node = [...published.actions, ...published.reactions].find((n) => n.type === type)!;
      const zodNode = [...service.actions, ...service.reactions].find((n) => n.type === type)!;
      expect(ajv.validate(node.params, config), `${type} ${JSON.stringify(config).slice(0, 60)}`).toBe(zodNode.params.safeParse(config).success);
    }
  });

  it("est enregistré dans le registre, en OAuth2, avec 1 action et 1 réaction", () => {
    const discord = services.find((service) => service.id === "discord");
    expect(discord?.auth).toBe("oauth2");
    expect(discord?.actions.map((a) => a.type)).toEqual(["new_message"]);
    expect(discord?.reactions.map((r) => r.type)).toEqual(["send_message"]);
  });
});
