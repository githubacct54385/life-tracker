// SET-08: the Admin routes through the whole API, with in-memory people. An admin is the owner (Cloudflare Access today) and an ordinary
// person is signed in with a session cookie made with the test's own key. Synthetic data only.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE, adminPeopleResponseSchema, deletionMessage, inviteMessage } from "@life-tracker/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { readGoogleConfig } from "./auth/google/oidc.js";
import { startSession } from "./auth/google/session.js";
import { createAdminService } from "./services/adminService.js";
import { createPersonDataService } from "./services/personDataService.js";
import { fakeDocumentStore } from "./testing/fakeDocuments.js";
import { fakePersonData } from "./testing/fakePersonData.js";
import { createGiftService } from "./services/giftService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createPeopleService } from "./services/peopleService.js";
import { createSignInService } from "./services/signInService.js";
import { createWeightService } from "./services/weightService.js";
import { createWorkoutService } from "./services/workoutService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { TEST_GOOGLE_SETTINGS } from "./testing/fakeGoogle.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { fakeUsers } from "./testing/fakeUsers.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";

const SETTINGS = { ...TEST_SETTINGS, ...TEST_GOOGLE_SETTINGS };
const OWNER = TEST_SETTINGS.OWNER_EMAIL;
const DAY = 86_400_000;
let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
let ownerToken: string;
beforeAll(async () => {
  issuer = await createTestIssuer();
  ownerToken = await issuer.sign(OWNER);
});

function setup(clock: { now: Date } = { now: new Date() }) {
  const lines: string[] = [];
  const users = fakeUsers(() => clock.now);
  const data = fakePersonData(users);
  const store = fakeDocumentStore();
  const app = createApp({
    logger: createLogger((_level: string, line: string) => lines.push(line)),
    checkDatabase: async () => true,
    odometer: createOdometerService(fakeRepo()),
    gifts: createGiftService(fakeGiftRepo()),
    workouts: createWorkoutService(fakeWorkoutRepo()),
    weight: createWeightService(fakeWeightRepo()),
    maintenance: createMaintenanceService(fakeMaintenanceRepo()),
    people: createPeopleService(users),
    signIn: createSignInService(users, users, { now: () => clock.now }),
    admin: createAdminService(users, users, users, createPersonDataService(data, store), { now: () => clock.now }),
    keys: issuer.keys,
  });
  type As = { owner?: true; session?: string };
  const call = (method: string, path: string, who: As = {}, body?: unknown) => {
    const headers: Record<string, string> = {};
    if (who.owner) headers["cf-access-jwt-assertion"] = ownerToken;
    if (who.session) headers["cookie"] = who.session;
    if (body !== undefined) headers["content-type"] = "application/json";
    if (method !== "GET") headers[REQUEST_GUARD_HEADER] = REQUEST_GUARD_VALUE;
    return Promise.resolve(app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, SETTINGS));
  };
  /** A signed-in ordinary person, or an admin who is not the owner. */
  async function person(email: string, role: "user" | "admin" = "user") {
    const made = await users.createOwner(email); // creates an admin row
    users.rows.find((r) => r.id === made.id)!.role = role;
    const line = await startSession(made.id, readGoogleConfig(SETTINGS)!.sessionKey);
    return { id: made.id, session: `lt_session=${line.split(";")[0]!.split("=").slice(1).join("=")}` };
  }
  return { app, call, users, lines, person, clock, data, store };
}

describe("the Admin page's API is for admins only (SET-08)", () => {
  it("[AC-SET-08.1] an ordinary person gets 'not found' from every admin route, the same answer as a path that does not exist", async () => {
    const { app, call, person } = setup();
    const friend = await person("friend@example.test");
    const routes = app.routes.filter((r) => r.method !== "ALL" && r.path.startsWith("/api/admin/"));
    expect(routes.length).toBeGreaterThanOrEqual(4);
    const nothing = await call("GET", "/api/admin/not-a-route", { session: friend.session });
    expect(nothing.status).toBe(404);
    const expected = await nothing.json();
    for (const route of routes) {
      const response = await call(route.method, route.path.replace(":id", "1"), { session: friend.session }, route.method === "POST" ? { email: "x@example.test" } : undefined);
      expect(response.status, `${route.method} ${route.path}`).toBe(404);
      expect(await response.json(), `${route.method} ${route.path}`).toEqual(expected);
    }
  });

  it("[AC-SET-08.1] a signed-out request gets 401, and an admin gets the page's data", async () => {
    const { call } = setup();
    expect((await call("GET", "/api/admin/people")).status).toBe(401);
    expect((await call("GET", "/api/admin/people", { owner: true })).status).toBe(200);
  });

  it("[AC-SET-08.1] a person who has been removed is refused even if they were an admin, and /api/me tells each person their own role", async () => {
    const { call, users, person } = setup();
    const second = await person("second-admin@example.test", "admin");
    const friend = await person("friend@example.test");
    expect(await (await call("GET", "/api/me", { session: friend.session })).json()).toEqual({ role: "user", email: "friend@example.test" });
    expect(await (await call("GET", "/api/me", { session: second.session })).json()).toEqual({ role: "admin", email: "second-admin@example.test" });
    expect((await call("GET", "/api/admin/people", { session: second.session })).status).toBe(200);
    users.rows.find((r) => r.id === second.id)!.status = "removed";
    expect((await call("GET", "/api/admin/people", { session: second.session })).status).toBe(401); // removed: not even a person
  });
});

