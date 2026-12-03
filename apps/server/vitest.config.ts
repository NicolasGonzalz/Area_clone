import { defineConfig } from "vitest/config";

// Les tests utilisent les mêmes variables qu'en dev. En CI, .env est créé à partir de .env.example.
process.loadEnvFile(".env");

// Les tests tournent sur une base à part (`<base de dev>_test`, ou TEST_DATABASE_URL) : la file de jobs
// prend, termine et purge les lignes de toute la base. Sur la base de dev, les tests modifieraient les
// données des développeurs, et le worker lancé par docker compose leur volerait leurs jobs.
const testUrl = new URL(process.env.TEST_DATABASE_URL ?? requireDatabaseUrl());
if (!process.env.TEST_DATABASE_URL) testUrl.pathname = `${testUrl.pathname}_test`;
process.env.DATABASE_URL = testUrl.toString(); // lu par global-setup et hérité par les processus de test

function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Variable d'environnement manquante : DATABASE_URL");
  return url;
}

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    env: { DATABASE_URL: testUrl.toString() },
    // Tous les fichiers partagent la base de test : en parallèle, le worker d'un test prendrait les jobs d'un autre.
    fileParallelism: false,
  },
});
