import type pg from "pg";
import { getPool } from "../db/connection.js";
import { PERSON_TABLES } from "../db/personTables.js";

/**
 * SQL for erasing one person (SET-08, SET-09, ADR-0026). The only place that deletes a whole person. It takes the person's id as an
 * argument on purpose: who may call it is decided above (the admin service and the self-service route), never here.
 */
export interface PersonDataRepository {
  /** Whether there is such a person. */
  exists(personId: number): Promise<boolean>;
  /** The storage keys of the person's documents. */
  documentKeys(personId: number): Promise<string[]>;
  /**
   * Deletes every row of the person and then the person, all in one step: either everything goes or nothing does. Returns the storage
   * keys of any documents that were added after `documentKeys` was read, so the caller can remove those files too.
   */
  eraseRows(personId: number): Promise<string[]>;
}

export const personDataRepository: PersonDataRepository = {
  async exists(personId) {
    const result = await getPool().query("SELECT 1 FROM users WHERE id = $1", [personId]);
    return (result.rowCount ?? 0) > 0;
  },

  async documentKeys(personId) {
    const result = await getPool().query<{ object_key: string }>("SELECT object_key FROM maintenance_documents WHERE user_id = $1", [personId]);
    return result.rows.map((row) => row.object_key);
  },

  async eraseRows(personId) {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const keys: string[] = [];
      for (const table of PERSON_TABLES) {
        // The table names come from the fixed list in personTables.ts, never from a request.
        const result = await client.query<{ object_key?: string }>(`DELETE FROM ${table} WHERE user_id = $1${table === "maintenance_documents" ? " RETURNING object_key" : ""}`, [personId]);
        if (table === "maintenance_documents") keys.push(...result.rows.map((row) => row.object_key!));
      }
      // An invitation that was used keeps the address it was for. That is part of the person, so it goes too.
      await client.query("DELETE FROM invites WHERE email = (SELECT email FROM users WHERE id = $1)", [personId]);
      await client.query("DELETE FROM access_requests WHERE email = (SELECT email FROM users WHERE id = $1)", [personId]); // a request they once made is part of them too
      await client.query("DELETE FROM users WHERE id = $1", [personId]);
      await client.query("COMMIT");
      return keys;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  },
};

async function rollback(client: pg.PoolClient): Promise<void> {
  try {
    await client.query("ROLLBACK");
  } catch {
    // The connection is gone; the database has already undone the step.
  }
}