describe("the person's own address (SET-11)", () => {
  it("[AC-SET-11.9] /api/me gives each person only their own address, in lower case, and nothing to a visitor who is not signed in", async () => {
    const { call, person } = setup();
    const friend = await person("friend@example.test");
    const other = await person("other@example.test");
    const mine = await (await call("GET", "/api/me", { session: friend.session })).json();
    expect(mine).toEqual({ role: "user", email: "friend@example.test" }); // the stored address (always lower-case, see ensureOwner and the invite routes)
    const theirs = await (await call("GET", "/api/me", { session: other.session })).json();
    expect(JSON.stringify(mine)).not.toContain("other@");
    expect(JSON.stringify(theirs)).not.toContain("friend@");
    const nobody = await call("GET", "/api/me", {});
    expect(nobody.status).toBe(401);
    expect(JSON.stringify(await nobody.json())).not.toContain("@");
  });

  it("[AC-SET-11.9] the address is never written to a log, however the request goes", async () => {
    const { call, person, lines } = setup();
    const friend = await person("log.check@example.test");
    await call("GET", "/api/me", { session: friend.session });
    await call("GET", "/api/me", {});
    expect(lines.join("\n")).not.toContain("log.check@example.test");
  });
});

describe("people and invitations (SET-08)", () => {
  it("[AC-SET-08.3] the people list shows email, role, status, joined date and last login time", async () => {
    const clock = { now: new Date("2026-12-01T12:00:00Z") };
    const { call, users, person } = setup(clock);
    await person("friend@example.test");
    clock.now = new Date("2026-12-02T08:30:00Z");
    await users.touchLogin(1);
    const body = adminPeopleResponseSchema.parse(await (await call("GET", "/api/admin/people", { owner: true })).json());
    expect(body.people).toEqual([
      { id: 1, email: "friend@example.test", role: "user", status: "active", joinedAt: "2026-12-01T12:00:00.000Z", lastLoginAt: "2026-12-02T08:30:00.000Z" },
      expect.objectContaining({ email: OWNER, role: "admin", lastLoginAt: null }), // the owner has not signed in with Google
    ]);
  });

  it("[AC-SET-08.2] an admin invites an email, which is trimmed and lower-cased, as an open invite that runs out after 14 days", async () => {
    const clock = { now: new Date("2026-12-01T12:00:00Z") };
    const { call } = setup(clock);
    const made = await call("POST", "/api/admin/invites", { owner: true }, { email: "  New.Person@Example.TEST " });
    expect(made.status).toBe(201);
    expect(await made.json()).toEqual({ invite: { id: 1, email: "new.person@example.test", createdAt: "2026-12-01T12:00:00.000Z", expiresAt: "2026-12-15T12:00:00.000Z", state: "open" } });
  });

  it("[AC-SET-08.2] the list shows an invite as open, then as expired once its 14 days are up, and an invite is used up when the person signs in", async () => {
    const clock = { now: new Date("2026-12-01T12:00:00Z") };
    const { call, users } = setup(clock);
    await call("POST", "/api/admin/invites", { owner: true }, { email: "waiting@example.test" });
    const states = async () => ((await (await call("GET", "/api/admin/people", { owner: true })).json()) as { invites: { state: string }[] }).invites.map((i) => i.state);
    expect(await states()).toEqual(["open"]);
    clock.now = new Date(clock.now.getTime() + 14 * DAY);
    expect(await states()).toEqual(["expired"]);
    // Inviting again renews the one invite rather than adding a second.
    await call("POST", "/api/admin/invites", { owner: true }, { email: "waiting@example.test" });
    expect(await states()).toEqual(["open"]);
    expect(users.invites).toHaveLength(1);
    await users.redeem("waiting@example.test");
    expect(await states()).toEqual([]); // used: it is now a person, not an invitation
  });

  it("[AC-SET-08.2] an email that already has a person (even a removed one) cannot be invited, and a bad email is refused", async () => {
    const { call, users, person } = setup();
    await person("friend@example.test");
    users.rows[0]!.status = "removed";
    const again = await call("POST", "/api/admin/invites", { owner: true }, { email: "FRIEND@example.test" });
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "already_a_person" });
    for (const body of [{ email: "nonsense" }, { email: "" }, {}, { email: 5 }, undefined]) {
      expect((await call("POST", "/api/admin/invites", { owner: true }, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(users.invites).toEqual([]);
  });

  it("[AC-SET-08.2] the message to copy names the site, the email and the 14 days, and nothing more", () => {
    expect(inviteMessage("https://app.example.test", "friend@example.test")).toBe("You're invited to Life Tracker. Open https://app.example.test and sign in with Google using friend@example.test. The invite is open for 14 days.");
  });
});

describe("removing and restoring access (SET-08)", () => {
  it("[AC-SET-08.4] removing access blocks the person on their very next request and keeps their row; restoring lets them back in", async () => {
    const { call, users, person } = setup();
    const friend = await person("friend@example.test");
    expect((await call("GET", "/api/odometer", { session: friend.session })).status).toBe(200);
    const removed = await call("POST", `/api/admin/people/${friend.id}/remove`, { owner: true });
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual(expect.objectContaining({ id: friend.id, status: "removed" }));
    expect((await call("GET", "/api/odometer", { session: friend.session })).status).toBe(401);
    expect(users.rows.find((r) => r.id === friend.id)).toBeDefined(); // the row, and so their data, is kept
    const restored = await call("POST", `/api/admin/people/${friend.id}/restore`, { owner: true });
    expect(await restored.json()).toEqual(expect.objectContaining({ status: "active" }));
    expect((await call("GET", "/api/odometer", { session: friend.session })).status).toBe(200);
  });

  it("[AC-SET-08.4] an admin cannot be removed, by anyone, themselves included, so nobody can lock the owner out", async () => {
    const { call, users, person } = setup();
    await call("GET", "/api/admin/people", { owner: true }); // makes the owner's row
    const ownerId = users.rows.find((r) => r.email === OWNER)!.id;
    const second = await person("second-admin@example.test", "admin");
    for (const [who, target] of [[{ owner: true as const }, ownerId], [{ owner: true as const }, second.id], [{ session: second.session }, ownerId], [{ session: second.session }, second.id]] as const) {
      const response = await call("POST", `/api/admin/people/${target}/remove`, who);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "cannot_remove_admin" });
    }
    expect(users.rows.every((r) => r.status === "active")).toBe(true);
  });

  it("[AC-SET-08.4] a person who does not exist, or an id that is not an id, is refused", async () => {
    const { call } = setup();
    expect((await call("POST", "/api/admin/people/999/remove", { owner: true })).status).toBe(404);
    expect((await call("POST", "/api/admin/people/999/restore", { owner: true })).status).toBe(404);
    for (const id of ["0", "-1", "abc", "1.5", "9".repeat(20)]) expect((await call("POST", `/api/admin/people/${id}/remove`, { owner: true })).status, id).toBe(400);
  });

  it("[AC-SET-08.4] a write without the custom header is refused, so another site cannot do it for an admin", async () => {
    const { app } = setup();
    const response = await app.request("/api/admin/invites", { method: "POST", headers: { "cf-access-jwt-assertion": ownerToken, "content-type": "application/json" }, body: JSON.stringify({ email: "a@example.test" }) }, SETTINGS);
    expect(response.status).toBe(403);
  });
});

