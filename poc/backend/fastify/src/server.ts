import Fastify from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import pg from "pg";
import { parse } from "yaml";
import { readFileSync } from "node:fs";

type Node = { service: string; action: string };
type WorkflowCreate = { name: string; trigger: Node; steps: Node[] };

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} manquant`);
  return value;
}

const pool = new pg.Pool({ connectionString: requireEnv("DATABASE_URL") });
const mockUrl = requireEnv("MOCK_URL");
const spec = parse(readFileSync(requireEnv("OPENAPI_PATH"), "utf8"));

// Les schémas du contrat (components.schemas), avec les $ref réécrits pour Ajv : une seule source de vérité.
const contractSchemas = Object.entries(spec.components.schemas).map(([name, schema]) => {
  const json = JSON.stringify(schema).replace(/"#\/components\/schemas\/(\w+)"/g, '"$1#"');
  return { $id: name, ...JSON.parse(json) };
});

// "default" = réglages d'usine de Fastify (mesurés dans le benchmark) ;
// "hardened" = vérification de la fiche sécurité, voir hardenedValidator.
const validationMode = requireEnv("VALIDATION_MODE");
if (validationMode !== "default" && validationMode !== "hardened") {
  throw new Error(`VALIDATION_MODE invalide : ${validationMode}`);
}

const app = Fastify();
for (const schema of contractSchemas) app.addSchema(schema);
if (validationMode === "hardened") app.setValidatorCompiler(hardenedValidator());

// Corps JSON : aucune conversion de type, aucun champ supprimé en silence -> rejet.
// Paramètres d'URL (query, path) : toujours du texte, donc conversion vers le type du contrat.
function hardenedValidator() {
  function build(coerceTypes: boolean): Ajv {
    const ajv = new Ajv({ coerceTypes, removeAdditional: false, allErrors: false });
    ajvFormats.default(ajv);
    for (const schema of contractSchemas) ajv.addSchema(schema);
    return ajv;
  }
  const bodyAjv = build(false);
  const urlAjv = build(true);
  return ({ schema, httpPart }: { schema: object; httpPart?: string }) =>
    (httpPart === "body" ? bodyAjv : urlAjv).compile(schema);
}

// Paramètres path/query d'une opération du contrat, sous forme de JSON Schema objet.
function parametersSchema(path: string, location: "path" | "query") {
  const params = spec.paths[path].get.parameters.filter((p: { in: string }) => p.in === location);
  return {
    type: "object",
    required: params.filter((p: { required: boolean }) => p.required).map((p: { name: string }) => p.name),
    properties: Object.fromEntries(params.map((p: { name: string; schema: object }) => [p.name, p.schema])),
  };
}

app.get("/health", async () => ({ status: "ok" }));

app.post("/workflows", { schema: { body: { $ref: "WorkflowCreate#" } } }, async (request, reply) => {
  const body = request.body as WorkflowCreate;
  const { rows } = await pool.query(
    "INSERT INTO workflows (name, definition) VALUES ($1, $2) RETURNING id",
    [body.name, { trigger: body.trigger, steps: body.steps }],
  );
  return reply.code(201).send({ id: rows[0].id, ...body });
});

app.get("/workflows/:id", { schema: { params: parametersSchema("/workflows/{id}", "path") } }, async (request, reply) => {
  const { id } = request.params as { id: string };
  const { rows } = await pool.query("SELECT id, name, definition FROM workflows WHERE id = $1", [id]);
  if (rows.length === 0) return reply.code(404).send({ error: "not_found" });
  return { id: rows[0].id, name: rows[0].name, ...rows[0].definition };
});

app.get("/fanout", { schema: { querystring: parametersSchema("/fanout", "query") } }, async (request) => {
  const { n } = request.query as { n: number };
  const start = performance.now();
  await Promise.all(
    Array.from({ length: n }, async () => {
      const response = await fetch(mockUrl);
      if (!response.ok) throw new Error(`mock a répondu ${response.status}`);
      await response.arrayBuffer();
    }),
  );
  return { n, ms: Math.round(performance.now() - start) };
});

await app.listen({ host: "0.0.0.0", port: 3000 });
