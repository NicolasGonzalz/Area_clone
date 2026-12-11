// Service Météo (OpenWeather, API 2.5). Clé API globale dans OPENWEATHER_API_KEY : aucun compte
// utilisateur à connecter, `credentials` vaut null. Voir doc/schema-db.md, section 7.
//
// Les déclencheurs portent sur un état (« il pleuvra demain », « il fait plus de 25 °C ») et non sur un
// événement : l'occurrence est identifiée par la date concernée, donc la dédup en base garantit au plus
// un déclenchement par jour et par nœud, quel que soit le nombre de polls.
// Conséquence voulue sur le baseline : le premier poll après l'activation ne déclenche rien, mais si l'état
// est déjà vrai, le poll suivant déclenche (le jour même). Prévenir de la pluie de demain dès l'activation
// est le comportement attendu ; il n'y a pas d'historique à ne pas rejouer, contrairement à une boîte mail.
import { z } from "zod";
import { JobError } from "../worker/errors.js";
import type { CallContext, Occurrence, PollingAction, Reaction, Service } from "./types.js";

const API_URL = "https://api.openweathermap.org/data/2.5";
const DAY_SECONDS = 86_400;

export type WeatherDependencies = {
  /** Client HTTP, remplacé dans les tests. */
  fetch?: typeof fetch;
  /** Clé API, lue à chaque appel : l'api peut démarrer et publier le catalogue sans elle. */
  apiKey?: () => string | undefined;
  /** Heure courante, fixée dans les tests. */
  now?: () => Date;
};

// Codes d'erreur stables, stockés tels quels sur le job (voir src/worker/errors.ts).
const HTTP_ERRORS: Record<number, string> = {
  401: "weather_unauthorized",
  404: "weather_city_not_found",
  429: "weather_rate_limited",
};

const city = z.string().min(1).max(100);
const lang = z.enum(["fr", "en"]).optional(); // langue de `description`, français si absent

const forecastResponse = z.object({
  city: z.object({ name: z.string(), timezone: z.number() }),
  list: z.array(z.object({
    dt: z.number(),
    main: z.object({ temp_max: z.number() }),
    weather: z.array(z.object({ description: z.string() })).min(1),
    pop: z.number().optional(),
    rain: z.object({ "3h": z.number().optional() }).optional(),
  })),
});

const currentResponse = z.object({
  name: z.string(),
  timezone: z.number(),
  main: z.object({ temp: z.number(), humidity: z.number() }),
  weather: z.array(z.object({ description: z.string() })).min(1),
});

/** Date locale (AAAA-MM-JJ) d'un instant, avec le décalage horaire de la ville en secondes. */
function localDate(epochSeconds: number, timezoneSeconds: number): string {
  return new Date((epochSeconds + timezoneSeconds) * 1000).toISOString().slice(0, 10);
}

const round1 = (value: number) => Math.round(value * 10) / 10;

const text = (fr: string, en: string) => ({ fr, en });

