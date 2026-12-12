// Service GitHub : déclencheurs par webhook (nouvelle issue, push) et création d'issue
// (doc/adr/0003-webhooks-recus-par-api.md, doc/schema-db.md, section 7).
//
// L'utilisateur connecte GitHub par OAuth2 : tous les appels partent avec SON jeton, donc GitHub ne laisse agir que
// sur les dépôts auxquels il a accès. À l'activation, l'api crée un webhook sur le dépôt (subscribe), avec un secret
// propre au nœud ; GitHub signe chaque envoi avec ce secret (HMAC-SHA256 du corps brut), et la route
// POST /webhooks/github/{nodeId} refuse tout envoi mal signé avant d'écrire quoi que ce soit.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { JobError } from "../worker/errors.js";
import type { CallContext, Occurrence, Reaction, Service, WebhookAction, WebhookHeaders } from "./types.js";

const API_URL = "https://api.github.com";
const USER_AGENT = "AREA";

export type GithubDependencies = {
  /** Client HTTP, remplacé dans les tests. */
  fetch?: typeof fetch;
};

// Codes d'erreur stables, stockés tels quels sur le job (voir src/worker/errors.ts).
const HTTP_ERRORS: Record<number, string> = {
  401: "github_unauthorized",
  403: "github_forbidden",
  404: "github_not_found",
  410: "github_not_found",
  422: "github_rejected",
  429: "github_rate_limited",
};

/** `propriétaire/dépôt`, avec les caractères que GitHub autorise. Jamais `.` ni `..` : ce serait un autre chemin. */
const repo = z.string().max(140).regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/)
  .refine((value) => !/\/\.{1,2}$/.test(value), "dépôt invalide");

/** Revalide le dépôt juste avant de l'insérer dans une URL (même raison que pour les salons Discord). */
function checkedRepo(value: unknown): string {
  const parsed = repo.safeParse(value);
  if (!parsed.success) throw new JobError("github_invalid_repo");
  return parsed.data;
}

const sameRepo = (a: unknown, b: unknown) =>
  typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

const text = (fr: string, en: string) => ({ fr, en });

