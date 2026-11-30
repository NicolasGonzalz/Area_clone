import mysql from "mysql2/promise";
import { requireEnv, TEST_USER, type Mode, type Store } from "../store.ts";

type Row = mysql.RowDataPacket;

export type Isolation = "REPEATABLE READ" | "READ COMMITTED";

export function mysqlStore(workers: number, isolation: Isolation): Store {
  const pool = mysql.createPool({ uri: requireEnv("MYSQL_URL"), connectionLimit: workers });

  async function inTransaction<T>(work: (connection: mysql.PoolConnection) => Promise<T>): Promise<T> {
    const connection = await pool.getConnection();
    try {
      await connection.query(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function processSafe(): Promise<boolean> {
    return inTransaction(async (connection) => {
      const [rows] = await connection.query<Row[]>(
        "SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED",
      );
      if (rows.length === 0) return false;
      await connection.query("UPDATE jobs SET status = 'done', processed_count = processed_count + 1 WHERE id = ?", [rows[0].id]);
      return true;
    });
  }

  async function processNaive(): Promise<boolean> {
    const [rows] = await pool.query<Row[]>("SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1");
    if (rows.length === 0) return false;
    await pool.query("UPDATE jobs SET status = 'done', processed_count = processed_count + 1 WHERE id = ?", [rows[0].id]);
    return true;
  }

  // Pas de RETURNING en MySQL : INSERT IGNORE puis affectedRows (1 = nouvelle occurrence).
  async function recordSafe(workflowId: number, externalId: string): Promise<void> {
    await inTransaction(async (connection) => {
      const [result] = await connection.query<mysql.ResultSetHeader>(
        "INSERT IGNORE INTO trigger_events (workflow_id, external_id) VALUES (?, ?)",
        [workflowId, externalId],
      );
      if (result.affectedRows === 0) return;
      await connection.query("INSERT INTO runs (workflow_id, external_id) VALUES (?, ?)", [workflowId, externalId]);
    });
  }

  async function recordNaive(workflowId: number, externalId: string): Promise<void> {
    const [rows] = await pool.query<Row[]>(
      "SELECT 1 FROM trigger_events_naive WHERE workflow_id = ? AND external_id = ?",
      [workflowId, externalId],
    );
    if (rows.length > 0) return;
    await pool.query("INSERT INTO trigger_events_naive (workflow_id, external_id) VALUES (?, ?)", [workflowId, externalId]);
    await pool.query("INSERT INTO runs_naive (workflow_id, external_id) VALUES (?, ?)", [workflowId, externalId]);
  }

  return {
    name: `MySQL 8.4 (${isolation})`,
    isConflict: (error) => (error as { code?: string }).code === "ER_LOCK_DEADLOCK",

    async resetJobs(count) {
      await pool.query("TRUNCATE jobs");
      const values = Array.from({ length: count }, () => ["queued"]);
      await pool.query("INSERT INTO jobs (status) VALUES ?", [values]);
    },
    processNextJob: (mode: Mode) => (mode === "safe" ? processSafe() : processNaive()),
    async jobCounts() {
      const [rows] = await pool.query<Row[]>(
        `SELECT CAST(SUM(processed_count = 1) AS SIGNED) AS once,
                CAST(SUM(processed_count > 1) AS SIGNED) AS several,
                CAST(SUM(processed_count = 0) AS SIGNED) AS never FROM jobs`,
      );
      return { once: Number(rows[0].once), several: Number(rows[0].several), never: Number(rows[0].never) };
    },

    async resetOccurrences() {
      for (const table of ["trigger_events", "runs", "trigger_events_naive", "runs_naive"]) {
        await pool.query(`TRUNCATE ${table}`);
      }
    },
    recordOccurrence: (mode, workflowId, externalId) =>
      mode === "safe" ? recordSafe(workflowId, externalId) : recordNaive(workflowId, externalId),
    async runCounts(mode) {
      const table = mode === "safe" ? "runs" : "runs_naive";
      const [rows] = await pool.query<Row[]>(
        `SELECT COUNT(DISTINCT workflow_id, external_id) AS occurrences, COUNT(*) AS runs FROM ${table}`,
      );
      return { occurrences: Number(rows[0].occurrences), runs: Number(rows[0].runs) };
    },

    async transactionError() {
      await inTransaction(async (connection) => {
        await connection.query("SELECT COUNT(*) FROM jobs");
        await connection.query("SELECT COUNT(*) FROM runs");
      });
      return null;
    },

    async resetUsers() {
      await pool.query("TRUNCATE users");
      await pool.query("INSERT INTO users (username, password) VALUES (?, ?)", [TEST_USER.username, TEST_USER.password]);
    },
    async loginConcatenated(username, password) {
      const [rows] = await pool.query<Row[]>(
        `SELECT username FROM users WHERE username = '${username}' AND password = '${password}'`,
      );
      return rows[0]?.username ?? null;
    },
    async loginParameterized(username, password) {
      const [rows] = await pool.query<Row[]>("SELECT username FROM users WHERE username = ? AND password = ?", [username, password]);
      return rows[0]?.username ?? null;
    },

    close: () => pool.end(),
  };
}