export function createWeatherService(dependencies: WeatherDependencies = {}): Service {
  const fetchImpl = dependencies.fetch ?? fetch;
  const apiKey = dependencies.apiKey ?? (() => process.env.OPENWEATHER_API_KEY);
  const now = dependencies.now ?? (() => new Date());

  /** Appelle l'API et valide la forme de la réponse. Les erreurs ne contiennent jamais l'URL (qui porte la clé). */
  async function request<T>(path: "weather" | "forecast", config: { city: string; lang?: string }, schema: z.ZodType<T>, signal: AbortSignal): Promise<T> {
    const key = apiKey();
    if (!key) throw new JobError("weather_not_configured");
    const url = new URL(`${API_URL}/${path}`);
    url.search = new URLSearchParams({ q: config.city, units: "metric", lang: config.lang ?? "fr", appid: key }).toString();

    let response: Response;
    try {
      response = await fetchImpl(url, { signal });
    } catch (error) {
      if (signal.aborted) throw error; // délai dépassé ou arrêt : callService donne la raison
      throw new JobError("weather_unreachable");
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined); // libère la connexion sans lire le corps
      throw new JobError(HTTP_ERRORS[response.status] ?? "weather_unavailable");
    }

    const body: unknown = await response.json().catch(() => undefined);
    if (signal.aborted) throw signal.reason; // annulé pendant la lecture du corps : ce n'est pas une réponse invalide
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new JobError("weather_bad_response");
    return parsed.data;
  }

  const rainTomorrowParams = z.strictObject({ city, lang });
  const rainTomorrow: PollingAction<typeof rainTomorrowParams> = {
    mode: "polling",
    type: "rain_tomorrow",
    pollIntervalMs: 30 * 60_000, // au plus un déclenchement par jour : inutile de demander plus souvent
    name: text("Pluie prévue demain", "Rain forecast for tomorrow"),
    description: text(
      "Se déclenche une fois par jour quand de la pluie est prévue le lendemain dans la ville.",
      "Fires once a day when rain is forecast for the next day in the city.",
    ),
    params: rainTomorrowParams,
    outputs: [
      { key: "city", type: "string", description: text("Ville", "City") },
      { key: "date", type: "string", description: text("Date concernée (AAAA-MM-JJ)", "Forecast date (YYYY-MM-DD)") },
      { key: "probability", type: "number", description: text("Probabilité de pluie maximale (%)", "Highest chance of rain (%)") },
      { key: "rain_mm", type: "number", description: text("Pluie prévue sur la journée (mm)", "Rain expected over the day (mm)") },
      { key: "temp_max", type: "number", description: text("Température maximale (°C)", "Highest temperature (°C)") },
      { key: "description", type: "string", description: text("Description du créneau le plus pluvieux", "Description of the rainiest period") },
    ],
    async poll(config, _cursor, { signal }: CallContext) {
      const forecast = await request("forecast", config, forecastResponse, signal);
      const timezone = forecast.city.timezone;
      const nowSeconds = Math.floor(now().getTime() / 1000);
      const tomorrow = localDate(nowSeconds + DAY_SECONDS, timezone);
      const slots = forecast.list.filter((slot) => localDate(slot.dt, timezone) === tomorrow);
      // Arrondi au dixième avant de comparer : on ne déclenche pas pour « 0 mm » affiché.
      const rainMm = round1(slots.reduce((total, slot) => total + (slot.rain?.["3h"] ?? 0), 0));

      const occurrences: Occurrence[] = [];
      if (rainMm > 0) {
        const rainiest = slots.reduce((best, slot) => ((slot.rain?.["3h"] ?? 0) > (best.rain?.["3h"] ?? 0) ? slot : best));
        occurrences.push({
          externalId: tomorrow,
          output: {
            city: forecast.city.name,
            date: tomorrow,
            probability: Math.round(Math.max(...slots.map((slot) => slot.pop ?? 0)) * 100),
            rain_mm: rainMm,
            temp_max: round1(Math.max(...slots.map((slot) => slot.main.temp_max))),
            description: rainiest.weather[0]!.description,
          },
        });
      }
      // Le curseur ne sert pas : l'état est relu à chaque poll, la dédup par date fait le reste.
      return { cursor: localDate(nowSeconds, timezone), occurrences };
    },
  };

  const tempAboveParams = z.strictObject({ city, threshold: z.number().min(-90).max(60), lang });
  const tempAbove: PollingAction<typeof tempAboveParams> = {
    mode: "polling",
    type: "temp_above",
    pollIntervalMs: 30 * 60_000,
    name: text("Température au-dessus d'un seuil", "Temperature above a threshold"),
    description: text(
      "Se déclenche une fois par jour quand la température actuelle dépasse le seuil (°C).",
      "Fires once a day when the current temperature goes above the threshold (°C).",
    ),
    params: tempAboveParams,
    outputs: [
      { key: "city", type: "string", description: text("Ville", "City") },
      { key: "date", type: "string", description: text("Date du jour (AAAA-MM-JJ)", "Current date (YYYY-MM-DD)") },
      { key: "temp", type: "number", description: text("Température actuelle (°C)", "Current temperature (°C)") },
      { key: "description", type: "string", description: text("Description du temps", "Weather description") },
    ],
    async poll(config, _cursor, { signal }: CallContext) {
      const current = await request("weather", config, currentResponse, signal);
      const today = localDate(Math.floor(now().getTime() / 1000), current.timezone);
      // Comparaison sur la valeur affichée : 25,04 °C s'affiche 25 et ne dépasse pas un seuil de 25.
      const temp = round1(current.main.temp);
      const occurrences: Occurrence[] = temp > config.threshold
        ? [{
          externalId: today,
          output: { city: current.name, date: today, temp, description: current.weather[0]!.description },
        }]
        : [];
      return { cursor: today, occurrences };
    },
  };

  const getWeatherParams = z.strictObject({ city, lang });
  const getWeather: Reaction<typeof getWeatherParams> = {
    type: "get_weather",
    name: text("Obtenir la météo", "Get the weather"),
    description: text(
      "Lit la météo actuelle de la ville, pour l'utiliser dans les étapes suivantes.",
      "Reads the current weather of the city, for use in the next steps.",
    ),
    params: getWeatherParams,
    outputs: [
      { key: "city", type: "string", description: text("Ville", "City") },
      { key: "temp", type: "number", description: text("Température actuelle (°C)", "Current temperature (°C)") },
      { key: "description", type: "string", description: text("Description du temps", "Weather description") },
      { key: "humidity", type: "number", description: text("Humidité (%)", "Humidity (%)") },
    ],
    async execute(config, { signal }: CallContext) {
      const current = await request("weather", config, currentResponse, signal);
      return {
        city: current.name,
        temp: round1(current.main.temp),
        description: current.weather[0]!.description,
        humidity: current.main.humidity,
      };
    },
  };

  return {
    id: "weather",
    name: text("Météo", "Weather"),
    auth: "api_key",
    actions: [rainTomorrow, tempAbove],
    reactions: [getWeather],
  };
}
