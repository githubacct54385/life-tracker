// Test support only: people, invitations and the audit log in memory, with the same rules as the SQL (an invite is used once and expires,
// the email is the key). For tests that need no real database. Tests against a real database use the real repositories instead.
import type { AuditAction, AuditRepository, AuditRow } from "../repositories/auditRepository.js";
import type { InviteRepository, InviteRow } from "../repositories/inviteRepository.js";
import type { AdminPersonRow, Person, PersonRole, PersonStatus, UserRepository } from "../repositories/userRepository.js";

export interface FakeUsers extends UserRepository, InviteRepository, AuditRepository {
  rows: { id: number; email: string; role: PersonRole; status: PersonStatus; lastLoginAt: Date | undefined; createdAt: Date }[];
  invites: { id: number; email: string; createdAt: Date; expiresAt: Date; usedAt: Date | undefined }[];
  audit: AuditRow[];
}

export function fakeUsers(now: () => Date = () => new Date()): FakeUsers {
  const rows: FakeUsers["rows"] = [];
  const invites: FakeUsers["invites"] = [];
  const audit: AuditRow[] = [];
  const toPerson = (row: FakeUsers["rows"][number]): Person => ({ id: row.id, role: row.role, status: row.status });
  const toInvite = (row: FakeUsers["invites"][number]): InviteRow => ({ id: row.id, email: row.email, createdAt: row.createdAt, expiresAt: row.expiresAt });
  const add = (email: string, role: PersonRole) => {
    const row = { id: rows.length + 1, email, role, status: "active" as PersonStatus, lastLoginAt: undefined, createdAt: now() };
    rows.push(row);
    return row;
  };
  return {
    rows,
    invites,
    audit,
    async findByEmail(email) {
      const row = rows.find((r) => r.email === email);
      return row ? toPerson(row) : undefined;
    },
    async createOwner(email) {
      return toPerson(rows.find((r) => r.email === email) ?? add(email, "admin"));
    },
    async findById(id) {
      const row = rows.find((r) => r.id === id);
      return row ? toPerson(row) : undefined;
    },
    async emailOf(id) {
      return rows.find((r) => r.id === id)?.email;
    },
    async touchLogin(id) {
      const row = rows.find((r) => r.id === id);
      if (row) row.lastLoginAt = now();
    },
    async listForAdmin(): Promise<AdminPersonRow[]> {
      return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, status: r.status, createdAt: r.createdAt, lastLoginAt: r.lastLoginAt ?? null }));
    },
    async setStatus(id, status) {
      const row = rows.find((r) => r.id === id);
      if (!row) return undefined;
      row.status = status;
      return toPerson(row);
    },
    async create(email, expiresAt) {
      const open = invites.find((i) => i.email === email && !i.usedAt);
      if (open) {
        open.expiresAt = expiresAt;
        return toInvite(open);
      }
      const row = { id: invites.length + 1, email, createdAt: now(), expiresAt, usedAt: undefined };
      invites.push(row);
      return toInvite(row);
    },
    async cancel(id) {
      const at = invites.findIndex((i) => i.id === id && !i.usedAt);
      if (at < 0) return false;
      invites.splice(at, 1);
      return true;
    },
    async listUnused() {
      return invites.filter((i) => !i.usedAt).map(toInvite).reverse();
    },
    async redeem(email) {
      const invite = invites.find((i) => i.email === email && !i.usedAt && i.expiresAt.getTime() > now().getTime());
      if (!invite) return undefined;
      const row = rows.find((r) => r.email === email) ?? add(email, "user");
      invite.usedAt = now();
      return toPerson(row);
    },
    async record(adminId, action: AuditAction, targetId) {
      audit.push({ id: audit.length + 1, adminId, action, targetId, createdAt: now() });
    },
    async recent(limit) {
      return [...audit].reverse().slice(0, limit);
    },
  };
}
