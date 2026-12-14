// Réception des webhooks (doc/adr/0003-webhooks-recus-par-api.md). Route publique, appelée par le service.
//
// 1. Le nœud doit avoir un abonnement de ce service, et son workflow être activé : sinon 404, rien n'est écrit.
// 2. La signature est vérifiée sur le corps BRUT, octet pour octet, avec le secret de ce nœud : sinon 401.
// 3. L'événement devient une occurrence (ou est ignoré : ping, autre action), enregistrée par recordOccurrence,
//    la même fonction que le polling : dédup sur (nœud, identifiant externe), puis un job pour le worker.
// Réponse 204 même pour un doublon ou un événement ignoré : un renvoi du service n'est pas une erreur.
import type { FastifyInstance } from "fastify";
import { db } from "../../db/client.js";
import type { WebhookHeaders } from "../../services/types.js";
import { recordOccurrence } from "../../triggers/occurrences.js";
import { findActiveSubscription, findWebhookAction, UnreadableSecretError } from "../../triggers/webhooks.js";
import type { AppConfig } from "../app.js";
import { operationSchema } from "../contract.js";
import { ApiError } from "../errors.js";

type WebhookParams = { nodeId: string };

/** Taille maximale d'un envoi : un push de beaucoup de commits dépasse la limite de 1 Mo des autres routes. */
const WEBHOOK_BODY_LIMIT = 5 * 1024 * 1024;

/** En-têtes en texte simple : une valeur répétée garde sa première occurrence. */
function plainHeaders(headers: Record<string, string | string[] | undefined>): WebhookHeaders {
  return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, Array.isArray(value) ? value[0] : value]));
}

export async function registerWebhookRoutes(app: FastifyInstance, config: AppConfig): Promise<void> {
  await app.register(async (scope) => {
    // Dans ce seul contexte, le JSON reste brut (Buffer) : la signature se calcule sur les octets reçus, pas sur
    // un JSON relu et réécrit. Les autres routes gardent l'analyseur JSON normal.
    // Seul le JSON est accepté (un autre type répond 415) : les analyseurs par défaut, dont text/plain, sont retirés.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit: WEBHOOK_BODY_LIMIT },
      (_request, body, done) => done(null, body));

    // Le schéma du contrat sans le corps : celui-ci est vérifié après la signature, pas avant.
    const schema = Object.fromEntries(Object.entries(operationSchema("receiveGithubWebhook")).filter(([part]) => part !== "body"));
    scope.post<{ Params: WebhookParams }>("/webhooks/github/:nodeId", { schema }, async (request, reply) => {
      const { nodeId } = request.params;
      let subscription: Awaited<ReturnType<typeof findActiveSubscription>>;
      try {
        subscription = await findActiveSubscription(db, "github", nodeId, config.tokenCipher);
      } catch (error) {
        if (!(error instanceof UnreadableSecretError)) throw error;
        // Aucune signature ne peut être vérifiée : traité comme un webhook inconnu, signalé dans les logs.
        request.log.error({ nodeId }, "webhook refusé : secret illisible (clé de chiffrement retirée ?)");
        subscription = null;
      }
      const action = subscription && findWebhookAction(config.services, "github", subscription.type);
      if (!subscription || !action) throw new ApiError(404, "not_found", "Webhook inconnu");

      // Sans corps, Fastify ne passe pas par l'analyseur : rien à signer, donc rien à vérifier.
      const raw = request.body;
      if (!Buffer.isBuffer(raw)) throw new ApiError(400, "invalid_request", "Corps JSON attendu");
      const headers = plainHeaders(request.headers);
      if (!action.verifySignature(raw, headers, subscription.secret)) {
        request.log.warn({ nodeId }, "webhook refusé : signature invalide"); // jamais le corps ni le secret
        throw new ApiError(401, "invalid_signature", "Signature du webhook invalide");
      }

      let body: unknown;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        throw new ApiError(400, "invalid_request", "Le corps n'est pas du JSON");
      }
      // Le contrat attend un objet JSON, comme tout ce qu'envoie GitHub.
      if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw new ApiError(400, "invalid_request", "Le corps doit être un objet JSON");
      }
      // La config a été validée à l'activation ; relue ici, elle n'est utilisée que si elle est toujours valide.
      const nodeConfig = action.params.safeParse(subscription.config);
      const occurrence = nodeConfig.success ? action.parseEvent(body, headers, nodeConfig.data) : null;
      if (occurrence) await recordOccurrence(db, nodeId, occurrence);
      return reply.code(204).send();
    });
  });
}
