// Démo de bout en bout avec de vrais services. Le workflow est validé et enregistré par le code de l'api
// (src/workflows : mêmes règles que POST /workflows, avec le vrai catalogue), puis activé comme le fait
// POST /workflows/{id}/enable. Le script évite seulement le passage par le navigateur de la connexion OAuth de
// Discord : il enregistre la connexion lui-même, avec le serveur du salon de test, comme le ferait le retour OAuth.
// Le worker vérifie avant chaque appel que le salon est sur ce serveur (#128).
// Crée (ou recrée) dans la base de dev un workflow activé :
//   Discord new_message dans le salon de test
//   → condition : le message contient « météo »
//   → then : get_weather (Paris) puis send_message « Il fait … °C à Paris … »
// C'est le livrable du MVP (#93) : un déclencheur, une condition et deux réactions.
//
// Usage, depuis apps/server (base de dev migrée ; DISCORD_BOT_TOKEN, DISCORD_TEST_CHANNEL_ID, OPENWEATHER_API_KEY et
// TOKEN_ENCRYPTION_KEY dans .env) :
//   npx tsx --env-file=.env test/manual/demo-workflow.ts           crée le workflow
//   npx tsx --env-file=.env test/manual/demo-workflow.ts --status  affiche les derniers runs
//   npx tsx --env-file=.env test/manual/demo-workflow.ts --remove  supprime l'utilisateur de démo et son workflow
// Puis lancer le worker (npm run dev:worker) et écrire « météo ? » dans le salon.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, pool } from "../../src/db/client.js";
import { z } from "zod";
import { runs, runSteps, serviceConnections, triggerStates, users, workflowNodes, workflows } from "../../src/db/schema.js";
import { createDiscordClient } from "../../src/services/discord.js";
import { services } from "../../src/services/registry.js";
import { tokenCipherFromEnv } from "../../src/shared/token-cipher.js";
import { createWorkflow } from "../../src/workflows/store.js";
import type { WorkflowInput } from "../../src/workflows/types.js";
import { validateWorkflow } from "../../src/workflows/validate.js";

const DEMO_EMAIL = "demo@area.local";
const WORKFLOW_NAME = "Démo : météo sur Discord";
const channelId = process.env.DISCORD_TEST_CHANNEL_ID ?? "";
const mode = process.argv[2];

if (process.env.DATABASE_URL?.endsWith("_test")) {
  throw new Error("La démo tourne sur la base de dev, pas sur la base de test.");
}

async function demoUser(): Promise<string | undefined> {
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, DEMO_EMAIL));
  return user?.id;
}

if (mode === "--remove") {
  await db.delete(users).where(eq(users.email, DEMO_EMAIL)); // la cascade supprime workflow, nœuds, jobs et runs
  console.log("Utilisateur de démo et workflow supprimés.");
} else if (mode === "--status") {
  const userId = await demoUser();
  const flows = userId ? await db.select({ id: workflows.id }).from(workflows).where(eq(workflows.userId, userId)) : [];
  const lastRuns = flows.length === 0 ? [] : await db.select().from(runs)
    .where(inArray(runs.workflowId, flows.map((f) => f.id)))
    .orderBy(desc(runs.startedAt)).limit(5);
  if (lastRuns.length === 0) console.log("Aucun run pour l'instant.");
  for (const run of lastRuns) {
    console.log(`\nrun ${run.startedAt.toISOString()} : ${run.status}`);
    const steps = await db.select().from(runSteps).where(eq(runSteps.runId, run.id)).orderBy(runSteps.position);
    for (const step of steps) {
      console.log(`  ${step.position}. ${step.nodeKey} (${step.service ?? "condition"}/${step.type ?? ""}) ${step.status}`,
        step.status === "failed" ? step.error : JSON.stringify(step.output));
    }
  }
} else {
  if (!/^\d{17,20}$/.test(channelId)) throw new Error("DISCORD_TEST_CHANNEL_ID manquant ou invalide dans .env");

  let userId = await demoUser();
  if (!userId) {
    // Compte technique sans mot de passe utilisable : la valeur n'est pas un hash argon2, tout login échoue.
    const [user] = await db.insert(users).values({
      email: DEMO_EMAIL, passwordHash: "demo-sans-connexion", emailVerifiedAt: new Date(), termsAcceptedAt: new Date(), termsVersion: "demo",
    }).returning({ id: users.id });
    userId = user!.id;
  }
  // Confirmé, même s'il a été créé par une ancienne version du script : la purge du worker supprime les comptes
  // jamais confirmés au bout de 24 h, et ce compte ne reçoit jamais de mail.
  await db.update(users).set({ emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())` }).where(eq(users.id, userId));
  await db.delete(workflows).where(eq(workflows.userId, userId)); // recrée proprement à chaque lancement

  // Connexion Discord, comme au retour OAuth : le serveur (guild) est lu chez Discord, ici celui du salon de test.
  // Le jeton de l'utilisateur ne sert pas aux appels (c'est le bot qui agit) : une valeur factice, chiffrée.
  const channel = await createDiscordClient()(`/channels/${channelId}`, z.looseObject({ guild_id: z.string() }),
    AbortSignal.timeout(10_000));
  const connection = {
    status: "active" as const, accessToken: tokenCipherFromEnv().encrypt("demo-sans-jeton"), refreshToken: null,
    expiresAt: null, scopes: ["identify", "bot"], extra: { guild_id: channel.guild_id },
  };
  await db.insert(serviceConnections).values({ userId, service: "discord", ...connection })
    .onConflictDoUpdate({ target: [serviceConnections.userId, serviceConnections.service], set: connection });

  const input: WorkflowInput = {
    name: WORKFLOW_NAME,
    trigger: { service: "discord", type: "new_message", config: { channel_id: channelId } },
    steps: [],
    condition: {
      key: "check", ref: "trigger.content", operator: "contains", value: "météo",
      then: [
        { key: "node_1", service: "weather", type: "get_weather", config: { city: "Paris,FR" } },
        {
          key: "node_2", service: "discord", type: "send_message",
          config: {
            channel_id: channelId,
            content: "Il fait {{ node_1.temp }} °C à {{ node_1.city }} ({{ node_1.description }}, humidité {{ node_1.humidity }} %). Demandé par {{ trigger.author }}.",
          },
        },
      ],
      else: [],
    },
  };
  // Les mêmes règles que POST /workflows : si l'api refuserait ce workflow, la démo s'arrête ici.
  const issues = validateWorkflow(input, services);
  if (issues.length > 0) throw new Error(`Workflow refusé par la validation de l'api : ${JSON.stringify(issues)}`);
  const workflow = await createWorkflow(db, userId, input);
  const workflowId = workflow.id;

  // Activation, comme POST /workflows/{id}/enable : état de polling au curseur NULL, puis `enabled`.
  // Le premier poll fixe le point de départ sans rien déclencher.
  const [trigger] = await db.select({ id: workflowNodes.id }).from(workflowNodes)
    .where(and(eq(workflowNodes.workflowId, workflowId), eq(workflowNodes.kind, "trigger")));
  await db.insert(triggerStates).values({ nodeId: trigger!.id });
  await db.update(workflows).set({ enabled: true }).where(eq(workflows.id, workflowId));

  console.log(`Workflow « ${WORKFLOW_NAME} » créé et activé (${workflowId}).`);
  console.log("Lance le worker, attends ~15 s (premier poll), puis écris « météo ? » dans le salon.");
}

await pool.end();
