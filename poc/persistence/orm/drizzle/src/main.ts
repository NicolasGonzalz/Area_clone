import { drizzle } from "drizzle-orm/node-postgres";
import { eq, sql } from "drizzle-orm";
import { bigserial, index, integer, pgTable, serial, text, unique } from "drizzle-orm/pg-core";
import pg from "pg";
import { requireEnv, runScenario, type Orm } from "../../scenario.mjs";

const jobs = pgTable("jobs", {
  id: serial("id").primaryKey(),
  status: text("status").notNull(),
  processedCount: integer("processed_count").notNull().default(0),
}, (t) => [index("jobs_status_id").on(t.status, t.id)]);

const triggerEvents = pgTable("trigger_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workflowId: integer("workflow_id").notNull(),
  externalId: text("external_id").notNull(),
}, (t) => [unique().on(t.workflowId, t.externalId)]);

const runs = pgTable("runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workflowId: integer("workflow_id").notNull(),
  externalId: text("external_id").notNull(),
});

const pool = new pg.Pool({ connectionString: requireEnv("DATABASE_URL"), max: 8 });
const db = drizzle(pool);

const orm: Orm = {
  name: "Drizzle",

  claimJob: () =>
    db.transaction(async (tx) => {
      const [job] = await tx.select({ id: jobs.id }).from(jobs)
        .where(eq(jobs.status, "queued")).orderBy(jobs.id).limit(1)
        .for("update", { skipLocked: true });
      if (!job) return false;
      await tx.update(jobs)
        .set({ status: "done", processedCount: sql`${jobs.processedCount} + 1` })
        .where(eq(jobs.id, job.id));
      return true;
    }),

  recordOccurrence: (workflowId, externalId) =>
    db.transaction(async (tx) => {
      const inserted = await tx.insert(triggerEvents).values({ workflowId, externalId })
        .onConflictDoNothing().returning({ id: triggerEvents.id });
      if (inserted.length === 0) return;
      await tx.insert(runs).values({ workflowId, externalId });
    }),

  sql: async <T>(query: string) => (await pool.query(query)).rows as T[],
  close: () => pool.end(),
};

await runScenario(orm);