describe("the audit log (SET-08)", () => {
  it("[AC-SET-08.6] every admin action is recorded with who, what and when, by user id, and never an email", async () => {
    const clock = { now: new Date("2026-12-01T12:00:00Z") };
    const { call, users, person, lines } = setup(clock);
    const friend = await person("friend@example.test");
    await call("POST", "/api/admin/invites", { owner: true }, { email: "invitee@example.test" });
    await call("POST", `/api/admin/people/${friend.id}/remove`, { owner: true });
    clock.now = new Date("2026-12-02T09:00:00Z");
    await call("POST", `/api/admin/people/${friend.id}/restore`, { owner: true });
    await call("GET", "/api/admin/people", { owner: true }); // looking is not an action
    const ownerId = users.rows.find((r) => r.email === OWNER)!.id;
    expect(users.audit.map((a) => [a.adminId, a.action, a.targetId, a.createdAt.toISOString()])).toEqual([
      [ownerId, "invite", null, "2026-12-01T12:00:00.000Z"],
      [ownerId, "remove_access", friend.id, "2026-12-01T12:00:00.000Z"],
      [ownerId, "restore_access", friend.id, "2026-12-02T09:00:00.000Z"],
    ]);
    expect(JSON.stringify(users.audit)).not.toContain("@");
    expect(lines.join("\n")).not.toMatch(/@example\.test/); // nor does the log carry an address
  });

  it("[AC-SET-08.6] a refused action leaves no record", async () => {
    const { call, users } = setup();
    await call("POST", "/api/admin/people/999/remove", { owner: true });
    await call("POST", "/api/admin/invites", { owner: true }, { email: "bad" });
    expect(users.audit).toEqual([]);
  });
});

