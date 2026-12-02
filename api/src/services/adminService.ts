// What an admin can do about people (SET-08, ADR-0026): see who uses the app, invite someone, remove or restore access. Only the
// people and invitation tables are read: nothing here can reach any person's own data (AC-SET-08.7). The caller (the handler) has
// already checked that the request is from an admin; this service records each action in the audit log (AC-SET-08.6), for the person this request is for.
import { INVITE_OPEN_DAYS, type AdminInvite, type AdminPeopleResponse, type AdminPerson } from "@life-tracker/shared";
import { currentUserId } from "../repositories/requestPerson.js";
import { auditRepository, type AuditRepository } from "../repositories/auditRepository.js";
import { inviteRepository, type InviteRepository, type InviteRow } from "../repositories/inviteRepository.js";
import { personDataService, type PersonDataService } from "./personDataService.js";
import { userRepository, type UserRepository } from "../repositories/userRepository.js";

const DAY_MS = 86_400_000;

/** Why an admin action was refused. The handler turns each into a fixed answer. */
export type AdminRefusal = "not_found" | "cannot_remove_admin" | "already_a_person" | "cannot_delete_admin" | "confirmation_mismatch";
export type AdminResult<T> = { ok: true; value: T } | { ok: false; error: AdminRefusal };

export interface AdminService {
  /** Everyone, and the invitations that are waiting or have run out. */
  list(): Promise<AdminPeopleResponse>;
  /** Invites an email (already normalised). Refused for someone who already has a person row, removed or not. Renews an open invite. */
  invite(email: string): Promise<AdminResult<AdminInvite>>;
  /** Cancels an invitation that is still waiting (open or expired). "not_found" when it is already used, already cancelled, or never existed. */
  cancelInvite(inviteId: number): Promise<AdminResult<null>>;
  /** Blocks a person on their next request and keeps their data. Never an admin: an admin cannot lock out an admin, or themselves. */
  removeAccess(targetId: number): Promise<AdminResult<AdminPerson>>;
  /** Lets a removed person back in. */
  restoreAccess(targetId: number): Promise<AdminResult<AdminPerson>>;
  /**
   * Permanently deletes a person's data and the person (AC-SET-08.5). `typedEmail` must be the person's own email. Never an admin: not
   * another admin, and not the admin asking (an admin leaves only by the owner changing the database, ADR-0026). The action is recorded
   * first, so a person whose data is gone still leaves a line (by user id; the line loses its pointer to them when they are deleted).
   */
  deleteData(targetId: number, typedEmail: string): Promise<AdminResult<null>>;
}

export function createAdminService(users: UserRepository, invites: InviteRepository, audit: AuditRepository, personData: PersonDataService, options: { now?: () => Date } = {}): AdminService {
  const now = options.now ?? (() => new Date());
  const toInvite = (row: InviteRow): AdminInvite => ({
    id: row.id,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    state: row.expiresAt.getTime() > now().getTime() ? "open" : "expired",
  });
  const toPerson = (row: Awaited<ReturnType<UserRepository["listForAdmin"]>>[number]): AdminPerson => ({
    id: row.id,
    email: row.email,
    role: row.role,
    status: row.status,
    joinedAt: row.createdAt.toISOString(),
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
  });

  async function personById(id: number): Promise<AdminPerson | undefined> {
    return (await users.listForAdmin()).map(toPerson).find((p) => p.id === id);
  }

  return {
    async list() {
      const [people, unused] = await Promise.all([users.listForAdmin(), invites.listUnused()]);
      return { people: people.map(toPerson), invites: unused.map(toInvite) };
    },

    async invite(email) {
      if (await users.findByEmail(email)) return { ok: false, error: "already_a_person" };
      const invite = await invites.create(email, new Date(now().getTime() + INVITE_OPEN_DAYS * DAY_MS));
      await audit.record(currentUserId(), "invite", null); // no target: the person does not exist yet, and the address is not recorded
      return { ok: true, value: toInvite(invite) };
    },

    async cancelInvite(inviteId) {
      if (!(await invites.cancel(inviteId))) return { ok: false, error: "not_found" };
      await audit.record(currentUserId(), "cancel_invite", null); // no target: the invitation had no person, and the address is not recorded
      return { ok: true, value: null };
    },

    async removeAccess(targetId) {
      const target = await users.findById(targetId);
      if (!target) return { ok: false, error: "not_found" };
      if (target.role === "admin") return { ok: false, error: "cannot_remove_admin" };
      await users.setStatus(targetId, "removed");
      await audit.record(currentUserId(), "remove_access", targetId);
      return { ok: true, value: (await personById(targetId))! };
    },

    async restoreAccess(targetId) {
      const target = await users.findById(targetId);
      if (!target) return { ok: false, error: "not_found" };
      await users.setStatus(targetId, "active");
      await audit.record(currentUserId(), "restore_access", targetId);
      return { ok: true, value: (await personById(targetId))! };
    },

    async deleteData(targetId, typedEmail) {
      const target = (await users.listForAdmin()).find((p) => p.id === targetId);
      if (!target) return { ok: false, error: "not_found" };
      if (target.role === "admin") return { ok: false, error: "cannot_delete_admin" };
      if (typedEmail.trim().toLowerCase() !== target.email) return { ok: false, error: "confirmation_mismatch" };
      await audit.record(currentUserId(), "delete_data", targetId);
      return (await personData.deleteEverything(targetId)) === "deleted" ? { ok: true, value: null } : { ok: false, error: "not_found" };
    },
  };
}

export const adminService = createAdminService(userRepository, inviteRepository, auditRepository, personDataService);
