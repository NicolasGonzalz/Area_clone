// Lecture du contrat openapi.yaml : c'est lui, et lui seul, qui définit ce que l'API accepte.
import { readFileSync } from "node:fs";
import { parse } from "yaml";

type JsonSchema = Record<string, unknown>;
type Parameter = { name: string; in: "path" | "query" | "header"; required?: boolean; schema: JsonSchema };
type Operation = {
  operationId: string;
  parameters?: (Parameter | { $ref: string })[];
  requestBody?: { content: { "application/json": { schema: JsonSchema } } };
};

// Même chemin depuis src/api/ (tsx) et depuis dist/api/ (build) : apps/server/openapi.yaml.
const spec = parse(readFileSync(new URL("../../openapi.yaml", import.meta.url), "utf8"));
export const openapiDocument: Record<string, unknown> = spec;

/** Version du contrat (info.version), renvoyée par /health. */
export const contractVersion: string = spec.info.version;
if (typeof contractVersion !== "string") throw new Error("info.version absent du contrat");

// "#/components/schemas/User" (syntaxe OpenAPI) devient "User#" (référence à un schéma enregistré dans Ajv).
function toAjvRefs(schema: unknown): JsonSchema {
  return JSON.parse(JSON.stringify(schema).replace(/"#\/components\/schemas\/(\w+)"/g, '"$1#"'));
}

/** Les schémas de components/schemas, prêts à être enregistrés dans Ajv sous leur nom. */
export const contractSchemas: JsonSchema[] = Object.entries(spec.components.schemas).map(
  ([name, schema]) => ({ $id: name, ...toAjvRefs(schema) }),
);

function findOperation(operationId: string): Operation {
  for (const methods of Object.values(spec.paths) as Record<string, Operation>[]) {
    for (const operation of Object.values(methods)) {
      if (operation.operationId === operationId) return operation;
    }
  }
  throw new Error(`operationId absent du contrat : ${operationId}`);
}

function resolveParameter(parameter: Parameter | { $ref: string }): Parameter {
  if (!("$ref" in parameter)) return parameter;
  const name = parameter.$ref.replace("#/components/parameters/", "");
  const resolved = spec.components.parameters[name];
  if (!resolved) throw new Error(`Paramètre absent du contrat : ${parameter.$ref}`);
  return resolved;
}

function parametersSchema(parameters: Parameter[], location: Parameter["in"]): JsonSchema | undefined {
  const selected = parameters.filter((p) => p.in === location);
  if (selected.length === 0) return undefined;
  // Fastify reçoit les en-têtes en minuscules.
  const name = (p: Parameter) => (location === "header" ? p.name.toLowerCase() : p.name);
  return {
    type: "object",
    required: selected.filter((p) => p.required).map(name),
    properties: Object.fromEntries(selected.map((p) => [name(p), toAjvRefs(p.schema)])),
  };
}

/** Schéma Fastify (body, params, querystring, headers) d'une opération du contrat. */
export function operationSchema(operationId: string): Record<string, JsonSchema> {
  const operation = findOperation(operationId);
  const parameters = (operation.parameters ?? []).map(resolveParameter);
  const body = operation.requestBody?.content["application/json"].schema;
  const parts = {
    body: body && toAjvRefs(body),
    params: parametersSchema(parameters, "path"),
    querystring: parametersSchema(parameters, "query"),
    headers: parametersSchema(parameters, "header"),
  };
  // Fastify avertit quand une partie est présente mais vide : on ne garde que celles que le contrat définit.
  return Object.fromEntries(
    Object.entries(parts).filter((entry): entry is [string, JsonSchema] => entry[1] !== undefined),
  );
}