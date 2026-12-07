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
  INSERT INTO users (id, email, password_hash, terms_accepted_at, terms_version)
    VALUES ('00000000-0000-0000-0000-000000000001', 'test@area.fr', 'x', now(), 'test');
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

describe("schéma de l'authentification", () => {
  const user = `INSERT INTO users (id, email, password_hash, terms_accepted_at, terms_version)
    VALUES ('00000000-0000-0000-0000-000000000002', 'auth@area.fr', 'x', now(), 'test');`;

  it("refuse un compte sans acceptation des conditions", async () => {
    await inRolledBackTransaction(async (query) => {
      await expect(query(`INSERT INTO users (email, password_hash) VALUES ('sans-cgu@area.fr', 'x')`)).rejects.toThrow();
    });
  });

  it("accepte un login web lié au navigateur, refuse un login web sans cette liaison", async () => {
    await inRolledBackTransaction(async (query) => {
      const login = (binding: string) => `INSERT INTO oauth_states
        (state_hash, purpose, provider, client, code_verifier, nonce, browser_binding_hash, expires_at)
        VALUES ('${binding}-state', 'login', 'google', 'web', 'v', 'n', ${binding === "sans" ? "NULL" : "'b'"}, now() + interval '10 minutes')`;
      expect((await query(login("avec"))).rowCount).toBe(1);
      await expect(query(login("sans"))).rejects.toThrow();
    });
  });

  it("refuse un login mobile sans code_challenge, et une connexion de service sans utilisateur", async () => {
    await inRolledBackTransaction(async (query) => {
      await query(user);
      await expect(query(`INSERT INTO oauth_states (state_hash, purpose, provider, client, code_verifier, nonce, expires_at)
        VALUES ('m', 'login', 'google', 'mobile', 'v', 'n', now())`)).rejects.toThrow();
    });
    await inRolledBackTransaction(async (query) => {
      await expect(query(`INSERT INTO oauth_states (state_hash, purpose, provider, client, code_verifier, browser_binding_hash, expires_at)
        VALUES ('c', 'connection', 'github', 'web', 'v', 'b', now())`)).rejects.toThrow();
    });
  });

  it("un code d'échange mobile ne sert qu'une fois (supprimé à l'usage)", async () => {
    await inRolledBackTransaction(async (query) => {
      await query(user);
      await query(`INSERT INTO oidc_exchange_codes (code_hash, user_id, code_challenge, expires_at)
        VALUES ('h', '00000000-0000-0000-0000-000000000002', 'c', now() + interval '1 minute')`);
      const use = `DELETE FROM oidc_exchange_codes WHERE code_hash = 'h' AND expires_at > now() RETURNING user_id`;
      expect((await query(use)).rowCount).toBe(1);
      expect((await query(use)).rowCount).toBe(0);
    });
  });
});
