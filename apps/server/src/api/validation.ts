// Validation durcie, mesurée dans poc/backend : Fastify par défaut convertit les types
import type { FastifySchemaCompiler } from "fastify";
import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { contractSchemas } from "./contract.js";

function buildAjv(coerceTypes: boolean): Ajv {
  const ajv = new Ajv({ coerceTypes, removeAdditional: false, allErrors: true });
  ajvFormats.default(ajv);
  for (const schema of contractSchemas) ajv.addSchema(schema);
  return ajv;
}

const bodyAjv = buildAjv(false);  // corps JSON : les types doivent être exacts
const urlAjv = buildAjv(true);    // paramètres d'URL et en-têtes : toujours du texte, convertis vers le type du contrat

export const validatorCompiler: FastifySchemaCompiler<object> = ({ schema, httpPart }) =>
  (httpPart === "body" ? bodyAjv : urlAjv).compile(schema);