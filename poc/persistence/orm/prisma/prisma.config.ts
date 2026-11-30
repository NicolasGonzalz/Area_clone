import { defineConfig } from "prisma/config";

// Pas de datasource.url : ce PoC n'utilise que `prisma generate`, qui n'a pas besoin de la base.
// À l'exécution, l'URL est passée à l'adaptateur pg (voir src/main.ts).
export default defineConfig({
  schema: "prisma/schema.prisma",
});
