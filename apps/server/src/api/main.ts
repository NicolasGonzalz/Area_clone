// Point d'entrée du processus api.
import { requireEnv, requireIntEnv } from "../shared/env.js";
import { createSmtpMailer } from "../mail/mailer.js";
import { services } from "../services/registry.js";
import { buildApp } from "./app.js";

const port = requireIntEnv("API_PORT");
const app = await buildApp({
  mailer: createSmtpMailer(requireEnv("SMTP_URL"), requireEnv("MAIL_FROM")),
  webUrl: requireEnv("WEB_URL"),
  services,
});

// Arrêt propre
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => void app.close());
}

await app.listen({ host: "0.0.0.0", port });