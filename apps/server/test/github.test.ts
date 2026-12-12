// Service GitHub, sans réseau : `fetch` est remplacé, chaque test dit ce que « GitHub » répond.
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createGithubService } from "../src/services/github.js";
import type { CallContext, Reaction, WebhookAction } from "../src/services/types.js";
import { services } from "../src/services/registry.js";
import { JobError } from "../src/worker/errors.js";
import { validateWorkflow } from "../src/workflows/validate.js";

type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };

function fakeGithub(answer: (call: Call) => Response | Promise<Response> = () => Response.json({})) {
  const calls: Call[] = [];
  const fakeFetch: typeof fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const call = {
      method: init?.method ?? "GET", url: String(url), headers: init?.headers as Record<string, string>,
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    };
    calls.push(call);
    return answer(call);
  };
  const service = createGithubService({ fetch: fakeFetch });
  return {
    calls,
    newIssue: service.actions.find((a) => a.type === "new_issue") as WebhookAction,
    newPush: service.actions.find((a) => a.type === "new_push") as WebhookAction,
    createIssue: service.reactions.find((r) => r.type === "create_issue") as Reaction,
  };
}

const context = (accessToken: string | null = "jeton-github"): CallContext =>
  ({ credentials: accessToken === null ? null : { accessToken }, signal: new AbortController().signal });
const code = (promise: Promise<unknown>) => promise.then(() => "ok", (error: unknown) =>
  error instanceof JobError ? error.code : `inattendu : ${String(error)}`);

describe("webhook : création et suppression", () => {
  it("crée le webhook du dépôt avec le jeton de l'utilisateur, un secret neuf et l'adresse de retour", async () => {
    const github = fakeGithub(() => Response.json({ id: 4242 }, { status: 201 }));
    const created = await github.newIssue.subscribe({ repo: "area-team/area" }, "https://area.example/api/webhooks/github/n1", context());

    expect(created.externalId).toBe("4242");
    expect(created.secret).toMatch(/^[0-9a-f]{64}$/);
    const [call] = github.calls;
    expect(call).toMatchObject({ method: "POST", url: "https://api.github.com/repos/area-team/area/hooks" });
    expect(call!.headers.authorization).toBe("Bearer jeton-github");
    expect(call!.body).toEqual({
      name: "web", active: true, events: ["issues"],
      config: { url: "https://area.example/api/webhooks/github/n1", content_type: "json", secret: created.secret, insecure_ssl: "0" },
    });
    // Deux abonnements n'ont jamais le même secret.
    expect((await github.newIssue.subscribe({ repo: "area-team/area" }, "u", context())).secret).not.toBe(created.secret);
  });

  it("le push s'abonne à l'événement push", async () => {
    const github = fakeGithub(() => Response.json({ id: 1 }, { status: 201 }));
    await github.newPush.subscribe({ repo: "a/b", branch: "main" }, "u", context());
    expect((github.calls[0]!.body as { events: string[] }).events).toEqual(["push"]);
  });

  it("traduit les refus de GitHub en codes stables, et échoue sans connexion sans appeler GitHub", async () => {
    for (const [status, expected] of [[404, "github_not_found"], [403, "github_forbidden"], [401, "github_unauthorized"],
      [422, "github_rejected"], [500, "github_unavailable"]] as const) {
      const github = fakeGithub(() => new Response("{}", { status }));
      expect(await code(github.newIssue.subscribe({ repo: "a/b" }, "u", context())), String(status)).toBe(expected);
    }
    const limited = fakeGithub(() => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } }));
    expect(await code(limited.newIssue.subscribe({ repo: "a/b" }, "u", context()))).toBe("github_rate_limited");

    const github = fakeGithub();
    expect(await code(github.newIssue.subscribe({ repo: "a/b" }, "u", context(null)))).toBe("github_not_connected");
    expect(github.calls).toEqual([]);
  });

  it("refuse un dépôt qui changerait le chemin appelé, avant tout appel", async () => {
    const github = fakeGithub();
    for (const repo of ["a/..", "a/.", "../b", "a/b/hooks", "a", "a/b?x=1"]) {
      expect(await code(github.newIssue.subscribe({ repo }, "u", context())), repo).toBe("github_invalid_repo");
    }
    expect(github.calls).toEqual([]);
  });

  it("supprime le webhook ; déjà supprimé chez GitHub (404), c'est réussi", async () => {
    const github = fakeGithub(() => new Response(null, { status: 204 }));
    await github.newIssue.unsubscribe({ repo: "a/b" }, "4242", context());
    expect(github.calls[0]).toMatchObject({ method: "DELETE", url: "https://api.github.com/repos/a/b/hooks/4242" });

    expect(await code(fakeGithub(() => new Response("{}", { status: 404 })).newIssue.unsubscribe({ repo: "a/b" }, "1", context()))).toBe("ok");
    expect(await code(fakeGithub().newIssue.unsubscribe({ repo: "a/b" }, "../x", context()))).toBe("github_invalid_hook");
  });
});

