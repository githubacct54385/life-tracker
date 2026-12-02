import { getPool } from "../db/connection.js";

export type AuditAction = "invite" | "remove_access" | "restore_access" | "delete_data" | "decline_request" | "cancel_invite";

export interface AuditRow {
  id: number;
  adminId: number;
  action: AuditAction;
  targetId: number | null;
  createdAt: Date;
}

/** SQL for the admin audit log (SET-08, AC-SET-08.6): who did what and when, by user id. No email, no note, no person's data. */
export interface AuditRepository {
  record(adminId: number, action: AuditAction, targetId: number | null): Promise<void>;
  /** The most recent records first. */
  recent(limit: number): Promise<AuditRow[]>;
}

export const auditRepository: AuditRepository = {
  async record(adminId, action, targetId) {
    await getPool().query("INSERT INTO admin_audit (admin_id, action, target_id) VALUES ($1, $2, $3)", [adminId, action, targetId]);
  },

  async recent(limit) {
    const result = await getPool().query<{ id: string; admin_id: string; action: AuditAction; target_id: string | null; created_at: Date }>(
      "SELECT id, admin_id, action, target_id, created_at FROM admin_audit ORDER BY created_at DESC, id DESC LIMIT $1",
      [limit],
    );
    return result.rows.map((r) => ({ id: Number(r.id), adminId: Number(r.admin_id), action: r.action, targetId: r.target_id === null ? null : Number(r.target_id), createdAt: r.created_at }));
  },
};
