// Contrat entre l'api (Dev 1) et le worker (Dev 2) : ce qu'un service doit fournir.
// L'api s'en sert pour /about.json et pour valider un workflow à l'enregistrement ;
// le worker s'en sert pour poller, recevoir les webhooks et exécuter les réactions.
import type { z } from "zod";

export type LocalizedText = { fr: string; en: string };

/** Un champ produit par un nœud, lisible par les étapes suivantes via {{ key.champ }}. */
export type OutputField = {
  key: string;
  type: "string" | "number" | "boolean";
  description: LocalizedText;
};

/** Les valeurs réellement produites à l'exécution, une par OutputField déclaré. */
export type NodeOutput = Record<string, string | number | boolean>;

/** Jeton déchiffré du compte de l'utilisateur, ou null pour un service à clé globale (api_key). */
export type Credentials = { accessToken: string } | null;

/** Une occurrence détectée : `externalId` sert à la dédup (trigger_events), `output` aux étapes suivantes. */
export type Occurrence = { externalId: string; output: NodeOutput };

type NodeDefinition<Params extends z.ZodType> = {
  type: string;
  name: LocalizedText;
  description: LocalizedText;
  /** Paramètres de `config`. Sert à valider à l'enregistrement et devient le JSON Schema de /about.json. */
  params: Params;
  outputs: OutputField[];
};

/** Déclencheur interrogé régulièrement par le worker. */
export type PollingAction<Params extends z.ZodType = z.ZodType> = NodeDefinition<Params> & {
  mode: "polling";
  /** `cursor` vaut null au premier appel : le worker garde le curseur renvoyé et ignore les occurrences (baseline). */
  poll(config: z.infer<Params>, cursor: unknown, credentials: Credentials): Promise<{ cursor: unknown; occurrences: Occurrence[] }>;
};

/** Déclencheur prévenu par le service lui-même (webhook). */
export type WebhookAction<Params extends z.ZodType = z.ZodType> = NodeDefinition<Params> & {
  mode: "webhook";
  /** Crée le webhook chez le service, à l'activation. `callbackUrl` est l'URL de /webhooks/… de l'api. */
  subscribe(config: z.infer<Params>, callbackUrl: string, credentials: Credentials): Promise<{ externalId: string; secret: string }>;
  /** Supprime le webhook chez le service, à la désactivation. */
  unsubscribe(config: z.infer<Params>, externalId: string, credentials: Credentials): Promise<void>;
  /** Transforme le corps reçu en occurrence, ou null si l'événement ne concerne pas ce déclencheur. */
  parseEvent(body: unknown): Occurrence | null;
};

export type Action<Params extends z.ZodType = z.ZodType> = PollingAction<Params> | WebhookAction<Params>;

export type Reaction<Params extends z.ZodType = z.ZodType> = NodeDefinition<Params> & {
  /** `config` a déjà ses {{ }} résolus. Renvoie les valeurs déclarées dans `outputs`. */
  execute(config: z.infer<Params>, credentials: Credentials): Promise<NodeOutput>;
};

export type Service = {
  id: string;
  name: LocalizedText;
  auth: "oauth2" | "api_key";
  actions: Action[];
  reactions: Reaction[];
};