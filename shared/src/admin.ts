import { z } from "zod";

// The Admin page (SET-08, ADR-0026): who uses the app, invitations, and removing or restoring access. The same shapes are used by the
// browser and the API. Only admins can reach any of this. Emails are shown only to an admin, and never in a log or an audit record.

export const personRoleSchema = z.enum(["admin", "user"]);
export type PersonRole = z.infer<typeof personRoleSchema>;

/** Who the signed-in person is, as far as the screens need: whether to show the Admin entry. The server decides every real permission itself. */
export const meResponseSchema = z.object({ role: personRoleSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;

const emailSchema = z.string().trim().toLowerCase().min(3).max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "That does not look like an email address.");

export const adminPersonSchema = z.object({
  id: z.number().int().positive(),
  email: z.string(),
  role: personRoleSchema,
  status: z.enum(["active", "removed"]),
  /** When the person was added (an ISO timestamp). */
  joinedAt: z.string(),
  /** When they last signed in, or null if they never have (for example the owner before Google sign-in). */
  lastLoginAt: z.string().nullable(),
});
export type AdminPerson = z.infer<typeof adminPersonSchema>;

/** An invitation that has not been used. `state` is "open" until it runs out, then "expired". A used invite is the person it made. */
export const adminInviteSchema = z.object({
  id: z.number().int().positive(),
  email: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  state: z.enum(["open", "expired"]),
});
export type AdminInvite = z.infer<typeof adminInviteSchema>;

export const adminPeopleResponseSchema = z.object({ people: z.array(adminPersonSchema), invites: z.array(adminInviteSchema) });
export type AdminPeopleResponse = z.infer<typeof adminPeopleResponseSchema>;

export const inviteRequestSchema = z.object({ email: emailSchema });
export type InviteRequest = z.infer<typeof inviteRequestSchema>;

export const inviteResponseSchema = z.object({ invite: adminInviteSchema });
export type InviteResponse = z.infer<typeof inviteResponseSchema>;

/** How long an invite stays open, in days. The page repeats it in the message the admin copies. */
export const INVITE_OPEN_DAYS = 14;

/**
 * The short message the admin copies and sends by hand (the app sends no email to invited people: there is no verified domain yet).
 * Plain and promising nothing about privacy beyond what the app does.
 */
export function inviteMessage(siteAddress: string, email: string, days: number = INVITE_OPEN_DAYS): string {
  return `You're invited to Life Tracker. Open ${siteAddress} and sign in with Google using ${email}. The invite is open for ${days} days.`;
}

/** Why an admin action was refused, as a fixed word, so the page can say it in plain language. */
export const adminRefusalSchema = z.object({ error: z.enum(["not_found", "invalid_request", "cannot_remove_admin", "already_a_person"]) });

/** What the browser gets back from the Admin actions. A refusal is an answer, not a failure, so the page can say it in plain words. */
export type InvitePersonResult = { status: "invited"; invite: AdminInvite } | { status: "already_a_person" } | { status: "invalid" };
export type AccessChangeResult = { status: "changed"; person: AdminPerson } | { status: "cannot_remove_admin" } | { status: "not_found" };