describe("deleting a person's data (SET-08)", () => {
  it("[AC-SET-08.5] an admin types the person's email and everything about them goes: their row, their documents' files and their invitation, and the answer says so", async () => {
    const { call, users, person, data, store } = setup();
    const friend = await person("friend@example.test");
    data.documents.set(friend.id, [`${friend.id}/one`]);
    store.files.set(`${friend.id}/one`, { bytes: new Uint8Array([1]), contentType: "application/pdf" });
    const response = await call("POST", `/api/admin/people/${friend.id}/delete`, { owner: true }, { email: "  Friend@Example.TEST " });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(users.rows.find((r) => r.id === friend.id)).toBeUndefined();
    expect(store.files.size).toBe(0);
    expect((await call("GET", "/api/odometer", { session: friend.session })).status).toBe(401); // the session now names no one
  });

  it("[AC-SET-08.5] the typed email must match: a different one, or none, deletes nothing", async () => {
    const { call, users, person, data } = setup();
    const friend = await person("friend@example.test");
    for (const email of ["other@example.test", "friend@example", ""]) {
      const response = await call("POST", `/api/admin/people/${friend.id}/delete`, { owner: true }, { email });
      expect(response.status, email).toBe(email === "" ? 400 : 409);
    }
    expect((await call("POST", `/api/admin/people/${friend.id}/delete`, { owner: true }, {})).status).toBe(400);
    expect((await call("POST", `/api/admin/people/${friend.id}/delete`, { owner: true })).status).toBe(400);
    expect(users.rows.find((r) => r.id === friend.id)?.status).toBe("active");
    expect(data.calls).toEqual([]); // not even looked at
  });

  it("[AC-SET-08.5] an admin's data cannot be deleted: not their own, and not another admin's, even with the right email typed", async () => {
    const { call, users, person, data } = setup();
    await call("GET", "/api/admin/people", { owner: true });
    const ownerId = users.rows.find((r) => r.email === OWNER)!.id;
    const second = await person("second-admin@example.test", "admin");
    for (const [who, target, email] of [
      [{ owner: true as const }, ownerId, OWNER],
      [{ owner: true as const }, second.id, "second-admin@example.test"],
      [{ session: second.session }, ownerId, OWNER],
      [{ session: second.session }, second.id, "second-admin@example.test"],
    ] as const) {
      const response = await call("POST", `/api/admin/people/${target}/delete`, who, { email });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "cannot_delete_admin" });
    }
    expect(users.rows).toHaveLength(2 + 0);
    expect(data.calls).toEqual([]);
  });

  it("[AC-SET-08.5] a person who does not exist, or an id that is not an id, is refused", async () => {
    const { call } = setup();
    expect((await call("POST", "/api/admin/people/999/delete", { owner: true }, { email: "x@example.test" })).status).toBe(404);
    for (const id of ["0", "abc", "1.5"]) expect((await call("POST", `/api/admin/people/${id}/delete`, { owner: true }, { email: "x@example.test" })).status, id).toBe(400);
  });

  it("[AC-SET-08.6] the deletion is recorded by user id, with no email, and a refused one leaves no record", async () => {
    const { call, users, person, lines } = setup();
    const friend = await person("friend@example.test");
    await call("POST", `/api/admin/people/${friend.id}/delete`, { owner: true }, { email: "wrong@example.test" });
    expect(users.audit).toEqual([]);
    await call("POST", `/api/admin/people/${friend.id}/delete`, { owner: true }, { email: "friend@example.test" });
    expect(users.audit.map((a) => [a.action, a.targetId])).toEqual([["delete_data", friend.id]]);
    expect(JSON.stringify(users.audit)).not.toContain("@");
    expect(lines.join("\n")).not.toMatch(/@example\.test/);
  });

  it("[AC-SET-08.5] if the file store is down, the answer is 'unavailable', the person is not deleted, and trying again works", async () => {
    const { call, users, person, data, store } = setup();
    const friend = await person("friend@example.test");
    data.documents.set(friend.id, [`${friend.id}/one`]);
    store.failDeletes = true;
    const first = await call("POST", `/api/admin/people/${friend.id}/delete`, { owner: true }, { email: "friend@example.test" });
    expect(first.status).toBeGreaterThanOrEqual(500);
    expect(users.rows.find((r) => r.id === friend.id)).toBeDefined();
    store.failDeletes = false;
    expect((await call("POST", `/api/admin/people/${friend.id}/delete`, { owner: true }, { email: "friend@example.test" })).status).toBe(200);
    expect(users.rows.find((r) => r.id === friend.id)).toBeUndefined();
  });

  it("[AC-SET-08.5] the message to copy gives the date and says deleted data cannot come back", () => {
    expect(deletionMessage("Dec 2, 2026")).toBe("Your Life Tracker account and all the data in it were deleted on Dec 2, 2026. Deleted data cannot be brought back. If you want to use Life Tracker again, ask for a new invite.");
  });
});

