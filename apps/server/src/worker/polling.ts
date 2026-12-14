// Polling des déclencheurs (#104) : interroge les services pour les nœuds déclencheurs dus (doc/schema-db.md, section 5).
//
// 1. Prise : transaction courte, `FOR UPDATE SKIP LOCKED` sur les `trigger_states` dus d'un workflow activé, puis
//    bail : `next_poll_at` repoussé de `leaseMs`. Deux workers ne pollent jamais le même nœud en même temps, et
//    aucune transaction ne reste ouverte pendant l'appel au service (jusqu'à 10 s).
// 2. Appel du service via callService, hors transaction.
// 3. Enregistrement, dans UNE transaction : nouveau curseur et prochain poll, puis chaque occurrence via
//    recordOccurrence (dédup + job). La mise à jour n'a lieu que si le curseur est toujours celui lu à la prise :
//    sinon (nœud supprimé, workflow désactivé, autre worker passé après l'expiration du bail) rien n'est écrit.
// Premier poll (curseur NULL) : baseline, le curseur est gardé et les occurrences sont ignorées.
// Un service en échec ne bloque pas les autres : l'erreur est journalisée et le nœud repollé à l'intervalle suivant.
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { triggerStates, workflowNodes, workflows } from "../db/schema.js";
import { noUserCredentials } from "../engine/credentials.js";
import type { EngineOptions } from "../engine/run.js";
import { callService } from "../services/call.js";
import type { PollingAction, Service } from "../services/types.js";
import { recordOccurrence } from "../triggers/occurrences.js";
import { storable } from "../shared/text.js";
import { describeError, JobError, toStoredError } from "./errors.js";

export type PollerOptions = Pick<EngineOptions, "registry" | "credentialsFor" | "authorize" | "timeoutMs"> & {
  /** Intervalle d'une action qui n'en déclare pas. */
  defaultIntervalMs: number;
  /** Bail posé à la prise : au-delà, un autre worker peut repoller le nœud. Doit dépasser le délai d'un appel. */
  leaseMs?: number;
  /** Nombre de nœuds pris et pollés en parallèle à chaque tour. */
  batchSize?: number;
  /** Journal des échecs de poll (une ligne par nœud), sans secret. */
  log?: (message: string) => void;
  /** Arrêt du worker : les polls en cours sont annulés (sans risque : rien n'est écrit, le nœud sera repollé). */
  signal?: AbortSignal;
};

/** Délai avant de réessayer un nœud qui ne peut pas être pollé (service inconnu, config invalide). */
const BROKEN_NODE_RETRY_MS = 60 * 60_000;

/**
 * Refus qui ne se corrigent pas d'eux-mêmes (salon d'un autre serveur, connexion absente ou illisible) : réessayés
 * toutes les 10 minutes au lieu de chaque intervalle, pour ne pas appeler le service ni remplir les logs pour rien.
 * L'utilisateur qui corrige (reconnexion) attend au plus ce délai.
 */
const REFUSED_NODE_RETRY_MS = 10 * 60_000;
const LASTING_REFUSALS = new Set([
  "discord_channel_not_owned", "discord_not_connected", "credentials_unreadable", "credentials_not_configured",
]);

/**
 * `cursorText` : le curseur tel qu'écrit en base (texte JSON). Drizzle relit une valeur jsonb texte comme du JSON
 * une seconde fois : le curseur Discord "1579927550434480233" reviendrait en nombre arrondi (…480000). Le curseur
 * est donc lu en texte et décodé ici, et la comparaison « curseur inchangé » se fait sur ce texte exact.
 */
type DueNode = {
  nodeId: string; cursorText: string | null; service: string | null; type: string | null; config: unknown; userId: string;
  /**
   * Jeton de la prise : le `next_poll_at` posé par le bail, en texte exact. Toute écriture ultérieure exige
   * qu'il soit toujours en base : un poll en retard (bail expiré, ou workflow désactivé puis réactivé entre-temps,
   * état recréé) n'écrit rien, même si le curseur est revenu à la même valeur.
   */
  lease: string;
};

