// Vérification manuelle du service Météo contre la vraie API OpenWeather (pas lancée par la CI).
// Usage, depuis apps/server : npx tsx --env-file=.env test/manual/weather.smoke.ts [ville] [seuil]
// La clé est lue dans OPENWEATHER_API_KEY et n'est jamais affichée.
import { callService } from "../../src/services/call.js";
import type { PollingAction, Reaction } from "../../src/services/types.js";
import { createWeatherService } from "../../src/services/weather.js";
import { describeError } from "../../src/worker/errors.js";

const city = process.argv[2] ?? "Paris,FR";
const threshold = Number(process.argv[3] ?? 5);
const service = createWeatherService();
const context = (signal: AbortSignal) => ({ credentials: null, signal });

async function check(label: string, run: (signal: AbortSignal) => Promise<unknown>) {
  try {
    console.log(`${label} :`, JSON.stringify(await callService(run), null, 2));
  } catch (error) {
    console.log(`${label} : échec — ${describeError(error)}`);
    process.exitCode = 1;
  }
}

const getWeather = service.reactions.find((r) => r.type === "get_weather") as Reaction;
const rainTomorrow = service.actions.find((a) => a.type === "rain_tomorrow") as PollingAction;
const tempAbove = service.actions.find((a) => a.type === "temp_above") as PollingAction;

await check(`get_weather (${city})`, (signal) => getWeather.execute({ city }, context(signal)));
await check(`rain_tomorrow (${city})`, (signal) => rainTomorrow.poll({ city }, null, context(signal)));
await check(`temp_above (${city}, seuil ${threshold} °C)`, (signal) => tempAbove.poll({ city, threshold }, null, context(signal)));
