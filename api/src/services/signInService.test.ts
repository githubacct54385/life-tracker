import { describe, expect, it } from "vitest";
import { fakeUsers } from "../testing/fakeUsers.js";
import { createSignInService, INVITE_DAYS } from "./signInService.js";

// Synthetic only.
const OWNER = "owner@example.test";
const NOW = new Date("2026-12-01T12:00:00Z");
const DAY = 86_400_000;

function setup() {
  const users = fakeUsers(() => NOW);
  return { users, service: createSignInService(users, users, { now: () => NOW }) };
}

describe("who may sign in (SET-07)", () => {
  it("[AC-SET-07.2] someone with no person row, no invite and not the owner gets nothing, and nothing is made for them", async () => {
    const { users, service } = setup();
    expect(await service.admit("stranger@example.test", OWNER)).toBeUndefined();
    expect(await service.admit("stranger@example.test", undefined)).toBeUndefined();
    expect(users.rows).toEqual([]);
  });

  it("[AC-SET-07.2] a person who already has an active row signs in, however the email is spelled", async () => {
    const { users, service } = setup();
    await users.createOwner("someone@example.test");
    expect(await service.admit("  Someone@Example.TEST ", OWNER)).toEqual({ id: 1, role: "admin", status: "active" });
    expect(users.rows).toHaveLength(1);
  });

  it("[AC-SET-07.2] a person who has been removed gets nothing, even with a new invite, and the invite is left unused", async () => {
    const { users, service } = setup();
    await users.createOwner("gone@example.test");
    users.rows[0]!.status = "removed";
    await service.invite("gone@example.test");
    expect(await service.admit("gone@example.test", OWNER)).toBeUndefined();
    expect(users.invites[0]!.usedAt).toBeUndefined();
  });

  it("[AC-SET-07.2][AC-SET-07.4] the owner's first sign-in makes an admin; nobody else becomes one this way, and an unset owner setting makes no admin", async () => {
    const { users, service } = setup();
    expect(await service.admit("OWNER@example.test", OWNER)).toEqual({ id: 1, role: "admin", status: "active" });
    expect(await service.admit("someone-else@example.test", OWNER)).toBeUndefined();
    expect(await service.admit("someone-else@example.test", undefined)).toBeUndefined();
    expect(users.rows.map((r) => r.role)).toEqual(["admin"]);
  });

  it("[AC-SET-07.2][AC-SET-07.9] an open invite lets that email in once, as an ordinary user (never an admin), and is then used up", async () => {
    const { users, service } = setup();
    await service.invite("Friend@Example.test");
    const person = await service.admit("friend@example.test", OWNER);
    expect(person).toEqual({ id: 1, role: "user", status: "active" });
    expect(users.invites[0]!.usedAt).toEqual(NOW);
    // Used up: it does not make a second person, and the same email now signs in as the person it made.
    expect(await service.admit("friend@example.test", OWNER)).toEqual(person);
    expect(users.rows).toHaveLength(1);
  });

  it("[AC-SET-07.9] an invite is for one email only and has no effect for any other", async () => {
    const { service } = setup();
    await service.invite("friend@example.test");
    expect(await service.admit("friend2@example.test", OWNER)).toBeUndefined();
    expect(await service.admit("friend@example.test.evil.test", OWNER)).toBeUndefined();
  });

  it("[AC-SET-07.9] an invite lasts 14 days by default and not a moment longer", async () => {
    const users = fakeUsers(() => new Date(NOW.getTime() + INVITE_DAYS * DAY - 1));
    const service = createSignInService(users, users, { now: () => NOW });
    await service.invite("friend@example.test");
    expect(INVITE_DAYS).toBe(14);
    expect(users.invites[0]!.expiresAt).toEqual(new Date(NOW.getTime() + 14 * DAY));
    expect(await service.admit("friend@example.test", OWNER)).toBeDefined(); // one millisecond before
    const late = fakeUsers(() => new Date(NOW.getTime() + INVITE_DAYS * DAY));
    const lateService = createSignInService(late, late, { now: () => NOW });
    await lateService.invite("friend@example.test");
    expect(await lateService.admit("friend@example.test", OWNER)).toBeUndefined(); // at the moment it ends
  });

  it("[AC-SET-07.9] inviting an email again renews the one open invite instead of making a second", async () => {
    const { users, service } = setup();
    await service.invite("friend@example.test", 1);
    await service.invite("friend@example.test", 30);
    expect(users.invites).toHaveLength(1);
    expect(users.invites[0]!.expiresAt).toEqual(new Date(NOW.getTime() + 30 * DAY));
  });

  it("[AC-SET-07.9] refuses an invite for something that is not an email, or for a length of time that makes no sense", async () => {
    const { users, service } = setup();
    for (const bad of ["", "not-an-email", "a@b", "two words@example.test", "a@@example.test", `${"x".repeat(250)}@example.test`]) await expect(service.invite(bad), bad).rejects.toThrow(/email/);
    for (const days of [0, -1, 91, 1.5, Number.NaN]) await expect(service.invite("friend@example.test", days), String(days)).rejects.toThrow(/days/);
    expect(users.invites).toEqual([]);
  });

  it("[AC-SET-07.4] a sign-in records the last login time, and a refusal records nothing", async () => {
    const { users, service } = setup();
    await service.invite("friend@example.test");
    await service.admit("stranger@example.test", OWNER);
    expect(users.rows).toEqual([]);
    await service.admit("friend@example.test", OWNER);
    expect(users.rows[0]!.lastLoginAt).toEqual(NOW);
  });
});