export function createGithubService(dependencies: GithubDependencies = {}): Service {
  const fetchImpl = dependencies.fetch ?? fetch;

  /** Appelle l'API GitHub avec le jeton de l'utilisateur. Les erreurs ne contiennent jamais le jeton. */
  async function request<T>(method: "GET" | "POST" | "DELETE", path: string, schema: z.ZodType<T>,
    { credentials, signal }: CallContext, body?: unknown): Promise<T> {
    if (!credentials) throw new JobError("github_not_connected");
    let response: Response;
    try {
      response = await fetchImpl(`${API_URL}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${credentials.accessToken}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": USER_AGENT,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw error; // délai dépassé ou arrêt : callService donne la raison
      throw new JobError("github_unreachable");
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      // GitHub signale aussi la limite de débit par un 403 avec x-ratelimit-remaining à 0.
      if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
        throw new JobError("github_rate_limited");
      }
      throw new JobError(HTTP_ERRORS[response.status] ?? "github_unavailable");
    }
    if (response.status === 204) return schema.parse(undefined);
    const data: unknown = await response.json().catch(() => undefined);
    if (signal.aborted) throw signal.reason;
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new JobError("github_bad_response");
    return parsed.data;
  }

  /** Crée le webhook du dépôt pour `events`, avec un secret neuf, propre à ce nœud. */
  async function createHook(repoName: unknown, events: string[], callbackUrl: string, context: CallContext) {
    const secret = randomBytes(32).toString("hex");
    const hook = await request("POST", `/repos/${checkedRepo(repoName)}/hooks`, z.looseObject({ id: z.number() }), context, {
      name: "web", active: true, events,
      config: { url: callbackUrl, content_type: "json", secret, insecure_ssl: "0" },
    });
    return { externalId: String(hook.id), secret };
  }

  /** Supprime le webhook. Déjà supprimé chez GitHub (404) : c'est le résultat voulu. */
  async function deleteHook(repoName: unknown, externalId: string, context: CallContext) {
    if (!/^\d+$/.test(externalId)) throw new JobError("github_invalid_hook");
    try {
      await request("DELETE", `/repos/${checkedRepo(repoName)}/hooks/${externalId}`, z.unknown(), context);
    } catch (error) {
      if (!(error instanceof JobError && error.code === "github_not_found")) throw error;
    }
  }

  /** Signature GitHub : `x-hub-signature-256: sha256=<HMAC-SHA256 du corps brut, en hexadécimal>`. */
  function verifySignature(rawBody: Buffer, headers: WebhookHeaders, secret: string): boolean {
    const received = headers["x-hub-signature-256"];
    if (typeof received !== "string" || !/^sha256=[0-9a-f]{64}$/.test(received)) return false;
    const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
    return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
  }

  const repoParams = z.strictObject({ repo });

  const issueEvent = z.looseObject({
    action: z.string(),
    issue: z.looseObject({
      id: z.number(),
      number: z.number(),
      title: z.string(),
      html_url: z.string(),
      body: z.string().nullable().optional(),
      user: z.looseObject({ login: z.string() }),
      labels: z.array(z.looseObject({ name: z.string() })).optional(),
    }),
    repository: z.looseObject({ full_name: z.string() }),
  });

  const newIssue: WebhookAction<typeof repoParams> = {
    mode: "webhook",
    type: "new_issue",
    name: text("Nouvelle issue", "New issue"),
    description: text(
      "Se déclenche quand une issue est ouverte sur le dépôt. Il faut les droits d'administration du dépôt pour y créer le webhook.",
      "Fires when an issue is opened on the repository. Creating the webhook requires admin rights on the repository.",
    ),
    params: repoParams,
    outputs: [
      { key: "number", type: "number", description: text("Numéro de l'issue", "Issue number") },
      { key: "title", type: "string", description: text("Titre", "Title") },
      { key: "url", type: "string", description: text("Lien vers l'issue", "Issue link") },
      { key: "labels", type: "string", description: text("Étiquettes, séparées par des virgules", "Labels, comma separated") },
      { key: "author", type: "string", description: text("Auteur (login GitHub)", "Author (GitHub login)") },
      { key: "body", type: "string", description: text("Description de l'issue", "Issue description") },
      { key: "repo", type: "string", description: text("Dépôt", "Repository") },
    ],
    subscribe: (config, callbackUrl, context) => createHook(config.repo, ["issues"], callbackUrl, context),
    unsubscribe: (config, externalId, context) => deleteHook(config.repo, externalId, context),
    verifySignature,
    parseEvent(body, headers): Occurrence | null {
      if (headers["x-github-event"] !== "issues") return null; // ping à la création, autres événements
      const parsed = issueEvent.safeParse(body);
      if (!parsed.success || parsed.data.action !== "opened") return null;
      const { issue, repository } = parsed.data;
      return {
        externalId: `issue:${issue.id}`, // une issue n'est ouverte qu'une fois : un renvoi de GitHub est ignoré
        output: {
          number: issue.number,
          title: issue.title,
          url: issue.html_url,
          labels: (issue.labels ?? []).map((label) => label.name).join(", "),
          author: issue.user.login,
          body: issue.body ?? "",
          repo: repository.full_name,
        },
      };
    },
  };

  const pushParams = z.strictObject({
    repo,
    // Branche à surveiller ; sans elle, tout push sur une branche du dépôt.
    branch: z.string().min(1).max(255).regex(/^[^\s~^:?*[\\]+$/).optional(),
  });
  const pushEvent = z.looseObject({
    ref: z.string(),
    after: z.string(),
    deleted: z.boolean().optional(),
    commits: z.array(z.unknown()).optional(),
    compare: z.string().optional(),
    pusher: z.looseObject({ name: z.string() }).optional(),
    head_commit: z.looseObject({
      id: z.string(),
      message: z.string(),
      url: z.string(),
      author: z.looseObject({ name: z.string() }).optional(),
    }).nullable().optional(),
    repository: z.looseObject({ full_name: z.string() }),
  });

  const newPush: WebhookAction<typeof pushParams> = {
    mode: "webhook",
    type: "new_push",
    name: text("Nouveau push", "New push"),
    description: text(
      "Se déclenche à chaque push de commits sur le dépôt, ou sur la branche choisie. La suppression d'une branche est ignorée.",
      "Fires on each push of commits to the repository, or to the chosen branch. Deleting a branch is ignored.",
    ),
    params: pushParams,
    outputs: [
      { key: "branch", type: "string", description: text("Branche", "Branch") },
      { key: "author", type: "string", description: text("Auteur du push", "Pusher") },
      { key: "message", type: "string", description: text("Message du dernier commit", "Last commit message") },
      { key: "commit_id", type: "string", description: text("Identifiant du dernier commit", "Last commit id") },
      { key: "commit_url", type: "string", description: text("Lien vers le dernier commit", "Last commit link") },
      { key: "commit_count", type: "number", description: text("Nombre de commits poussés", "Number of pushed commits") },
      { key: "repo", type: "string", description: text("Dépôt", "Repository") },
    ],
    subscribe: (config, callbackUrl, context) => createHook(config.repo, ["push"], callbackUrl, context),
    unsubscribe: (config, externalId, context) => deleteHook(config.repo, externalId, context),
    verifySignature,
    parseEvent(body, headers, config): Occurrence | null {
      if (headers["x-github-event"] !== "push") return null;
      const parsed = pushEvent.safeParse(body);
      if (!parsed.success) return null;
      const event = parsed.data;
      // Branche supprimée, tag, ou push sans commit : rien à annoncer.
      if (event.deleted || !event.head_commit || !event.ref.startsWith("refs/heads/")) return null;
      if (config.branch !== undefined && event.ref !== `refs/heads/${config.branch}`) return null;
      return {
        // Un push = une branche qui avance jusqu'à `after` : un renvoi du même push est ignoré.
        externalId: `push:${event.ref}:${event.after}`,
        output: {
          branch: event.ref.slice("refs/heads/".length),
          author: event.pusher?.name ?? event.head_commit.author?.name ?? "",
          message: event.head_commit.message,
          commit_id: event.head_commit.id,
          commit_url: event.head_commit.url,
          commit_count: event.commits?.length ?? 1,
          repo: event.repository.full_name,
        },
      };
    },
  };

  const createIssueParams = z.strictObject({
    repo,
    title: z.string().min(1).max(256).regex(/\S/),
    body: z.string().max(65_536).optional(),
  });
  const createIssue: Reaction<typeof createIssueParams> = {
    type: "create_issue",
    name: text("Créer une issue", "Create an issue"),
    description: text("Ouvre une issue sur le dépôt, au nom du compte GitHub connecté.", "Opens an issue on the repository, as the connected GitHub account."),
    params: createIssueParams,
    // Écrit en dur : sinon la règle des boucles (ci-dessous) ne pourrait pas savoir quel dépôt est visé.
    literalParams: ["repo"],
    outputs: [
      { key: "number", type: "number", description: text("Numéro de l'issue créée", "Created issue number") },
      { key: "url", type: "string", description: text("Lien vers l'issue créée", "Created issue link") },
    ],
    // « Nouvelle issue sur X → créer une issue sur X » : chaque issue créée redéclencherait le workflow (#128).
    loopsWith: (trigger, config) =>
      trigger.service === "github" && trigger.type === "new_issue" && sameRepo(trigger.config.repo, config.repo),
    async execute(config, context) {
      const created = await request("POST", `/repos/${checkedRepo(config.repo)}/issues`,
        z.looseObject({ number: z.number(), html_url: z.string() }), context,
        { title: config.title, ...(config.body === undefined ? {} : { body: config.body }) });
      return { number: created.number, url: created.html_url };
    },
  };

  return {
    id: "github",
    name: text("GitHub", "GitHub"),
    auth: "oauth2",
    actions: [newIssue, newPush],
    reactions: [createIssue],
  };
}
