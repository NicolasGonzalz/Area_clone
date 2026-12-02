// Applique les migrations une fois avant tous les tests : les tests de base tournent sur le vrai schéma.
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "../src/db/client.js";

export default async function setup(): Promise<void> {
  await migrate(db, { migrationsFolder: "drizzle" });
  await pool.end();
}
