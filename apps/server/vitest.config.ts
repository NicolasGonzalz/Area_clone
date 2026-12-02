import { defineConfig } from "vitest/config";

// Les tests utilisent les mêmes variables qu'en dev. En CI, .env est créé à partir de .env.example.
process.loadEnvFile(".env");

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    // Tous les fichiers partagent la même base : en parallèle, le worker d'un test prendrait les jobs d'un autre.
    fileParallelism: false,
  },
});