describe("cancelling an invitation (SET-08)", () => {
  const invite = async (call: ReturnType<typeof setup>["call"], email: string) => ((await (await call("POST", "/api/admin/invites", { owner: true }, { email })).json()) as { invite: { id: number } }).invite.id;
  const waiting = async (call: ReturnType<typeof setup>["call"]) => ((await (await call("GET", "/api/admin/people", { owner: true })).json()) as { invites: { email: string }[] }).invites.map((i) => i.email);

  it("[AC-SET-08.10] an admin cancels an open invitation and an expired one: both leave the list, that address can no longer sign in, and each leaves one audit line with no email", async () => {
    const clock = { now: new Date("2026-12-01T12:00:00Z") };
    const { call, users } = setup(clock);
    const old = await invite(call, "old@example.test");
    clock.now = new Date(clock.now.getTime() + 15 * DAY); // the first invitation has run out
    const fresh = await invite(call, "fresh@example.test");
    expect(await waiting(call)).toEqual(["fresh@example.test", "old@example.test"]);
    for (const id of [old, fresh]) {
      const response = await call("POST", `/api/admin/invites/${id}/cancel`, { owner: true });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ cancelled: true });
    }
    expect(await waiting(call)).toEqual([]);
    expect(await users.redeem("old@example.test")).toBeUndefined(); // signing in with either address is now refused
    expect(await users.redeem("fresh@example.test")).toBeUndefined();
    const cancels = users.audit.filter((line) => line.action === "cancel_invite");
    expect(cancels).toHaveLength(2);
    expect(cancels.every((line) => line.targetId === null)).toBe(true);
    expect(JSON.stringify(users.audit)).not.toContain("example.test");
  });

  it("[AC-SET-08.10] an invitation that was used a moment ago cannot be cancelled: the answer is 'not found', the person is untouched and no audit line is written", async () => {
    const { call, users } = setup();
    const id = await invite(call, "quick@example.test");
    const person = await users.redeem("quick@example.test"); // they signed in just before the admin pressed Cancel
    expect(person).toBeDefined();
    const response = await call("POST", `/api/admin/invites/${id}/cancel`, { owner: true });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
    expect(users.rows.some((r) => r.email === "quick@example.test")).toBe(true);
    expect(users.invites).toHaveLength(1); // the record of the used invitation is kept
    expect(users.audit.filter((line) => line.action === "cancel_invite")).toHaveLength(0);
  });

  it("[AC-SET-08.10] cancelling twice, an id that does not exist, and an id that is not an id: the first works, the others change nothing", async () => {
    const { call, users } = setup();
    const id = await invite(call, "once@example.test");
    await invite(call, "other@example.test");
    expect((await call("POST", `/api/admin/invites/${id}/cancel`, { owner: true })).status).toBe(200);
    expect((await call("POST", `/api/admin/invites/${id}/cancel`, { owner: true })).status).toBe(404);
    expect((await call("POST", "/api/admin/invites/999/cancel", { owner: true })).status).toBe(404);
    for (const bad of ["abc", "0", "-1", "1.5"]) expect((await call("POST", `/api/admin/invites/${bad}/cancel`, { owner: true })).status, bad).toBe(400);
    expect(await waiting(call)).toEqual(["other@example.test"]); // the other invitation is untouched
    expect(users.audit.filter((line) => line.action === "cancel_invite")).toHaveLength(1);
  });

  it("[AC-SET-08.10] an ordinary person gets 'not found', a signed-out request gets 401, a write without the custom header is refused, and the invitation stays in every case", async () => {
    const { app, call, person } = setup();
    const id = await invite(call, "stays@example.test");
    const friend = await person("friend@example.test");
    expect((await call("POST", `/api/admin/invites/${id}/cancel`, { session: friend.session })).status).toBe(404);
    expect((await call("POST", `/api/admin/invites/${id}/cancel`, {})).status).toBe(401);
    const noHeader = await app.request(`/api/admin/invites/${id}/cancel`, { method: "POST", headers: { "cf-access-jwt-assertion": ownerToken } }, SETTINGS); // the owner, but without the custom header
    expect(noHeader.status).toBe(403);
    expect(await waiting(call)).toEqual(["stays@example.test"]);
  });
});

