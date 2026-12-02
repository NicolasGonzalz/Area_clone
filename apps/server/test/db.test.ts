// Tests sur le vrai Postgres : chaque test tourne dans une transaction annulée à la fin (la base reste propre).
import { afterAll, describe, expect, it } from "vitest";
import { pool } from "../src/db/client.js";

afterAll(() => pool.end());

async function inRolledBackTransaction(work: (query: (sql: string) => Promise<{ rowCount: number | null }>) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await work((sql) => client.query(sql));
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

const seedWorkflow = `
  INSERT INTO users (id, email, password_hash) VALUES ('00000000-0000-0000-0000-000000000001', 'test@area.fr', 'x');
  INSERT INTO workflows (id, user_id, name) VALUES ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'w');
  INSERT INTO workflow_nodes (id, workflow_id, key, position, kind, service, type, config)
    VALUES ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'trigger', 1, 'trigger', 'github', 'new_issue', '{}');
`;

describe("schéma", () => {
  it("une même occurrence n'est enregistrée qu'une fois (dédup par la base)", async () => {
    await inRolledBackTransaction(async (query) => {
      await query(seedWorkflow);
      const insert = `INSERT INTO trigger_events (node_id, external_id)
        VALUES ('00000000-0000-0000-0000-0000000000b1', 'issue-7') ON CONFLICT DO NOTHING RETURNING id`;
      expect((await query(insert)).rowCount).toBe(1);
      expect((await query(insert)).rowCount).toBe(0);
    });
  });

  it("refuse un second déclencheur dans un workflow", async () => {
    await inRolledBackTransaction(async (query) => {
      await query(seedWorkflow);
      await expect(query(`INSERT INTO workflow_nodes (workflow_id, key, position, kind, service, type, config)
        VALUES ('00000000-0000-0000-0000-0000000000a1', 'trigger', 2, 'trigger', 'gmail', 'new_mail', '{}')`))
        .rejects.toThrow();
    });
  });
});
