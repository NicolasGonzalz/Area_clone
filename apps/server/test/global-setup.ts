// Prépare la base de test une fois avant tous les tests : création si besoin, puis migrations.
// Les tests de base tournent donc sur le vrai schéma, sans toucher à la base de dev (voir vitest.config.ts).
import pg from "pg";

export default async function setup(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const name = decodeURIComponent(url.pathname.slice(1));
  // Garde-fou : les tests suppriment des lignes, ils ne doivent jamais viser une autre base.
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`Base de test refusée : « ${name} » (le nom doit finir par _test)`);
  }

  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (rowCount === 0) await admin.query(`CREATE DATABASE "${name}"`); // nom vérifié par la regex ci-dessus
  } finally {
    await admin.end();
  }

  // Import après le choix de la base : le pool lit DATABASE_URL au chargement du module.
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { db, pool } = await import("../src/db/client.js");
  await migrate(db, { migrationsFolder: "drizzle" });
  await pool.end();
}