describe("inviting again after cancelling, and renewing (SET-08)", () => {
  const invite = (call: ReturnType<typeof setup>["call"], email: string) => call("POST", "/api/admin/invites", { owner: true }, { email });
  type Listed = { invites: { id: number; email: string; state: string; expiresAt: string }[] };
  const listed = async (call: ReturnType<typeof setup>["call"]) => ((await (await call("GET", "/api/admin/people", { owner: true })).json()) as Listed).invites;

  it("[AC-SET-08.10][AC-SET-08.2] after an invitation is cancelled the same address can be invited again at once, with a fresh 14 days, and then signs in", async () => {
    const clock = { now: new Date("2026-12-01T12:00:00Z") };
    const { call, users } = setup(clock);
    const first = (await (await invite(call, "again@example.test")).json()) as { invite: { id: number } };
    expect((await call("POST", `/api/admin/invites/${first.invite.id}/cancel`, { owner: true })).status).toBe(200);
    clock.now = new Date(clock.now.getTime() + 3 * DAY);
    const second = await invite(call, "again@example.test");
    expect(second.status).toBe(201);
    expect(((await second.json()) as { invite: { expiresAt: string } }).invite.expiresAt).toBe("2026-12-18T12:00:00.000Z"); // 14 days from the new invitation, not the old one
    expect(await listed(call)).toEqual([expect.objectContaining({ email: "again@example.test", state: "open" })]);
    expect(await users.redeem("again@example.test")).toBeDefined(); // the cancelled address can sign in with the new invitation
  });

  it("[AC-SET-08.10][AC-SET-08.2] an expired invitation can be cancelled and the address invited again, with no 'already invited' refusal", async () => {
    const clock = { now: new Date("2026-12-01T12:00:00Z") };
    const { call } = setup(clock);
    const first = (await (await invite(call, "late@example.test")).json()) as { invite: { id: number } };
    clock.now = new Date(clock.now.getTime() + 15 * DAY);
    expect((await listed(call))[0]!.state).toBe("expired");
    expect((await call("POST", `/api/admin/invites/${first.invite.id}/cancel`, { owner: true })).status).toBe(200);
    expect((await invite(call, "late@example.test")).status).toBe(201);
    expect(await listed(call)).toEqual([expect.objectContaining({ email: "late@example.test", state: "open", expiresAt: "2026-12-30T12:00:00.000Z" })]);
  });

  it("[AC-SET-08.2] renewing an open invitation keeps one invitation, with the same id, and gives it a fresh 14 days", async () => {
    const clock = { now: new Date("2026-12-01T12:00:00Z") };
    const { call, users } = setup(clock);
    const first = (await (await invite(call, "renew@example.test")).json()) as { invite: { id: number } };
    clock.now = new Date(clock.now.getTime() + 5 * DAY);
    const again = await invite(call, "renew@example.test");
    expect(again.status).toBe(201);
    expect(((await again.json()) as { invite: { id: number; expiresAt: string } }).invite).toMatchObject({ id: first.invite.id, expiresAt: "2026-12-20T12:00:00.000Z" });
    expect(users.invites).toHaveLength(1);
  });
});
