import { getPool } from "../db/connection.js";
import type { Person, PersonRole, PersonStatus } from "./userRepository.js";

/** SQL for invitations (SET-07, ADR-0026). An invite is for one email (already lower-case), is used once, and expires. */
export interface InviteRow {
  id: number;
  email: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface InviteRepository {
  /** Makes (or renews) the one open invite for this email, valid until `expiresAt`, and returns it. */
  create(email: string, expiresAt: Date): Promise<InviteRow>;
  /** Deletes an invitation that has not been used, open or expired, and says whether there was one. A used invitation is never touched. */
  cancel(id: number): Promise<boolean>;
  /** Invitations that have not been used, newest first, expired ones included (the caller says which are which). */
  listUnused(): Promise<InviteRow[]>;
  /**
   * Uses the open, unexpired invite for this email: the person is created as an ordinary user and the invite is marked used, together,
   * so an invite can be used once even if two sign-ins arrive at the same moment. Undefined when there is no usable invite.
   * If the person already exists (a race), that person is returned unchanged.
   */
  redeem(email: string): Promise<Person | undefined>;
}

interface Row {
  id: string;
  role: PersonRole;
  status: PersonStatus;
}

interface InviteSql {
  id: string;
  email: string;
  created_at: Date;
  expires_at: Date;
}
const toInvite = (row: InviteSql): InviteRow => ({ id: Number(row.id), email: row.email, createdAt: row.created_at, expiresAt: row.expires_at });

export const inviteRepository: InviteRepository = {
  async create(email, expiresAt) {
    const result = await getPool().query<InviteSql>(
      "INSERT INTO invites (email, expires_at) VALUES ($1, $2) ON CONFLICT (email) WHERE used_at IS NULL DO UPDATE SET expires_at = EXCLUDED.expires_at RETURNING id, email, created_at, expires_at",
      [email, expiresAt],
    );
    return toInvite(result.rows[0]!);
  },

  async cancel(id) {
    const result = await getPool().query("DELETE FROM invites WHERE id = $1 AND used_at IS NULL", [id]);
    return (result.rowCount ?? 0) > 0;
  },

  async listUnused() {
    const result = await getPool().query<InviteSql>("SELECT id, email, created_at, expires_at FROM invites WHERE used_at IS NULL ORDER BY id DESC");
    return result.rows.map(toInvite);
  },

  async redeem(email) {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const invite = await client.query<{ id: string }>("SELECT id FROM invites WHERE email = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE", [email]);
      if (!invite.rows[0]) {
        await client.query("ROLLBACK");
        return undefined;
      }
      const inserted = await client.query<Row>("INSERT INTO users (email, role) VALUES ($1, 'user') ON CONFLICT (email) DO NOTHING RETURNING id, role, status", [email]);
      const row = inserted.rows[0] ?? (await client.query<Row>("SELECT id, role, status FROM users WHERE email = $1", [email])).rows[0]!;
      await client.query("UPDATE invites SET used_at = now() WHERE id = $1", [invite.rows[0].id]);
      await client.query("COMMIT");
      return { id: Number(row.id), role: row.role, status: row.status };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  },
};
