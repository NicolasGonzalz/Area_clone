import pg from "pg";
import { requireEnv, TEST_USER, type Mode, type Store } from "../store.ts";

export function postgresStore(workers: number): Store {
  const pool = new pg.Pool({ connectionString: requireEnv("POSTGRES_URL"), max: workers });

  async function inTransaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function processSafe(): Promise<boolean> {
    return inTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED",
      );
      if (rows.length === 0) return false;
      await client.query("UPDATE jobs SET status = 'done', processed_count = processed_count + 1 WHERE id = $1", [rows[0].id]);
      return true;
    });
  }

  async function processNaive(): Promise<boolean> {
    const { rows } = await pool.query("SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1");
    if (rows.length === 0) return false;
    await pool.query("UPDATE jobs SET status = 'done', processed_count = processed_count + 1 WHERE id = $1", [rows[0].id]);
    return true;
  }

  async function recordSafe(workflowId: number, externalId: string): Promise<void> {
    await inTransaction(async (client) => {
      const { rows } = await client.query(
        "INSERT INTO trigger_events (workflow_id, external_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id",
        [workflowId, externalId],
      );
      if (rows.length === 0) return;
      await client.query("INSERT INTO runs (workflow_id, external_id) VALUES ($1, $2)", [workflowId, externalId]);
    });
  }

  async function recordNaive(workflowId: number, externalId: string): Promise<void> {
    const { rows } = await pool.query(
      "SELECT 1 FROM trigger_events_naive WHERE workflow_id = $1 AND external_id = $2",
      [workflowId, externalId],
    );
    if (rows.length > 0) return;
    await pool.query("INSERT INTO trigger_events_naive (workflow_id, external_id) VALUES ($1, $2)", [workflowId, externalId]);
    await pool.query("INSERT INTO runs_naive (workflow_id, external_id) VALUES ($1, $2)", [workflowId, externalId]);
  }

  return {
    name: "PostgreSQL 17",
    // 40P01 = deadlock, 40001 = échec de sérialisation.
    isConflict: (error) => ["40P01", "40001"].includes((error as { code?: string }).code ?? ""),

    async resetJobs(count) {
      await pool.query("TRUNCATE jobs RESTART IDENTITY");
      await pool.query("INSERT INTO jobs (status) SELECT 'queued' FROM generate_series(1, $1)", [count]);
    },
    processNextJob: (mode: Mode) => (mode === "safe" ? processSafe() : processNaive()),
    async jobCounts() {
      const { rows } = await pool.query(
        `SELECT count(*) FILTER (WHERE processed_count = 1)::int AS once,
                count(*) FILTER (WHERE processed_count > 1)::int AS several,
                count(*) FILTER (WHERE processed_count = 0)::int AS never FROM jobs`,
      );
      return rows[0];
    },

    async resetOccurrences() {
      await pool.query("TRUNCATE trigger_events, runs, trigger_events_naive, runs_naive RESTART IDENTITY");
    },
    recordOccurrence: (mode, workflowId, externalId) =>
      mode === "safe" ? recordSafe(workflowId, externalId) : recordNaive(workflowId, externalId),
    async runCounts(mode) {
      const table = mode === "safe" ? "runs" : "runs_naive";
      const { rows } = await pool.query(
        `SELECT count(DISTINCT (workflow_id, external_id))::int AS occurrences, count(*)::int AS runs FROM ${table}`,
      );
      return rows[0];
    },

    async transactionError() {
      await inTransaction(async (client) => {
        await client.query("SELECT count(*) FROM jobs");
        await client.query("SELECT count(*) FROM runs");
      });
      return null;
    },

    async resetUsers() {
      await pool.query("TRUNCATE users");
      await pool.query("INSERT INTO users (username, password) VALUES ($1, $2)", [TEST_USER.username, TEST_USER.password]);
    },
    async loginConcatenated(username, password) {
      const { rows } = await pool.query(
        `SELECT username FROM users WHERE username = '${username}' AND password = '${password}'`,
      );
      return rows[0]?.username ?? null;
    },
    async loginParameterized(username, password) {
      const { rows } = await pool.query("SELECT username FROM users WHERE username = $1 AND password = $2", [username, password]);
      return rows[0]?.username ?? null;
    },

    close: () => pool.end(),
  };
}
