import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { connectFreshAppDatabase, disconnectAppDatabase } from "./repositories/odometerTestDatabase.js";
import { testQuery as q } from "./repositories/personTestDatabase.js";
import { inviteRepository } from "./repositories/inviteRepository.js";
import { userRepository } from "./repositories/userRepository.js";
import { peopleService } from "./services/peopleService.js";
import { signInService } from "./services/signInService.js";

// The SQL behind sign-in: invitations and the person's row, against a real Postgres through the app role. Synthetic emails only.
const server = inject("postgres");
const soon = () => new Date(Date.now() + 86_400_000);

describe.skipIf(!server)("invitations and sign-in (real Postgres)", () => {
  beforeAll(() => connectFreshAppDatabase(server!));
  afterAll(disconnectAppDatabase);

  it("[AC-SET-07.9] an invite creates the person as an ordinary user and is used up, in one step", async () => {
    await signInService.invite("friend@example.test");
    const person = await signInService.admit("Friend@Example.test", "owner@example.test");
    expect(person).toEqual({ id: expect.any(Number), role: "user", status: "active" });
    const invites = (await q("SELECT email, used_at IS NOT NULL AS used FROM invites")).rows;
    expect(invites).toEqual([{ email: "friend@example.test", used: true }]);
    expect((await q("SELECT email, role FROM users WHERE email = 'friend@example.test'")).rows).toEqual([{ email: "friend@example.test", role: "user" }]);
  });

  it("[AC-SET-07.9] an invite works once even when two sign-ins arrive at the same moment: one person, one used invite", async () => {
    await inviteRepository.create("race@example.test", soon());
    const results = await Promise.all(Array.from({ length: 8 }, () => inviteRepository.redeem("race@example.test")));
    const made = results.filter((r) => r !== undefined);
    expect(made).toHaveLength(1);
    expect((await q("SELECT count(*)::int AS n FROM users WHERE email = 'race@example.test'")).rows[0].n).toBe(1);
    expect((await q("SELECT used_at IS NOT NULL AS used FROM invites WHERE email = 'race@example.test'")).rows).toEqual([{ used: true }]);
  });

  it("[AC-SET-07.9] an expired invite gives nothing and leaves nothing behind", async () => {
    await inviteRepository.create("late@example.test", soon());
    await q("UPDATE invites SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE email = 'late@example.test'");
    expect(await inviteRepository.redeem("late@example.test")).toBeUndefined();
    expect((await q("SELECT count(*)::int AS n FROM users WHERE email = 'late@example.test'")).rows[0].n).toBe(0);
    expect((await q("SELECT used_at FROM invites WHERE email = 'late@example.test'")).rows).toEqual([{ used_at: null }]);
  });

  it("[AC-SET-07.9] an email with no invite gives nothing", async () => {
    expect(await inviteRepository.redeem("nobody@example.test")).toBeUndefined();
  });

  it("[AC-SET-07.9] inviting the same email twice keeps one open invite and renews it; a used invite does not block a new one", async () => {
    await inviteRepository.create("again@example.test", soon());
    await inviteRepository.create("again@example.test", new Date(Date.now() + 5 * 86_400_000));
    expect((await q("SELECT count(*)::int AS n FROM invites WHERE email = 'again@example.test'")).rows[0].n).toBe(1);
    await inviteRepository.redeem("again@example.test");
    await inviteRepository.create("again@example.test", soon());
    expect((await q("SELECT count(*)::int AS n FROM invites WHERE email = 'again@example.test'")).rows[0].n).toBe(2);
  });

  it("[AC-SET-07.9] the database refuses an email that is not lower-case and trimmed, so one address is one invite", async () => {
    await expect(q("INSERT INTO invites (email, expires_at) VALUES ('Mixed@Example.test', now() + interval '1 day')")).rejects.toThrow();
    await expect(q("INSERT INTO invites (email, expires_at) VALUES ('x@example.test', now() - interval '1 day')")).rejects.toThrow();
  });

  it("[AC-SET-07.4] a sign-in records the last login time; the person is read back by id with the role from the row", async () => {
    const owner = await signInService.admit("OWNER@example.test", "owner@example.test");
    expect(owner).toEqual({ id: expect.any(Number), role: "admin", status: "active" });
    expect((await q("SELECT last_login_at IS NOT NULL AS signed_in FROM users WHERE email = 'owner@example.test'")).rows).toEqual([{ signed_in: true }]);
    expect(await peopleService.byId(owner!.id)).toEqual(owner);
    expect(await peopleService.byId(999_999)).toBeUndefined();
    expect(await userRepository.findById(owner!.id)).toEqual(owner);
  });

  it("[AC-SET-07.5] a removed person is reported as removed when read by id, so their next request is refused", async () => {
    const person = (await signInService.admit("friend@example.test", undefined))!;
    await q("UPDATE users SET status = 'removed' WHERE id = $1", [person.id]);
    expect((await peopleService.byId(person.id))?.status).toBe("removed");
    expect(await signInService.admit("friend@example.test", undefined)).toBeUndefined();
  });
});
