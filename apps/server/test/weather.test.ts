// Service Météo avec un faux fetch : aucun appel réseau, aucune clé réelle.
import { describe, expect, it } from "vitest";
import { Ajv2020 } from "ajv/dist/2020.js";
import { buildCatalog } from "../src/services/catalog.js";
import { callService } from "../src/services/call.js";
import { services } from "../src/services/registry.js";
import type { PollingAction, Reaction } from "../src/services/types.js";
import { createWeatherService } from "../src/services/weather.js";
import { JobError } from "../src/worker/errors.js";
import { testContext } from "./helpers/test-service.js";

const KEY = "test-key-0123456789";
const NOW = new Date("2026-12-08T10:00:00Z"); // Paris (UTC+1) : nous sommes le 08/12, demain est le 09/12
const PARIS = 3600;
const at = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

type Reply = { status?: number; body?: unknown } | Error | ((signal: AbortSignal) => Promise<Response>);

/** Service Météo branché sur un faux fetch qui renvoie `reply` et garde les URL demandées. */
function setup(reply: Reply, key: string | null = KEY) { // null = clé absente
  const requests: { url: URL; signal: AbortSignal | undefined }[] = [];
  const fakeFetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ url, signal: init?.signal ?? undefined });
    if (reply instanceof Error) throw reply;
    if (typeof reply === "function") return reply(init!.signal!);
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 });
  }) as typeof fetch;
  const service = createWeatherService({ fetch: fakeFetch, apiKey: () => key ?? undefined, now: () => NOW });
  const action = (type: string) => service.actions.find((a) => a.type === type) as PollingAction;
  const reaction = (type: string) => service.reactions.find((r) => r.type === type) as Reaction;
  return { service, requests, action, reaction };
}

function slot(iso: string, { rain, pop = 0, tempMax = 10, description = "ciel couvert" }: { rain?: number; pop?: number; tempMax?: number; description?: string } = {}) {
  return { dt: at(iso), main: { temp_max: tempMax }, weather: [{ description }], pop, ...(rain === undefined ? {} : { rain: { "3h": rain } }) };
}

const forecast = (...list: ReturnType<typeof slot>[]) => ({ body: { city: { name: "Paris", timezone: PARIS }, list } });
const current = (temp: number, humidity = 80) => ({
  body: { name: "Paris", timezone: PARIS, main: { temp, humidity }, weather: [{ description: "pluie légère" }] },
});

describe("rain_tomorrow", () => {
  it("se déclenche quand de la pluie est prévue demain, avec la date comme identifiant", async () => {
    const { action } = setup(forecast(
      slot("2026-12-09T08:00:00Z", { rain: 0.4, pop: 0.6, tempMax: 9.04 }),
      slot("2026-12-09T14:00:00Z", { rain: 1.25, pop: 0.92, tempMax: 11.46, description: "pluie modérée" }),
      slot("2026-12-09T20:00:00Z", { pop: 0.2, tempMax: 8 }),
    ));

    expect(await action("rain_tomorrow").poll({ city: "Paris" }, "2026-12-07", testContext())).toEqual({
      cursor: "2026-12-08",
      occurrences: [{
        externalId: "2026-12-09",
        output: { city: "Paris", date: "2026-12-09", probability: 92, rain_mm: 1.7, temp_max: 11.5, description: "pluie modérée" },
      }],
    });
  });

  it("ne se déclenche pas sans pluie demain, même s'il pleut aujourd'hui ou après-demain", async () => {
    const { action } = setup(forecast(
      slot("2026-12-08T14:00:00Z", { rain: 3 }),
      slot("2026-12-09T14:00:00Z", { pop: 0.4 }),
      slot("2026-12-10T14:00:00Z", { rain: 2 }),
    ));
    expect((await action("rain_tomorrow").poll({ city: "Paris" }, null, testContext())).occurrences).toEqual([]);
  });

  it("ne se déclenche pas pour une pluie qui s'arrondit à 0 mm", async () => {
    const { action } = setup(forecast(slot("2026-12-09T14:00:00Z", { rain: 0.04 })));
    expect((await action("rain_tomorrow").poll({ city: "Paris" }, null, testContext())).occurrences).toEqual([]);
  });

  it("découpe les journées à l'heure locale de la ville, pas en UTC", async () => {
    // 23:30 UTC le 08/12 = 00:30 à Paris le 09/12 : c'est demain. 23:30 UTC le 09/12 = après-demain.
    const { action } = setup(forecast(slot("2026-12-08T23:30:00Z", { rain: 1 }), slot("2026-12-09T23:30:00Z", { rain: 5 })));
    const [occurrence] = (await action("rain_tomorrow").poll({ city: "Paris" }, null, testContext())).occurrences;
    expect(occurrence!.output.rain_mm).toBe(1);
  });
});

