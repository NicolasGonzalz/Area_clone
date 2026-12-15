// Schéma de la base, traduit de doc/schema-db.md (qui reste la référence et explique chaque choix).
import { sql } from "drizzle-orm";
import {
  boolean, check, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const nodeKind = pgEnum("node_kind", ["trigger", "condition", "reaction"]);
export const nodeBranch = pgEnum("node_branch", ["then", "else"]);
export const connectionStatus = pgEnum("connection_status", ["active", "revoked"]);
export const jobStatus = pgEnum("job_status", ["pending", "running", "done", "failed"]);
export const runStatus = pgEnum("run_status", ["running", "success", "failed"]);
export const stepStatus = pgEnum("step_status", ["success", "failed"]);
export const oauthPurpose = pgEnum("oauth_purpose", ["login", "connection"]);
export const clientKind = pgEnum("client_kind", ["web", "mobile"]);

// ===== Identité =====

export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull().unique(),
  emailVerifiedAt: timestamp({ withTimezone: true }),
  passwordHash: text(),
  oidcProvider: text(),
  oidcSub: text(),
  // Preuve RGPD : date et version des conditions d'utilisation acceptées (à l'inscription ou avant le login OIDC).
  termsAcceptedAt: timestamp({ withTimezone: true }).notNull(),
  termsVersion: text().notNull(),
  createdAt: createdAt(),
}, (t) => [
  unique("users_oidc_identity").on(t.oidcProvider, t.oidcSub),
  check("users_oidc_pair", sql`(${t.oidcProvider} IS NULL) = (${t.oidcSub} IS NULL)`),
  check("users_has_login", sql`${t.passwordHash} IS NOT NULL OR ${t.oidcSub} IS NOT NULL`),
]);