export function createPoller(options: PollerOptions) {
  const {
    registry, credentialsFor = noUserCredentials, authorize, timeoutMs,
    defaultIntervalMs, leaseMs = 2 * 60_000, batchSize = 4, log = (message) => console.error(message), signal,
  } = options;

  const later = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;

  /** Prend jusqu'à `batchSize` nœuds dus et pose le bail. */
  async function claimDue(): Promise<DueNode[]> {
    return db.transaction(async (tx) => {
      const due = await tx
        .select({
          nodeId: triggerStates.nodeId,
          cursorText: sql<string | null>`${triggerStates.cursor}::text`,
          service: workflowNodes.service,
          type: workflowNodes.type,
          config: workflowNodes.config,
          userId: workflows.userId,
        })
        .from(triggerStates)
        .innerJoin(workflowNodes, eq(workflowNodes.id, triggerStates.nodeId))
        .innerJoin(workflows, eq(workflows.id, workflowNodes.workflowId))
        .where(and(lte(triggerStates.nextPollAt, sql`now()`), eq(workflows.enabled, true)))
        .orderBy(asc(triggerStates.nextPollAt))
        .limit(batchSize)
        .for("update", { of: triggerStates, skipLocked: true });
      if (due.length === 0) return [];
      const leased = await tx.update(triggerStates)
        .set({ nextPollAt: later(leaseMs) })
        .where(inArray(triggerStates.nodeId, due.map((node) => node.nodeId)))
        .returning({ nodeId: triggerStates.nodeId, lease: sql<string>`${triggerStates.nextPollAt}::text` });
      const leaseOf = new Map(leased.map((row) => [row.nodeId, row.lease]));
      return due.map((node) => ({ ...node, lease: leaseOf.get(node.nodeId)! }));
    });
  }

  /** La ligne de ce nœud, seulement si elle porte encore le bail de cette prise. */
  const sameClaim = (node: DueNode) =>
    and(eq(triggerStates.nodeId, node.nodeId), sql`${triggerStates.nextPollAt} = ${node.lease}::timestamptz`);

  /**
   * Prochain poll dans `delayMs`. Avec `error` (code stable) : le poll a échoué, l'échec est gardé avec sa date pour
   * être montré aux clients (WorkflowSummary.trigger_error). Il est effacé au prochain poll réussi.
   */
  async function reschedule(node: DueNode, delayMs: number, error?: string) {
    await db.update(triggerStates)
      .set({ nextPollAt: later(delayMs), ...(error === undefined ? {} : { lastError: error, lastErrorAt: sql`now()` }) })
      .where(sameClaim(node));
  }

  function findAction(node: DueNode): { service: Service; action: PollingAction } | undefined {
    const service = registry.find((s) => s.id === node.service);
    const action = service?.actions.find((a) => a.type === node.type);
    return service && action?.mode === "polling" ? { service, action } : undefined;
  }

  async function pollOne(node: DueNode): Promise<void> {
    const found = findAction(node);
    const parsed = found?.action.params.safeParse(node.config);
    if (!found || !parsed?.success) {
      const code = found ? "invalid_config" : "unknown_node";
      log(`polling : nœud ${node.nodeId} ignoré — ${code}`);
      await reschedule(node, BROKEN_NODE_RETRY_MS, code);
      return;
    }
    const { service, action } = found;
    const interval = action.pollIntervalMs ?? defaultIntervalMs;
    const cursor: unknown = node.cursorText === null ? null : JSON.parse(node.cursorText);

    let result: Awaited<ReturnType<PollingAction["poll"]>>;
    try {
      const config = parsed.data;
      await authorize?.({ userId: node.userId, service: service.id, type: action.type, config });
      const credentials = await credentialsFor(node.userId, service);
      result = await callService((callSignal) => action.poll(config, cursor, { credentials, signal: callSignal }), { timeoutMs, signal });
      // Un curseur absent ferait de chaque poll un premier poll : le déclencheur ne se déclencherait jamais.
      if (result.cursor === null || result.cursor === undefined) throw new JobError("invalid_cursor");
    } catch (error) {
      const lasting = error instanceof JobError && LASTING_REFUSALS.has(error.code);
      const delay = lasting ? Math.max(interval, REFUSED_NODE_RETRY_MS) : interval;
      // Arrêt du worker : ce n'est pas un échec du déclencheur, rien n'est montré à l'utilisateur.
      if (signal?.aborted) return reschedule(node, delay);
      log(`polling : nœud ${node.nodeId} (${service.id}/${action.type}) en échec — ${describeError(error)}`);
      // Même règle que jobs.error : un code stable, jamais le message brut (qui peut contenir un secret).
      await reschedule(node, delay, toStoredError(error));
      return;
    }

    const baseline = node.cursorText === null;
    // Le curseur attendu en base : celui lu à la prise, comparé sur son texte exact.
    const sameCursor = node.cursorText === null
      ? sql`${triggerStates.cursor} IS NULL`
      : sql`${triggerStates.cursor} = ${node.cursorText}::jsonb`;

    await db.transaction(async (tx) => {
      const updated = await tx.update(triggerStates)
        .set({ cursor: storable(result.cursor), nextPollAt: later(interval), updatedAt: sql`now()`, lastError: null, lastErrorAt: null })
        .where(and(sameClaim(node), sameCursor))
        .returning({ nodeId: triggerStates.nodeId });
      // Nœud supprimé, bail perdu ou curseur déjà avancé ailleurs : rien n'est écrit.
      if (updated.length === 0) return;
      if (baseline) return;
      // Les unes après les autres : recordOccurrence ouvre un SAVEPOINT, qui ne se partage pas en parallèle.
      for (const occurrence of result.occurrences) {
        await recordOccurrence(tx, node.nodeId, occurrence);
      }
    });
  }

  return {
    /** Polle les nœuds dus. Renvoie le nombre de nœuds pris. Une erreur de la base remonte ; celle d'un service non. */
    async pollDue(): Promise<number> {
      const due = await claimDue();
      await Promise.all(due.map(async (node) => {
        try {
          await pollOne(node);
        } catch (error) {
          // Erreur de la base pendant l'enregistrement : le bail fera repoller le nœud, le curseur n'a pas bougé.
          log(`polling : nœud ${node.nodeId} non enregistré — ${describeError(error)}`);
        }
      }));
      return due.length;
    },
  };
}
