// Asking for access (SET-05) and the admin's answers. The public side stores a request only after the bot check passes, merges the same
// email into one request, stops at the cap, and answers the same whether or not the email is known (AC-SET-05.3). It stores first and emails
// the owner after, so a failed email never loses a request (AC-SET-05.9). The admin side turns a request into an invitation or deletes it.
import { ACCESS_REQUEST_CAP, ACCESS_REQUEST_DAYS, INVITE_OPEN_DAYS, requestAccessSchema, type AccessRequestDecision, type AdminAccessRequest, type RequestAccessResult } from "@life-tracker/shared";
import { currentUserId } from "../repositories/requestPerson.js";
import { accessRequestRepository, type AccessRequestRepository, type AccessRequestRow } from "../repositories/accessRequestRepository.js";
import { auditRepository, type AuditRepository } from "../repositories/auditRepository.js";
import { inviteRepository, type InviteRepository } from "../repositories/inviteRepository.js";
import { userRepository, type UserRepository } from "../repositories/userRepository.js";
import { notifyOwner, turnstileConfig, verifyTurnstile, type AccessRequestSettings, type FetchLike } from "../http/accessRequestEdges.js";

const DAY_MS = 86_400_000;

export interface AccessRequestService {
  /** Whether the door is open, and the public site key for the bot check. */
  form(settings: AccessRequestSettings): { available: boolean; siteKey: string | null };
  submit(input: unknown, settings: AccessRequestSettings): Promise<RequestAccessResult>;
  /** Admin: waiting requests (those older than 30 days are deleted first). */
  list(): Promise<AdminAccessRequest[]>;
  /** Admin: makes an invitation for the request's email and deletes the request. */
  approve(id: number): Promise<AccessRequestDecision>;
  /** Admin: deletes the request. */
  decline(id: number): Promise<AccessRequestDecision>;
}

export function createAccessRequestService(
  requests: AccessRequestRepository,
  users: UserRepository,
  invites: InviteRepository,
  audit: AuditRepository,
  options: { now?: () => Date; fetch?: FetchLike } = {},
): AccessRequestService {
  const now = options.now ?? (() => new Date());
  const fetchImpl: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const toAdmin = (row: AccessRequestRow): AdminAccessRequest => ({ id: row.id, email: row.email, message: row.message, createdAt: row.createdAt.toISOString() });
  const purge = () => requests.deleteOlderThan(new Date(now().getTime() - ACCESS_REQUEST_DAYS * DAY_MS));

  return {
    form(settings) {
      const config = turnstileConfig(settings);
      return config ? { available: true, siteKey: config.siteKey } : { available: false, siteKey: null };
    },

    async submit(input, settings) {
      const parsed = requestAccessSchema.safeParse(input);
      if (!parsed.success) return { status: "invalid" };
      if (!turnstileConfig(settings)) return { status: "unavailable" };
      if (!(await verifyTurnstile(fetchImpl, settings, parsed.data.token))) return { status: "bot_check_failed" };
      const { email, message } = parsed.data;
      await purge();
      // Someone who already has access (or a waiting invitation) gets the same answer as everyone else, and nothing is stored.
      if (settings.OWNER_EMAIL?.trim().toLowerCase() === email) return { status: "received" }; // the owner always has access, even before their row exists
      if (await users.findByEmail(email)) return { status: "received" };
      if ((await invites.listUnused()).some((invite) => invite.email === email)) return { status: "received" };
      if (!(await requests.findByEmail(email)) && (await requests.count()) >= ACCESS_REQUEST_CAP) return { status: "full" };
      const { created } = await requests.upsert(email, message);
      if (created) await notifyOwner(fetchImpl, settings); // a repeat of the same email does not email the owner again
      return { status: "received" };
    },

    async list() {
      await purge();
      return (await requests.list()).map(toAdmin);
    },

    async approve(id) {
      const request = await requests.findById(id);
      if (!request) return { status: "not_found" };
      if (await users.findByEmail(request.email)) {
        await requests.remove(id); // they already have an account: the request has nothing left to do
        return { status: "already_a_person" };
      }
      await invites.create(request.email, new Date(now().getTime() + INVITE_OPEN_DAYS * DAY_MS));
      await requests.remove(id);
      await audit.record(currentUserId(), "invite", null);
      return { status: "done" };
    },

    async decline(id) {
      if (!(await requests.remove(id))) return { status: "not_found" };
      await audit.record(currentUserId(), "decline_request", null);
      return { status: "done" };
    },
  };
}

export const accessRequestService = createAccessRequestService(accessRequestRepository, userRepository, inviteRepository, auditRepository);