describe("webhook : signature", () => {
  const { newIssue } = fakeGithub();
  const secret = "secret-du-noeud";
  const body = Buffer.from('{"action":"opened"}');
  const sign = (raw: Buffer, key = secret) => `sha256=${createHmac("sha256", key).update(raw).digest("hex")}`;

  it("accepte la signature HMAC-SHA256 du corps brut", () => {
    expect(newIssue.verifySignature(body, { "x-hub-signature-256": sign(body) }, secret)).toBe(true);
  });

  it("refuse un corps modifié, un autre secret, une signature absente ou mal formée", () => {
    expect(newIssue.verifySignature(Buffer.from('{"action":"opened" }'), { "x-hub-signature-256": sign(body) }, secret)).toBe(false);
    expect(newIssue.verifySignature(body, { "x-hub-signature-256": sign(body, "autre") }, secret)).toBe(false);
    expect(newIssue.verifySignature(body, {}, secret)).toBe(false);
    expect(newIssue.verifySignature(body, { "x-hub-signature-256": "sha256=abc" }, secret)).toBe(false);
    expect(newIssue.verifySignature(body, { "x-hub-signature-256": sign(body).replace("sha256=", "sha1=") }, secret)).toBe(false);
  });
});

describe("webhook : événements", () => {
  const { newIssue, newPush } = fakeGithub();
  const repoConfig = { repo: "a/b" };
  const issue = (action: string, labels = [{ name: "bug" }, { name: "urgent" }]) => ({
    action,
    issue: { id: 9001, number: 12, title: "Le login plante", html_url: "https://github.com/a/b/issues/12", body: null, user: { login: "marin" }, labels },
    repository: { full_name: "a/b" },
  });

  it("une issue ouverte devient une occurrence, identifiée par l'issue", () => {
    expect(newIssue.parseEvent(issue("opened"), { "x-github-event": "issues" }, repoConfig)).toEqual({
      externalId: "issue:9001",
      output: { number: 12, title: "Le login plante", url: "https://github.com/a/b/issues/12", labels: "bug, urgent", author: "marin", body: "", repo: "a/b" },
    });
  });

  it("ignore les autres actions, les autres événements et le ping de création", () => {
    expect(newIssue.parseEvent(issue("closed"), { "x-github-event": "issues" }, repoConfig)).toBeNull();
    expect(newIssue.parseEvent(issue("opened"), { "x-github-event": "ping" }, repoConfig)).toBeNull();
    expect(newIssue.parseEvent({ zen: "x" }, { "x-github-event": "issues" }, repoConfig)).toBeNull();
  });

  const push = (overrides: Record<string, unknown> = {}) => ({
    ref: "refs/heads/main", after: "abc123", commits: [{}, {}], pusher: { name: "nicolas" },
    head_commit: { id: "abc123", message: "fix: login", url: "https://github.com/a/b/commit/abc123", author: { name: "Nicolas" } },
    repository: { full_name: "a/b" }, ...overrides,
  });

  it("un push sur une branche devient une occurrence, identifiée par la branche et le commit", () => {
    expect(newPush.parseEvent(push(), { "x-github-event": "push" }, repoConfig)).toEqual({
      externalId: "push:refs/heads/main:abc123",
      output: { branch: "main", author: "nicolas", message: "fix: login", commit_id: "abc123", commit_url: "https://github.com/a/b/commit/abc123", commit_count: 2, repo: "a/b" },
    });
  });

  it("ignore une branche supprimée, un tag, un push sans commit, et un push vers une autre branche que celle choisie", () => {
    const event = { "x-github-event": "push" };
    expect(newPush.parseEvent(push({ deleted: true }), event, repoConfig)).toBeNull();
    expect(newPush.parseEvent(push({ ref: "refs/tags/v1" }), event, repoConfig)).toBeNull();
    expect(newPush.parseEvent(push({ head_commit: null }), event, repoConfig)).toBeNull();
    expect(newPush.parseEvent(push({ ref: "refs/heads/dev" }), event, { ...repoConfig, branch: "main" })).toBeNull();
    expect(newPush.parseEvent(push(), event, { ...repoConfig, branch: "main" })?.output.branch).toBe("main");
    // « main » ne correspond pas à une branche « main-old » : comparaison exacte.
    expect(newPush.parseEvent(push({ ref: "refs/heads/main-old" }), event, { ...repoConfig, branch: "main" })).toBeNull();
  });
});

