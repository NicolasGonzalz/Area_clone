import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import formbody from "@fastify/formbody";
import nunjucks from "nunjucks";
import { initialWorkflows, XSS_NAME } from "../../shared/workflows.js";
import { languages } from "../../shared/languages.js";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const locales = { fr: readJson("../../shared/locales/fr.json"), en: readJson("../../shared/locales/en.json") };
const htmxScript = readFileSync(createRequire(import.meta.url).resolve("htmx.org/dist/htmx.min.js"));

// autoescape est activé par défaut : {{ x }} est échappé, le filtre `| safe` est l'échappatoire.
const templates = nunjucks.configure(new URL("templates", import.meta.url).pathname, { autoescape: true });

// Chaque visiteur a sa propre liste, comme pour les candidats où l'état vit dans le navigateur.
const lists = new Map();
const app = Fastify();
await app.register(cookie);
await app.register(formbody);

function workflowsOf(request, reply) {
  let id = request.cookies.visitor;
  if (!lists.has(id)) {
    id = randomUUID();
    lists.set(id, [...initialWorkflows]);
    reply.setCookie("visitor", id, { path: "/", httpOnly: true, sameSite: "lax" });
  }
  return lists.get(id);
}

function context(request, reply) {
  const lang = request.cookies.lang in languages ? request.cookies.lang : "fr";
  return { lang, t: locales[lang], languages, workflows: workflowsOf(request, reply) };
}

function render(reply, template, values) {
  return reply.type("text/html; charset=utf-8").send(templates.render(template, values));
}

app.get("/", (request, reply) => {
  if (request.query.control === "unsafe") return render(reply, "unsafe.html", { xss: XSS_NAME });
  return render(reply, "page.html", context(request, reply));
});

// La langue est gardée dans un cookie, puis la page est rechargée pour que le serveur la rende traduite.
app.post("/lang", (request, reply) => {
  const lang = request.body.lang in languages ? request.body.lang : "fr";
  reply.setCookie("lang", lang, { path: "/", httpOnly: true, sameSite: "lax" });
  return reply.header("HX-Refresh", "true").code(204).send();
});

// Renvoie seulement le formulaire et la liste, que htmx remplace dans la page.
app.post("/workflows", (request, reply) => {
  const name = (request.body.name ?? "").trim();
  const values = context(request, reply);
  if (name) values.workflows.push(name);
  return render(reply, "zone.html", { ...values, error: !name });
});

app.get("/assets/htmx.min.js", (request, reply) => reply.type("text/javascript").send(htmxScript));

await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 5104) });
