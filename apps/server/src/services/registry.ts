// La liste des services disponibles : le seul endroit à modifier pour en ajouter un.
// Restent à ajouter : GitHub, Gmail, Google Calendar, Spotify et Discord.
import type { Service } from "./types.js";
import { createWeatherService } from "./weather.js";

export const services: Service[] = [createWeatherService()];
