// Envoi des mails. Le reste du code dépend du type `Mailer`, pas de nodemailer :
// en prod il envoie par SMTP, dans les tests un faux mailer garde les mails en mémoire.
import nodemailer from "nodemailer";

export type Mail = { to: string; subject: string; text: string };
export type Mailer = (mail: Mail) => Promise<void>;

/** Mailer SMTP, ex. `smtp://mailpit:1025` en dev. Une erreur d'envoi remonte à l'appelant. */
export function createSmtpMailer(smtpUrl: string, from: string): Mailer {
  const transport = nodemailer.createTransport(smtpUrl);
  return async (mail) => {
    await transport.sendMail({ from, ...mail });
  };
}