describe("temp_above", () => {
  it("se déclenche au-dessus du seuil, une fois par jour (identifiant = date du jour)", async () => {
    const { action } = setup(current(26.36));
    expect(await action("temp_above").poll({ city: "Paris", threshold: 25 }, null, testContext())).toEqual({
      cursor: "2026-12-08",
      occurrences: [{ externalId: "2026-12-08", output: { city: "Paris", date: "2026-12-08", temp: 26.4, description: "pluie légère" } }],
    });
  });

  it("ne se déclenche pas à la valeur du seuil ni en dessous, en comparant la valeur arrondie affichée", async () => {
    for (const temp of [25, 25.04, 12]) {
      const { action } = setup(current(temp));
      expect((await action("temp_above").poll({ city: "Paris", threshold: 25 }, null, testContext())).occurrences).toEqual([]);
    }
  });
});

describe("get_weather", () => {
  it("renvoie exactement les sorties déclarées, avec leur type", async () => {
    const { reaction } = setup(current(7.86, 91));
    const node = reaction("get_weather");
    const output = await node.execute({ city: "Paris" }, testContext());

    expect(output).toEqual({ city: "Paris", temp: 7.9, description: "pluie légère", humidity: 91 });
    expect(Object.keys(output).sort()).toEqual(node.outputs.map((field) => field.key).sort());
    for (const field of node.outputs) expect(typeof output[field.key]).toBe(field.type);
  });
});

describe("requête vers OpenWeather", () => {
  it("demande la bonne ville en unités métriques, et transmet le signal d'annulation", async () => {
    const { reaction, requests } = setup(current(10));
    const context = testContext();
    await reaction("get_weather").execute({ city: "Saint-Étienne,FR", lang: "en" }, context);

    const [{ url, signal }] = requests as [typeof requests[0]];
    expect(`${url.origin}${url.pathname}`).toBe("https://api.openweathermap.org/data/2.5/weather");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "Saint-Étienne,FR", units: "metric", lang: "en", appid: KEY });
    expect(signal).toBe(context.signal);
  });

  it("utilise le français par défaut, et l'API de prévisions pour rain_tomorrow", async () => {
    const { action, requests } = setup(forecast());
    await action("rain_tomorrow").poll({ city: "Paris" }, null, testContext());
    expect(requests[0]!.url.pathname).toBe("/data/2.5/forecast");
    expect(requests[0]!.url.searchParams.get("lang")).toBe("fr");
  });
});

