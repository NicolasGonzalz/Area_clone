// Réglages des webhooks des déclencheurs, communs à l'activation, à la désactivation et à la déconnexion d'un service.
import { connectionCredentials } from "../engine/credentials.js";
import type { WebhookSetup } from "../triggers/subscribe.js";
import type { AppConfig } from "./app.js";

export function webhookSetup(config: AppConfig): WebhookSetup {
  return {
    services: config.services,
    publicApiUrl: config.publicApiUrl ?? null,
    credentialsFor: config.credentialsFor ?? connectionCredentials(config.tokenCipher),
  };
}
