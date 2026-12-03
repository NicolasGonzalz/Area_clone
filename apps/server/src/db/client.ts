// Connexion à la base, partagée par l'api et le worker.
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { requireEnv } from "../shared/env.js";
import * as schema from "./schema.js";

export const pool = new pg.Pool({ connectionString: requireEnv("DATABASE_URL") });

// Une connexion inactive coupée par Postgres (redémarrage, coupure réseau) émet une erreur sur le pool.
// Sans écouteur, Node arrête tout le processus. Le pool remplace la connexion de lui-même : on journalise.
pool.on("error", (error) => console.error(`base : connexion inactive perdue — ${error.message}`));
export const db = drizzle({ client: pool, schema, casing: "snake_case" });