describe("erreurs", () => {
  const getWeather = (reply: Reply) => setup(reply).reaction("get_weather").execute({ city: "Paris" }, testContext());

  it.each([
    [401, "weather_unauthorized"],
    [404, "weather_city_not_found"],
    [429, "weather_rate_limited"],
    [500, "weather_unavailable"],
  ])("HTTP %i donne %s", async (status, code) => {
    await expect(getWeather({ status, body: { message: `appid=${KEY}` } })).rejects.toEqual(new JobError(code));
  });

  it("une panne réseau donne weather_unreachable", async () => {
    await expect(getWeather(new TypeError(`fetch failed for appid=${KEY}`))).rejects.toEqual(new JobError("weather_unreachable"));
  });

  it("une réponse de forme inattendue donne weather_bad_response", async () => {
    await expect(getWeather({ body: { main: "?" } })).rejects.toEqual(new JobError("weather_bad_response"));
    await expect(getWeather(async () => new Response("pas du JSON"))).rejects.toEqual(new JobError("weather_bad_response"));
  });

  it("sans clé, échoue avec weather_not_configured sans rien demander au réseau", async () => {
    const { reaction, requests } = setup(current(10), null);
    await expect(reaction("get_weather").execute({ city: "Paris" }, testContext())).rejects.toEqual(new JobError("weather_not_configured"));
    expect(requests).toEqual([]);
  });

  it("aucune erreur ne contient la clé API", async () => {
    for (const reply of [{ status: 401 }, { status: 500 }, new TypeError(`appid=${KEY}`), { body: {} }] as Reply[]) {
      const error = await getWeather(reply).catch((e: unknown) => e);
      expect(String(error)).not.toContain(KEY);
      expect(JSON.stringify(error)).not.toContain(KEY);
    }
  });

  it("une annulation n'est jamais prise pour une panne réseau ou une réponse invalide", async () => {
    const aborted = new AbortController();
    aborted.abort(new Error("worker_stopping"));
    // fetch rejette quand le signal est déjà déclenché ; ici on vérifie que le service ne le maquille pas.
    const { reaction } = setup(async (signal) => { throw signal.reason; });
    await expect(reaction("get_weather").execute({ city: "Paris" }, testContext(aborted.signal))).rejects.toThrow("worker_stopping");

    // Annulé pendant la lecture du corps d'une réponse 200.
    const stalled = new AbortController();
    const { reaction: slowBody } = setup(async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode("{")); stalled.abort(new Error("worker_stopping")); controller.error(new Error("stream aborted")); },
    })));
    await expect(slowBody("get_weather").execute({ city: "Paris" }, testContext(stalled.signal))).rejects.toThrow("worker_stopping");
  });

  it("libère le corps d'une réponse en erreur sans le lire", async () => {
    let cancelled = false;
    const { reaction } = setup(async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 503 }));
    await expect(reaction("get_weather").execute({ city: "Paris" }, testContext())).rejects.toEqual(new JobError("weather_unavailable"));
    expect(cancelled).toBe(true);
  });

  it("un OpenWeather trop lent est coupé au délai par callService", async () => {
    const hanging = (signal: AbortSignal) => new Promise<Response>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    const { reaction } = setup(hanging);
    const error = await callService((signal) => reaction("get_weather").execute({ city: "Paris" }, testContext(signal)), { timeoutMs: 50 })
      .catch((e: unknown) => e);
    expect(error).toEqual(new JobError("service_timeout"));
  });
});

describe("paramètres et catalogue", () => {
  it("chaque nœud refuse un paramètre inconnu, vide ou hors limites", () => {
    const { action, reaction } = setup(current(10));
    expect(reaction("get_weather").params.safeParse({ city: "Paris", extra: 1 }).success).toBe(false);
    expect(reaction("get_weather").params.safeParse({ city: "" }).success).toBe(false);
    expect(action("rain_tomorrow").params.safeParse({ city: "Paris", lang: "de" }).success).toBe(false);
    expect(action("temp_above").params.safeParse({ city: "Paris" }).success).toBe(false); // seuil obligatoire
    expect(action("temp_above").params.safeParse({ city: "Paris", threshold: 61 }).success).toBe(false);
    expect(action("temp_above").params.safeParse({ city: "Paris", threshold: "25" }).success).toBe(false);
  });

  it("le JSON Schema publié accepte exactement les mêmes configs que zod", () => {
    const ajv = new Ajv2020({ strict: true });
    const { service } = setup(current(10));
    const published = buildCatalog([service]).services[0]!;
    const samples: [string, unknown][] = [
      ["rain_tomorrow", { city: "Paris" }], ["rain_tomorrow", { city: "Paris", lang: "en" }], ["rain_tomorrow", { city: "" }],
      ["temp_above", { city: "Paris", threshold: 25 }], ["temp_above", { city: "Paris" }], ["temp_above", { city: "Paris", threshold: -91 }],
      ["get_weather", { city: "Paris" }], ["get_weather", { city: "Paris", extra: true }], ["get_weather", {}],
    ];
    for (const [type, config] of samples) {
      const node = [...published.actions, ...published.reactions].find((n) => n.type === type)!;
      const zodNode = [...service.actions, ...service.reactions].find((n) => n.type === type)!;
      expect(ajv.validate(node.params, config), `${type} ${JSON.stringify(config)}`).toBe(zodNode.params.safeParse(config).success);
    }
  });

  it("est enregistré dans le registre, avec 2 actions et 1 réaction", () => {
    const weather = services.find((service) => service.id === "weather");
    expect(weather?.auth).toBe("api_key");
    expect(weather?.actions.map((a) => a.type)).toEqual(["rain_tomorrow", "temp_above"]);
    expect(weather?.reactions.map((r) => r.type)).toEqual(["get_weather"]);
  });
});
