// Point d'entrée du processus api.
import { requireIntEnv } from "../shared/env.js";
import { buildApp } from "./app.js";

const port = requireIntEnv("API_PORT");
const app = await buildApp();

// Arrêt propre
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => void app.close());
}

await app.listen({ host: "0.0.0.0", port });