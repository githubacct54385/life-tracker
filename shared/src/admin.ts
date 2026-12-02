import { z } from "zod";

// The Admin page (SET-08, ADR-0026): who uses the app, invitations, and removing or restoring access. The same shapes are used by the
// browser and the API. Only admins can reach any of this. Emails are shown only to an admin, and never in a log or an audit record.

export const personRoleSchema = z.enum(["admin", "user"]);
export type PersonRole = z.infer<typeof personRoleSchema>;

/** Who the signed-in person is, as far as the screens need: whether to show the Admin entry. The server decides every real permission itself. */
/** Who the signed-in person is: their role, and their own address so they can see which account they are in (SET-11). Only ever their own. */
export const meResponseSchema = z.object({ role: personRoleSchema, email: z.string().min(1).max(320) });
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
export const adminRefusalSchema = z.object({ error: z.enum(["not_found", "invalid_request", "cannot_remove_admin", "already_a_person", "cannot_delete_admin", "confirmation_mismatch"]) });

/** What the browser gets back from the Admin actions. A refusal is an answer, not a failure, so the page can say it in plain words. */
export type InvitePersonResult = { status: "invited"; invite: AdminInvite } | { status: "already_a_person" } | { status: "invalid" };
/** What the browser gets back from cancelling an invitation. "not_found": it was already used, already cancelled, or never existed. */
export type CancelInviteResult = { status: "cancelled" } | { status: "not_found" };
export type AccessChangeResult = { status: "changed"; person: AdminPerson } | { status: "cannot_remove_admin" } | { status: "not_found" };

/** What an admin sends to delete a person's data: the person's email, typed again, so a wrong click cannot delete anyone (AC-SET-08.5). */
export const deleteDataRequestSchema = z.object({ email: z.string().trim().toLowerCase().min(1).max(254) });
export type DeleteDataRequest = z.infer<typeof deleteDataRequestSchema>;

export type DeleteDataResult = { status: "deleted" } | { status: "cannot_delete_admin" } | { status: "confirmation_mismatch" } | { status: "not_found" };

/** The message the admin copies to tell the person that their data is gone (the app sends them nothing). `date` is already written out, for example "Dec 2, 2026". */
export function deletionMessage(date: string): string {
  return `Your Life Tracker account and all the data in it were deleted on ${date}. Deleted data cannot be brought back. If you want to use Life Tracker again, ask for a new invite.`;
}

/** "Delete my data" (SET-09): the person types the Google email they sign in with. The server compares it with their own row. */
export const deleteMyDataRequestSchema = z.object({ email: z.string().trim().toLowerCase().min(1).max(254) });
export type DeleteMyDataRequest = z.infer<typeof deleteMyDataRequestSchema>;

/** The answer to a deletion: the day it was done (a date only, "2026-12-02", in UTC), which the "Data deleted" page repeats. */
export const deleteMyDataResponseSchema = z.object({ deleted: z.literal(true), on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
export type DeleteMyDataResponse = z.infer<typeof deleteMyDataResponseSchema>;

export type DeleteMyDataResult = { status: "deleted"; on: string } | { status: "cannot_delete_admin" } | { status: "confirmation_mismatch" };

/** Where the person lands once their data is gone. It shows no data, only the date it was done. */
export const DATA_DELETED_PATH = "/data-deleted";
