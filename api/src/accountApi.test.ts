// SET-09: "Delete my data" through the whole API, with in-memory people. A person is signed in with a session cookie made with the test's own key.
// Synthetic data only.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { readGoogleConfig } from "./auth/google/oidc.js";
import { startSession } from "./auth/google/session.js";
import { createAccountService } from "./services/accountService.js";
import { createAdminService } from "./services/adminService.js";
import { createGiftService } from "./services/giftService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createWeightService } from "./services/weightService.js";
import { createWorkoutService } from "./services/workoutService.js";
import { createPeopleService } from "./services/peopleService.js";
import { createPersonDataService } from "./services/personDataService.js";
import { createSignInService } from "./services/signInService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { fakeDocumentStore } from "./testing/fakeDocuments.js";
import { TEST_GOOGLE_SETTINGS } from "./testing/fakeGoogle.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";
import { fakePersonData } from "./testing/fakePersonData.js";
import { fakeUsers } from "./testing/fakeUsers.js";

const SETTINGS = { ...TEST_SETTINGS, ...TEST_GOOGLE_SETTINGS };
let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
let ownerToken: string;
beforeAll(async () => {
  issuer = await createTestIssuer();
  ownerToken = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
});

function setup(now = new Date("2026-12-02T23:30:00Z")) {
  const lines: string[] = [];
  const users = fakeUsers(() => now);
  const data = fakePersonData(users);
  const store = fakeDocumentStore();
  const personData = createPersonDataService(data, store);
  const app = createApp({
    logger: createLogger((_level: string, line: string) => lines.push(line)),
    checkDatabase: async () => true,
    odometer: createOdometerService(fakeRepo()),
    gifts: createGiftService(fakeGiftRepo()),
    workouts: createWorkoutService(fakeWorkoutRepo()),
    weight: createWeightService(fakeWeightRepo()),
    maintenance: createMaintenanceService(fakeMaintenanceRepo()),
    people: createPeopleService(users),
    signIn: createSignInService(users, users, { now: () => now }),
    admin: createAdminService(users, users, users, personData, { now: () => now }),
    account: createAccountService(users, personData, { now: () => now }),
    keys: issuer.keys,
  });
  const call = (path: string, who: { owner?: true; session?: string } = {}, body?: unknown, method = "POST") => {
    const headers: Record<string, string> = { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE };
    if (who.owner) headers["cf-access-jwt-assertion"] = ownerToken;
    if (who.session) headers["cookie"] = who.session;
    if (body !== undefined) headers["content-type"] = "application/json";
    return Promise.resolve(app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, SETTINGS));
  };
  async function person(email: string, role: "user" | "admin" = "user") {
    const made = await users.createOwner(email);
    users.rows.find((r) => r.id === made.id)!.role = role;
    const line = await startSession(made.id, readGoogleConfig(SETTINGS)!.sessionKey);
    return { id: made.id, session: `lt_session=${line.split(";")[0]!.split("=").slice(1).join("=")}` };
  }
  return { call, users, data, store, person, lines };
}

describe("delete my data (SET-09)", () => {
  it("[AC-SET-09.2][AC-SET-09.3] a person types their own email and everything about them goes, their files too, and their session ends", async () => {
    const { call, users, person, data, store } = setup();
    const me = await person("me@example.test");
    const other = await person("other@example.test");
    data.documents.set(me.id, [`${me.id}/one`]);
    store.files.set(`${me.id}/one`, { bytes: new Uint8Array([1]), contentType: "application/pdf" });
    const response = await call("/api/me/delete", { session: me.session }, { email: " Me@Example.TEST " });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true, on: "2026-12-02" });
    expect(response.headers.get("set-cookie")).toMatch(/^lt_session=;.*Max-Age=0/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(users.rows.map((r) => r.id)).toEqual([other.id]);
    expect(store.files.size).toBe(0);
    expect((await call("/api/me", { session: me.session }, undefined, "GET")).status).toBe(401); // the old cookie names no one
    expect((await call("/api/me", { session: other.session }, undefined, "GET")).status).toBe(200); // nobody else was touched
  });

  it("[AC-SET-09.5] it names no person: another person's email, a wrong email or none deletes nothing, and no route takes an id", async () => {
    const { call, users, person, data } = setup();
    const me = await person("me@example.test");
    await person("other@example.test");
    for (const email of ["other@example.test", "me@example", "nonsense"]) {
      const response = await call("/api/me/delete", { session: me.session }, { email });
      expect(response.status, email).toBe(409);
      expect(await response.json()).toEqual({ error: "confirmation_mismatch" });
    }
    for (const body of [{ email: "" }, {}, { email: 5 }, undefined]) expect((await call("/api/me/delete", { session: me.session }, body)).status, JSON.stringify(body)).toBe(400);
    expect((await call("/api/me/5/delete", { session: me.session }, { email: "other@example.test" })).status).toBe(404);
    expect(users.rows).toHaveLength(2);
    expect(data.calls).toEqual([]); // nothing was even looked at
  });

  it("[AC-SET-09.6] an admin is refused with a clear reason, even with the right email, and nothing is deleted", async () => {
    const { call, users, person, data } = setup();
    const second = await person("second-admin@example.test", "admin");
    const response = await call("/api/me/delete", { session: second.session }, { email: "second-admin@example.test" });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "cannot_delete_admin" });
    const owner = await call("/api/me/delete", { owner: true }, { email: TEST_SETTINGS.OWNER_EMAIL });
    expect(owner.status).toBe(409);
    expect(users.rows.every((r) => r.status === "active")).toBe(true);
    expect(data.calls).toEqual([]);
  });

  it("[AC-SET-09.2] signed out, it is refused", async () => {
    const { call } = setup();
    expect((await call("/api/me/delete", {}, { email: "me@example.test" })).status).toBe(401);
  });

  it("[AC-SET-09.4] after deleting, the same Google account is not let in again (no invite, no account)", async () => {
    const { users, person, call } = setup();
    const me = await person("me@example.test");
    await call("/api/me/delete", { session: me.session }, { email: "me@example.test" });
    expect(await users.findByEmail("me@example.test")).toBeUndefined();
    expect(await createSignInService(users, users).admit("me@example.test", undefined)).toBeUndefined();
  });

  it("[AC-SET-09.2] if the file store is down nothing is deleted and the person can try again; no email reaches the log", async () => {
    const { call, users, person, data, store, lines } = setup();
    const me = await person("me@example.test");
    data.documents.set(me.id, [`${me.id}/one`]);
    store.failDeletes = true;
    expect((await call("/api/me/delete", { session: me.session }, { email: "me@example.test" })).status).toBeGreaterThanOrEqual(500);
    expect(users.rows.find((r) => r.id === me.id)).toBeDefined();
    store.failDeletes = false;
    expect((await call("/api/me/delete", { session: me.session }, { email: "me@example.test" })).status).toBe(200); // they are still signed in, and the second try works
    expect(users.rows.find((r) => r.id === me.id)).toBeUndefined();
    expect(lines.join("\n")).not.toMatch(/@example\.test/);
  });

  it("[AC-SET-09.2] the deletion is logged without any field, and is not an admin action so it is not in the admin audit log", async () => {
    const { call, users, person, lines } = setup();
    const me = await person("me@example.test");
    await call("/api/me/delete", { session: me.session }, { email: "me@example.test" });
    expect(lines.some((l) => l.includes("account.delete_data"))).toBe(true);
    expect(users.audit).toEqual([]);
  });
});
