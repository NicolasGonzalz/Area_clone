// La liste des services disponibles : le seul endroit à modifier pour en ajouter un.
// Restent à ajouter : Gmail, Google Calendar et Spotify.
import { createDiscordService } from "./discord.js";
import { createGithubService } from "./github.js";
import type { Service } from "./types.js";
import { createWeatherService } from "./weather.js";

export const services: Service[] = [createWeatherService(), createDiscordService(), createGithubService()];
