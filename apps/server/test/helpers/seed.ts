// Données de test réellement validées en base (nécessaire pour tester la concurrence entre connexions).
// Chaque appel crée son propre utilisateur ; `cleanup` le supprime, et la cascade supprime tout le reste.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../src/db/client.js";
import { users, workflowNodes, workflows } from "../../src/db/schema.js";

export type SeededWorkflow = {
  userId: string;
  workflowId: string;
  triggerNodeId: string;
  cleanup: () => Promise<void>;
};

export async function seedWorkflow(): Promise<SeededWorkflow> {
  const [user] = await db.insert(users)
    .values({
      email: `test-${randomUUID()}@area.test`, passwordHash: "x",
      termsAcceptedAt: new Date(), termsVersion: "test",
    })
    .returning({ id: users.id });
  const [workflow] = await db.insert(workflows)
    .values({ userId: user!.id, name: "test" })
    .returning({ id: workflows.id });
  const [trigger] = await db.insert(workflowNodes)
    .values({
      workflowId: workflow!.id, key: "trigger", position: 1, kind: "trigger",
      service: "test", type: "manual", config: {},
    })
    .returning({ id: workflowNodes.id });

  return {
    userId: user!.id,
    workflowId: workflow!.id,
    triggerNodeId: trigger!.id,
    cleanup: async () => {
      await db.delete(users).where(eq(users.id, user!.id));
    },
  };
}
