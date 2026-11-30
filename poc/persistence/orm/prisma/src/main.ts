import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";
import { requireEnv, runScenario, type Orm } from "../../scenario.mjs";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: requireEnv("DATABASE_URL"), max: 8 }),
});

const orm: Orm = {
  name: "Prisma",

  // L'API Prisma n'exprime pas FOR UPDATE SKIP LOCKED : SQL brut obligatoire.
  claimJob: () =>
    prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: number }[]>`
        SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (rows.length === 0) return false;
      await tx.jobs.update({ where: { id: rows[0].id }, data: { status: "done", processed_count: { increment: 1 } } });
      return true;
    }),

  recordOccurrence: (workflowId, externalId) =>
    prisma.$transaction(async (tx) => {
      const inserted = await tx.trigger_events.createManyAndReturn({
        data: [{ workflow_id: workflowId, external_id: externalId }],
        skipDuplicates: true,
      });
      if (inserted.length === 0) return;
      await tx.runs.create({ data: { workflow_id: workflowId, external_id: externalId } });
    }),

  sql: <T>(query: string) => prisma.$queryRawUnsafe<T[]>(query),
  close: () => prisma.$disconnect(),
};

await runScenario(orm);
