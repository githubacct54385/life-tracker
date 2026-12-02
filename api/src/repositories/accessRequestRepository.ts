import { getPool } from "../db/connection.js";

/** SQL for requests for access (SET-05). One row per email; the email is already lower-case. Nothing here is logged. */
export interface AccessRequestRow {
  id: number;
  email: string;
  message: string;
  createdAt: Date;
}

export interface AccessRequestRepository {
  /** Deletes requests made before `cutoff`. */
  deleteOlderThan(cutoff: Date): Promise<void>;
  count(): Promise<number>;
  findByEmail(email: string): Promise<AccessRequestRow | undefined>;
  findById(id: number): Promise<AccessRequestRow | undefined>;
  /** Stores a new request, or, for an email that already has one, replaces its message unless the new one is empty (the same email is one request). Returns whether it is new. */
  upsert(email: string, message: string): Promise<{ created: boolean }>;
  /** Newest first. */
  list(): Promise<AccessRequestRow[]>;
  remove(id: number): Promise<boolean>;
}

interface Sql {
  id: string;
  email: string;
  message: string;
  created_at: Date;
}
const toRow = (row: Sql): AccessRequestRow => ({ id: Number(row.id), email: row.email, message: row.message, createdAt: row.created_at });

export const accessRequestRepository: AccessRequestRepository = {
  async deleteOlderThan(cutoff) {
    await getPool().query("DELETE FROM access_requests WHERE created_at < $1", [cutoff]);
  },
  async count() {
    const result = await getPool().query<{ n: string }>("SELECT count(*) AS n FROM access_requests");
    return Number(result.rows[0]!.n);
  },
  async findByEmail(email) {
    const result = await getPool().query<Sql>("SELECT id, email, message, created_at FROM access_requests WHERE email = $1", [email]);
    return result.rows[0] ? toRow(result.rows[0]) : undefined;
  },
  async findById(id) {
    const result = await getPool().query<Sql>("SELECT id, email, message, created_at FROM access_requests WHERE id = $1", [id]);
    return result.rows[0] ? toRow(result.rows[0]) : undefined;
  },
  async upsert(email, message) {
    const result = await getPool().query<{ created: boolean }>(
      "INSERT INTO access_requests (email, message) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET message = CASE WHEN EXCLUDED.message = '' THEN access_requests.message ELSE EXCLUDED.message END RETURNING (xmax = 0) AS created",
      [email, message],
    );
    return { created: result.rows[0]!.created };
  },
  async list() {
    const result = await getPool().query<Sql>("SELECT id, email, message, created_at FROM access_requests ORDER BY id DESC");
    return result.rows.map(toRow);
  },
  async remove(id) {
    const result = await getPool().query("DELETE FROM access_requests WHERE id = $1", [id]);
    return (result.rowCount ?? 0) > 0;
  },
};
