// Création et suppression des webhooks chez le service, avec le jeton de l'utilisateur. Appels réseau : toujours
// hors transaction, bornés à 10 s (callService). Utilisé par l'api à l'activation et à la désactivation.
import type { CredentialsLookup } from "../engine/credentials.js";
import { callService } from "../services/call.js";
import type { Service } from "../services/types.js";
import { describeError, JobError } from "../worker/errors.js";
import { findWebhookAction, webhookCallbackUrl, type RemovedSubscription } from "./webhooks.js";

export type WebhookSetup = {
  services: readonly Service[];
  /** Adresse publique de l'api, null si elle n'est pas configurée. */
  publicApiUrl: string | null;
  credentialsFor: CredentialsLookup;
  timeoutMs?: number;
};

/** Échec prévu de la création du webhook : `code` est stable, à traduire pour l'utilisateur. */
export class SubscribeError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/**
 * Crée le webhook du déclencheur chez le service. Lève SubscribeError avec le code du service (ex.
 * `github_not_found` : dépôt introuvable ou droits insuffisants), ou `no_public_url` sans adresse publique.
 */
export async function subscribeTrigger(setup: WebhookSetup, userId: string, nodeId: string,
  trigger: { service: string; type: string; config: unknown }): Promise<{ externalId: string; secret: string }> {
  const action = findWebhookAction(setup.services, trigger.service, trigger.type);
  const service = setup.services.find((candidate) => candidate.id === trigger.service);
  if (!action || !service) throw new SubscribeError("unknown_node");
  if (setup.publicApiUrl === null) throw new SubscribeError("no_public_url");
  const parsed = action.params.safeParse(trigger.config);
  if (!parsed.success) throw new SubscribeError("invalid_config");

  const callbackUrl = webhookCallbackUrl(setup.publicApiUrl, trigger.service, nodeId);
  try {
    const credentials = await setup.credentialsFor(userId, service);
    return await callService((signal) => action.subscribe(parsed.data, callbackUrl, { credentials, signal }),
      { timeoutMs: setup.timeoutMs });
  } catch (error) {
    if (error instanceof JobError) throw new SubscribeError(error.code);
    throw error;
  }
}

/**
 * Supprime chez le service les webhooks retirés de la base. Au mieux : un échec est journalisé sans être levé, le
 * workflow est déjà désactivé et la route refuse les envois de ce nœud (404). Le webhook reste alors chez le
 * service, à supprimer à la main dans les réglages du dépôt.
 */
export async function unsubscribeAll(setup: WebhookSetup, userId: string, removed: RemovedSubscription[],
  log: (message: string) => void): Promise<void> {
  for (const subscription of removed) {
    const action = findWebhookAction(setup.services, subscription.service, subscription.type);
    const service = setup.services.find((candidate) => candidate.id === subscription.service);
    const parsed = action?.params.safeParse(subscription.config);
    if (!action || !service || !parsed?.success) continue;
    try {
      const credentials = await setup.credentialsFor(userId, service);
      await callService((signal) => action.unsubscribe(parsed.data, subscription.externalId, { credentials, signal }),
        { timeoutMs: setup.timeoutMs });
    } catch (error) {
      log(`webhook ${subscription.service} du nœud ${subscription.nodeId} non supprimé chez le service — ${describeError(error)}`);
    }
  }
}