export const emailVerifications = pgTable("email_verifications", {
  tokenHash: text().primaryKey(),
  userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text().primaryKey(),
  userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

// Login OIDC ou connexion d'un service en cours, entre /authorize et /callback (valable quelques minutes).
export const oauthStates = pgTable("oauth_states", {
  stateHash: text().primaryKey(),                // SHA-256 du `state` envoyé au fournisseur
  purpose: oauthPurpose().notNull(),
  provider: text().notNull(),                    // 'google' pour un login, id du service pour une connexion
  client: clientKind().notNull(),
  codeVerifier: text().notNull(),                // PKCE entre le serveur et le fournisseur
  nonce: text(),                                 // OIDC : lie le jeton d'identité à cette demande
  userId: uuid().references(() => users.id, { onDelete: "cascade" }),   // connexion : qui connecte le service
  acceptedTerms: boolean().notNull().default(false),                    // login : case cochée avant le bouton
  browserBindingHash: text(),                    // web : hash du cookie temporaire posé à /authorize
  clientCodeChallenge: text(),                   // mobile : PKCE entre l'application et le serveur
  clientState: text(),                           // mobile : state de l'application, renvoyé tel quel
  expiresAt: timestamp({ withTimezone: true }).notNull(),
}, (t) => [
  index("oauth_states_expires_at").on(t.expiresAt),
  check("oauth_states_owner", sql`(${t.purpose} = 'connection') = (${t.userId} IS NOT NULL)`),
  check("oauth_states_nonce", sql`(${t.purpose} = 'login') = (${t.nonce} IS NOT NULL)`),
  check("oauth_states_terms_on_login", sql`${t.purpose} = 'login' OR NOT ${t.acceptedTerms}`),
  check("oauth_states_web_binding", sql`(${t.client} = 'web') = (${t.browserBindingHash} IS NOT NULL)`),
  check("oauth_states_mobile_pkce", sql`(${t.client} = 'mobile') = (${t.clientCodeChallenge} IS NOT NULL)`),
  check("oauth_states_mobile_state", sql`${t.client} = 'mobile' OR ${t.clientState} IS NULL`),
]);

// Code à usage unique remis au mobile après un login OIDC, échangé contre une session (POST /auth/oidc/exchange).
export const oidcExchangeCodes = pgTable("oidc_exchange_codes", {
  codeHash: text().primaryKey(),
  userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
  codeChallenge: text().notNull(),               // le code ne sert qu'avec le code_verifier correspondant
  expiresAt: timestamp({ withTimezone: true }).notNull(),
}, (t) => [
  index("oidc_exchange_codes_expires_at").on(t.expiresAt),
]);

export const serviceConnections = pgTable("service_connections", {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
  service: text().notNull(),
  status: connectionStatus().notNull().default("active"),
  accessToken: text().notNull(),
  refreshToken: text(),
  expiresAt: timestamp({ withTimezone: true }),
  scopes: text().array().notNull(),
  extra: jsonb(),
  createdAt: createdAt(),
}, (t) => [
  unique("service_connections_one_per_service").on(t.userId, t.service),
]);

// ===== Workflows =====

export const workflows = pgTable("workflows", {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text().notNull(),
  enabled: boolean().notNull().default(false),
  createdAt: createdAt(),
}, (t) => [
  index("workflows_user_created").on(t.userId, t.createdAt), // liste des workflows d'un utilisateur, du plus récent
]);

export const workflowNodes = pgTable("workflow_nodes", {
  id: uuid().primaryKey().defaultRandom(),
  workflowId: uuid().notNull().references(() => workflows.id, { onDelete: "cascade" }),
  key: text().notNull(),
  position: integer().notNull(),
  kind: nodeKind().notNull(),
  branch: nodeBranch(),
  service: text(),
  type: text(),
  config: jsonb().notNull(),
}, (t) => [
  unique("workflow_nodes_key").on(t.workflowId, t.key),
  unique("workflow_nodes_position").on(t.workflowId, t.position),
  uniqueIndex("one_condition_per_workflow").on(t.workflowId).where(sql`${t.kind} = 'condition'`),
  check("workflow_nodes_key_format", sql`${t.key} ~ '^[a-z][a-z0-9_]*$'`),
  check("workflow_nodes_trigger_key", sql`(${t.kind} = 'trigger') = (${t.key} = 'trigger')`),
  check("workflow_nodes_trigger_first", sql`(${t.kind} = 'trigger') = (${t.position} = 1)`),
  check("workflow_nodes_branch_on_reaction", sql`${t.kind} = 'reaction' OR ${t.branch} IS NULL`),
  check("workflow_nodes_service_type", sql`(${t.kind} = 'condition' AND ${t.service} IS NULL AND ${t.type} IS NULL)
      OR (${t.kind} <> 'condition' AND ${t.service} IS NOT NULL AND ${t.type} IS NOT NULL)`),
]);

// ===== Détection des occurrences =====

export const triggerStates = pgTable("trigger_states", {
  nodeId: uuid().primaryKey().references(() => workflowNodes.id, { onDelete: "cascade" }),
  cursor: jsonb(),
  nextPollAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  // Dernier échec du poll (code stable, ex. `weather_not_configured`), effacé au poll réussi suivant.
  // Exposé aux clients (WorkflowSummary.trigger_error) : une AREA activée qui ne fait rien dit pourquoi.
  lastError: text(),
  lastErrorAt: timestamp({ withTimezone: true }),
}, (t) => [
  index("trigger_states_due").on(t.nextPollAt),
  check("trigger_states_error_at", sql`(${t.lastError} IS NULL) = (${t.lastErrorAt} IS NULL)`),
]);

export const webhookSubscriptions = pgTable("webhook_subscriptions", {
  id: uuid().primaryKey().defaultRandom(),
  nodeId: uuid().notNull().unique().references(() => workflowNodes.id, { onDelete: "cascade" }),
  service: text().notNull(),
  externalId: text().notNull(),
  secret: text().notNull(),
  createdAt: createdAt(),
});

export const triggerEvents = pgTable("trigger_events", {
  id: uuid().primaryKey().defaultRandom(),
  nodeId: uuid().notNull().references(() => workflowNodes.id, { onDelete: "cascade" }),
  externalId: text().notNull(),
  receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("trigger_events_occurrence").on(t.nodeId, t.externalId),
  index("trigger_events_received_at").on(t.receivedAt),
]);

// ===== Exécution =====

export const jobs = pgTable("jobs", {
  id: uuid().primaryKey().defaultRandom(),
  workflowId: uuid().notNull().references(() => workflows.id, { onDelete: "cascade" }),
  eventId: uuid().unique().references(() => triggerEvents.id, { onDelete: "set null" }),
  payload: jsonb().notNull(),
  status: jobStatus().notNull().default("pending"),
  runAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lockedAt: timestamp({ withTimezone: true }),
  attempts: integer().notNull().default(0),
  // Identifiant de la prise en cours, tiré à chaque prise : seul le worker qui le détient peut renouveler le bail,
  // écrire une étape et clore le job. Un worker en retard (bail perdu, job rejoué) ne touche plus à rien.
  claimId: uuid(),
  error: text(),                                 // code de l'échec (`interrupted`, `database_error`…), jamais un message brut ; NULL sinon
  createdAt: createdAt(),
}, (t) => [
  index("jobs_pending").on(t.runAt).where(sql`${t.status} = 'pending'`),
  index("jobs_running").on(t.lockedAt).where(sql`${t.status} = 'running'`),
  index("jobs_workflow").on(t.workflowId), // désactivation (jobs en attente annulés), cascade à la suppression
  check("jobs_running_is_locked", sql`(${t.status} = 'running') = (${t.lockedAt} IS NOT NULL)`),
]);

export const runs = pgTable("runs", {
  id: uuid().primaryKey().defaultRandom(),
  workflowId: uuid().notNull().references(() => workflows.id, { onDelete: "cascade" }),
  jobId: uuid().notNull().references(() => jobs.id, { onDelete: "cascade" }),
  status: runStatus().notNull(),
  startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp({ withTimezone: true }),
}, (t) => [
  index("runs_workflow_started").on(t.workflowId, t.startedAt), // historique : GET /workflows/{id}/runs, du plus récent
  index("runs_job").on(t.jobId), // fin d'un job (son run est clos avec lui), cascade à la suppression du job
]);

export const runSteps = pgTable("run_steps", {
  id: uuid().primaryKey().defaultRandom(),
  runId: uuid().notNull().references(() => runs.id, { onDelete: "cascade" }),
  nodeId: uuid().references(() => workflowNodes.id, { onDelete: "set null" }),
  nodeKey: text().notNull(),
  service: text(),
  type: text(),
  position: integer().notNull(),                 // ordre d'exécution dans le run, à partir de 1
  status: stepStatus().notNull(),
  input: jsonb(),
  output: jsonb(),
  error: text(),
  startedAt: timestamp({ withTimezone: true }).notNull(),
  finishedAt: timestamp({ withTimezone: true }).notNull(),
}, (t) => [
  unique("run_steps_position").on(t.runId, t.position),
  check("run_steps_error_iff_failed", sql`(${t.status} = 'failed') = (${t.error} IS NOT NULL)`),
]);