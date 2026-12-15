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

/**
 * Ce que reçoit chaque appel à un service.
 * `signal` est déclenché quand le délai de l'appel est dépassé (10 s, imposé par l'appelant via callService)
 * ou à l'arrêt du worker : le service doit le transmettre à ses requêtes HTTP (`fetch(url, { signal })`).
 */
export type CallContext = {
  credentials: Credentials;
  signal: AbortSignal;
  /**
   * Réactions seulement : identifiant stable de cet appel (run + nœud), le même à chaque nouvel essai. Un service
   * qui a un effet le transmet au tiers quand celui-ci sait dédoublonner (ex. `nonce` Discord) : un essai repris
   * après un worker tué n'a pas l'effet deux fois (ENG-RETRY).
   */
  idempotencyKey?: string;
};

/** En-têtes HTTP d'un webhook reçu, noms en minuscules (comme les donne Fastify). */
export type WebhookHeaders = Record<string, string | undefined>;

type NodeDefinition<Params extends z.ZodType> = {
  type: string;
  name: LocalizedText;
  description: LocalizedText;
  /** Paramètres de `config`. Sert à valider à l'enregistrement et devient le JSON Schema de /about.json. */
  params: Params;
  /**
   * Paramètres à écrire en dur : une référence {{ }} y est refusée à l'enregistrement. Pour ceux que l'api
   * vérifie à l'enregistrement (ex. le salon Discord, qui doit appartenir au serveur de l'utilisateur) :
   * une valeur connue seulement à l'exécution contournerait cette vérification.
   */
  literalParams?: string[];
  outputs: OutputField[];
};

/** Déclencheur interrogé régulièrement par le worker. */
export type PollingAction<Params extends z.ZodType = z.ZodType> = NodeDefinition<Params> & {
  mode: "polling";
  /** Intervalle entre deux polls d'un même nœud, en ms. Par défaut, celui du worker (voir src/worker/polling.ts). */
  pollIntervalMs?: number;
  /** `cursor` vaut null au premier appel : le worker garde le curseur renvoyé et ignore les occurrences (baseline). */
  poll(config: z.infer<Params>, cursor: unknown, context: CallContext): Promise<{ cursor: unknown; occurrences: Occurrence[] }>;
};

/** Déclencheur prévenu par le service lui-même (webhook). */
export type WebhookAction<Params extends z.ZodType = z.ZodType> = NodeDefinition<Params> & {
  mode: "webhook";
  /** Crée le webhook chez le service, à l'activation. `callbackUrl` est l'URL de /webhooks/… de l'api. */
  subscribe(config: z.infer<Params>, callbackUrl: string, context: CallContext): Promise<{ externalId: string; secret: string }>;
  /** Supprime le webhook chez le service, à la désactivation. */
  unsubscribe(config: z.infer<Params>, externalId: string, context: CallContext): Promise<void>;
  /**
   * Vérifie que l'appel vient bien du service : signature calculée sur le corps BRUT, octet pour octet
   * (ex. GitHub : HMAC-SHA256 dans `x-hub-signature-256`). Appelée par la route de l'api avant tout traitement ;
   * false = 401, rien n'est écrit.
   */
  verifySignature(rawBody: Buffer, headers: WebhookHeaders, secret: string): boolean;
  /**
   * Transforme le corps reçu en occurrence, ou null si l'événement ne concerne pas ce déclencheur (ex. un push sur
   * une autre branche que celle de `config`). Les en-têtes servent quand le type d'événement n'est pas dans le corps
   * (ex. `x-github-event`).
   */
  parseEvent(body: unknown, headers: WebhookHeaders, config: z.infer<Params>): Occurrence | null;
};

export type Action<Params extends z.ZodType = z.ZodType> = PollingAction<Params> | WebhookAction<Params>;

/** Le déclencheur d'un workflow, tel qu'enregistré (sa config n'a jamais de {{ }}). */
export type TriggerNode = { service: string; type: string; config: Record<string, unknown> };

export type Reaction<Params extends z.ZodType = z.ZodType> = NodeDefinition<Params> & {
  /** `config` a déjà ses {{ }} résolus. Renvoie les valeurs déclarées dans `outputs`. */
  execute(config: z.infer<Params>, context: CallContext): Promise<NodeOutput>;
  /**
   * Boucle évidente, refusée à l'enregistrement : vrai si cette réaction, avec cette config, redéclencherait
   * `trigger` à chaque exécution (ex. « nouvelle issue sur X → créer une issue sur X »). `config` est celle
   * enregistrée : seuls ses `literalParams` sont sûrs d'être des valeurs, pas des références {{ }}.
   */
  loopsWith?: (trigger: TriggerNode, config: Record<string, unknown>) => boolean;
};

export type Service = {
  id: string;
  name: LocalizedText;
  auth: "oauth2" | "api_key";
  /**
   * Faux pour un service OAuth2 qui n'appelle jamais l'API avec le jeton de l'utilisateur (Discord : c'est le bot qui
   * agit). Son jeton n'est alors ni lu ni déchiffré : `credentials` vaut null. Vrai par défaut.
   */
  usesUserToken?: boolean;
  actions: Action[];
  reactions: Reaction[];
};