describe("réaction create_issue", () => {
  it("ouvre l'issue avec le jeton de l'utilisateur et renvoie son numéro et son lien", async () => {
    const github = fakeGithub(() => Response.json({ number: 7, html_url: "https://github.com/a/b/issues/7" }, { status: 201 }));
    expect(await github.createIssue.execute({ repo: "a/b", title: "Vérifier", body: "Détail" }, context()))
      .toEqual({ number: 7, url: "https://github.com/a/b/issues/7" });
    expect(github.calls[0]).toMatchObject({ method: "POST", url: "https://api.github.com/repos/a/b/issues", body: { title: "Vérifier", body: "Détail" } });
  });

  it("une réponse inattendue échoue avec github_bad_response, GitHub injoignable avec github_unreachable", async () => {
    expect(await code(fakeGithub(() => Response.json({ ok: true })).createIssue.execute({ repo: "a/b", title: "x" }, context())))
      .toBe("github_bad_response");
    const down = createGithubService({ fetch: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch });
    expect(await code(down.reactions[0]!.execute({ repo: "a/b", title: "x" }, context()))).toBe("github_unreachable");
  });
});

describe("validation à l'enregistrement (#128 : boucles évidentes)", () => {
  const workflow = (triggerRepo: string, targetRepo: string) => ({
    name: "Boucle ?",
    trigger: { service: "github", type: "new_issue", config: { repo: triggerRepo } },
    steps: [{ key: "node_1", service: "github", type: "create_issue", config: { repo: targetRepo, title: "Copie : {{ trigger.title }}" } }],
  });

  it("refuse « nouvelle issue sur X → créer une issue sur X », même écrit avec d'autres majuscules", () => {
    expect(validateWorkflow(workflow("Area-Team/Area", "area-team/area"), services))
      .toEqual([{ path: "steps[0]", message: "Boucle : cette réaction redéclencherait ce même workflow à chaque exécution" }]);
  });

  it("accepte une issue créée sur un autre dépôt, et refuse un dépôt cible en {{ }}", () => {
    expect(validateWorkflow(workflow("area-team/area", "area-team/qa"), services)).toEqual([]);
    expect(validateWorkflow(workflow("area-team/area", "{{ trigger.repo }}"), services).map((issue) => issue.path))
      .toContain("steps[0].config.repo");
  });

  it("le catalogue publie GitHub en OAuth2 avec ses 2 déclencheurs et sa réaction", () => {
    const github = services.find((service) => service.id === "github")!;
    expect(github.auth).toBe("oauth2");
    expect(github.actions.map((action) => [action.type, action.mode])).toEqual([["new_issue", "webhook"], ["new_push", "webhook"]]);
    expect(github.reactions.map((reaction) => reaction.type)).toEqual(["create_issue"]);
  });
});
