import { describe, expect, it } from "vitest";
import { adminInviteSchema, adminPeopleResponseSchema, adminPersonSchema, adminRefusalSchema, DATA_DELETED_PATH, deleteDataRequestSchema, deleteMyDataRequestSchema, deleteMyDataResponseSchema, deletionMessage, INVITE_OPEN_DAYS, inviteMessage, inviteRequestSchema, inviteResponseSchema, meResponseSchema, personRoleSchema } from "./admin";

const person = { id: 2, email: "a@b.co", role: "user", status: "active", joinedAt: "2026-11-01T00:00:00.000Z", lastLoginAt: null };
const invite = { id: 1, email: "a@b.co", createdAt: "2026-11-01T00:00:00.000Z", expiresAt: "2026-11-15T00:00:00.000Z", state: "open" };

describe("the Admin page shapes (SET-08)", () => {
  it("[AC-SET-08.1] knows two roles, and says only the role to a screen", () => {
    expect(personRoleSchema.options).toEqual(["admin", "user"]);
    expect(meResponseSchema.parse({ role: "admin", email: "a@b.co" })).toEqual({ role: "admin", email: "a@b.co" });
    expect(meResponseSchema.safeParse({ role: "owner", email: "a@b.co" }).success).toBe(false);
    expect(meResponseSchema.safeParse({ role: "admin" }).success).toBe(false);
    expect(meResponseSchema.safeParse({ role: "admin", email: "" }).success).toBe(false);
  });

  it("[AC-SET-08.3] lists people with email, role, status, when they joined and when they last signed in (or never)", () => {
    expect(adminPersonSchema.parse(person)).toEqual(person);
    expect(adminPersonSchema.parse({ ...person, lastLoginAt: "2026-12-01T00:00:00.000Z" }).lastLoginAt).toBe("2026-12-01T00:00:00.000Z");
    expect(adminPersonSchema.safeParse({ ...person, status: "gone" }).success).toBe(false);
    expect(adminPersonSchema.safeParse({ ...person, id: 0 }).success).toBe(false);
    expect(adminPeopleResponseSchema.parse({ people: [person], invites: [invite] })).toEqual({ people: [person], invites: [invite] });
  });

  it("[AC-SET-08.2] normalises an invited email, refuses one that is not an email, and shows an invite as open or expired", () => {
    expect(inviteRequestSchema.parse({ email: "  New.Person@Example.TEST " })).toEqual({ email: "new.person@example.test" });
    for (const bad of [{ email: "x" }, { email: "a@b" }, { email: "a b@c.d" }, {}]) expect(inviteRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(inviteResponseSchema.parse({ invite })).toEqual({ invite });
    expect(adminInviteSchema.parse({ ...invite, state: "expired" }).state).toBe("expired");
    expect(adminInviteSchema.safeParse({ ...invite, state: "used" }).success).toBe(false);
  });

  it("[AC-SET-08.2] writes the message to copy, with the site, the email and the number of days (14 unless told otherwise)", () => {
    expect(INVITE_OPEN_DAYS).toBe(14);
    expect(inviteMessage("https://example.test", "a@b.co")).toBe("You're invited to Life Tracker. Open https://example.test and sign in with Google using a@b.co. The invite is open for 14 days.");
    expect(inviteMessage("https://example.test", "a@b.co", 3)).toContain("open for 3 days");
  });

  it("[AC-SET-08.4][AC-SET-08.5] names each reason an admin action can be refused", () => {
    for (const error of ["not_found", "invalid_request", "cannot_remove_admin", "already_a_person", "cannot_delete_admin", "confirmation_mismatch"]) expect(adminRefusalSchema.safeParse({ error }).success, error).toBe(true);
    expect(adminRefusalSchema.safeParse({ error: "teapot" }).success).toBe(false);
  });

  it("[AC-SET-08.5] takes the typed email to confirm a deletion, tidied, and writes the message to tell the person", () => {
    expect(deleteDataRequestSchema.parse({ email: "  A@B.co " })).toEqual({ email: "a@b.co" });
    expect(deleteDataRequestSchema.safeParse({ email: "" }).success).toBe(false);
    expect(deleteDataRequestSchema.safeParse({ email: "x".repeat(255) }).success).toBe(false);
    expect(deletionMessage("Dec 2, 2026")).toBe("Your Life Tracker account and all the data in it were deleted on Dec 2, 2026. Deleted data cannot be brought back. If you want to use Life Tracker again, ask for a new invite.");
  });
});

describe("deleting my own data (SET-09)", () => {
  it("[AC-SET-09.2] takes the typed email, tidied, and answers with the day it was done", () => {
    expect(deleteMyDataRequestSchema.parse({ email: "  Me@Example.TEST " })).toEqual({ email: "me@example.test" });
    expect(deleteMyDataRequestSchema.safeParse({ email: "" }).success).toBe(false);
    expect(deleteMyDataResponseSchema.parse({ deleted: true, on: "2026-12-02" })).toEqual({ deleted: true, on: "2026-12-02" });
    expect(deleteMyDataResponseSchema.safeParse({ deleted: false, on: "2026-12-02" }).success).toBe(false);
    expect(deleteMyDataResponseSchema.safeParse({ deleted: true, on: "Dec 2" }).success).toBe(false);
  });

  it("[AC-SET-09.2] sends a person to the Data deleted page", () => {
    expect(DATA_DELETED_PATH).toBe("/data-deleted");
  });
});
