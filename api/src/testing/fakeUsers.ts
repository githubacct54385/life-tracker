// Test support only: people and invitations in memory, with the same rules as the SQL (an invite is used once and expires, the email is
// the key). For tests that need no real database. Tests against a real database use the real repositories instead.
import type { InviteRepository } from "../repositories/inviteRepository.js";
import type { Person, PersonRole, PersonStatus, UserRepository } from "../repositories/userRepository.js";

export interface FakeUsers extends UserRepository, InviteRepository {
  rows: { id: number; email: string; role: PersonRole; status: PersonStatus; lastLoginAt: Date | undefined }[];
  invites: { email: string; expiresAt: Date; usedAt: Date | undefined }[];
}

export function fakeUsers(now: () => Date = () => new Date()): FakeUsers {
  const rows: FakeUsers["rows"] = [];
  const invites: FakeUsers["invites"] = [];
  const toPerson = (row: FakeUsers["rows"][number]): Person => ({ id: row.id, role: row.role, status: row.status });
  const add = (email: string, role: PersonRole) => {
    const row = { id: rows.length + 1, email, role, status: "active" as PersonStatus, lastLoginAt: undefined };
    rows.push(row);
    return row;
  };
  return {
    rows,
    invites,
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
    async touchLogin(id) {
      const row = rows.find((r) => r.id === id);
      if (row) row.lastLoginAt = now();
    },
    async create(email, expiresAt) {
      const open = invites.find((i) => i.email === email && !i.usedAt);
      if (open) open.expiresAt = expiresAt;
      else invites.push({ email, expiresAt, usedAt: undefined });
    },
    async redeem(email) {
      const invite = invites.find((i) => i.email === email && !i.usedAt && i.expiresAt.getTime() > now().getTime());
      if (!invite) return undefined;
      const row = rows.find((r) => r.email === email) ?? add(email, "user");
      invite.usedAt = now();
      return toPerson(row);
    },
  };
}
