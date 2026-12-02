// SET-08 with a real Postgres: the Admin routes over the real people, invitation and audit SQL, and proof that no admin route can read
// another person's data (AC-SET-08.7). Synthetic data only.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createApp } from "./app.js";
import { readGoogleConfig } from "./auth/google/oidc.js";
import { startSession } from "./auth/google/session.js";
import { auditRepository } from "./repositories/auditRepository.js";
import { odometerRepository } from "./repositories/odometerRepository.js";
import { connectFreshAppDatabase, disconnectAppDatabase } from "./repositories/odometerTestDatabase.js";
import { testQuery as q } from "./repositories/personTestDatabase.js";
import { withRequestUser } from "./repositories/requestPerson.js";
import { adminService } from "./services/adminService.js";
import { createGiftService } from "./services/giftService.js";
import { createGroceryService } from "./services/groceryService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { peopleService } from "./services/peopleService.js";
import { signInService } from "./services/signInService.js";
import { createWeightService } from "./services/weightService.js";
import { createWorkoutService } from "./services/workoutService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { TEST_GOOGLE_SETTINGS } from "./testing/fakeGoogle.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeGroceryRepo } from "./testing/fakeGroceryRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";

const server = inject("postgres");
const SETTINGS = { ...TEST_SETTINGS, ...TEST_GOOGLE_SETTINGS };

describe.skipIf(!server)("the Admin routes with a real Postgres (SET-08)", () => {
  let call: (method: string, path: string, who: { owner?: true; session?: string }, body?: unknown) => Promise<Response>;
  let session: (email: string) => Promise<{ id: number; cookie: string }>;

  beforeAll(async () => {
    await connectFreshAppDatabase(server!);
    const issuer = await createTestIssuer();
    const ownerToken = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
    const app = createApp({
      logger: createLogger(() => {}),
      checkDatabase: async () => true,
      odometer: createOdometerService(odometerRepository),
      gifts: createGiftService(fakeGiftRepo()),
      workouts: createWorkoutService(fakeWorkoutRepo()),
      weight: createWeightService(fakeWeightRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      groceries: createGroceryService(fakeGroceryRepo()),
      people: peopleService,
      signIn: signInService,
      admin: adminService,
      keys: issuer.keys,
    });
    call = (method, url, who, body) => {
      const headers: Record<string, string> = {};
      if (who.owner) headers["cf-access-jwt-assertion"] = ownerToken;
      if (who.session) headers["cookie"] = who.session;
      if (body !== undefined) headers["content-type"] = "application/json";
      if (method !== "GET") headers[REQUEST_GUARD_HEADER] = REQUEST_GUARD_VALUE;
      return Promise.resolve(app.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, SETTINGS));
    };
    session = async (email) => {
      await signInService.invite(email);
      const person = (await signInService.admit(email, undefined))!;
      const line = await startSession(person.id, readGoogleConfig(SETTINGS)!.sessionKey);
      return { id: person.id, cookie: `lt_session=${line.split(";")[0]!.split("=").slice(1).join("=")}` };
    };
  });
  afterAll(disconnectAppDatabase);

  it("[AC-SET-08.1][AC-SET-08.7] an ordinary person cannot reach any admin route: every one answers 'not found', and nothing is changed", async () => {
    const friend = await session("friend@example.test");
    const before = (await q("SELECT count(*)::int AS n FROM users")).rows[0].n;
    const routes: [string, string, unknown?][] = [
      ["GET", "/api/admin/people"],
      ["POST", "/api/admin/invites", { email: "x@example.test" }],
      ["POST", `/api/admin/people/${friend.id}/remove`],
      ["POST", `/api/admin/people/${friend.id}/restore`],
    ];
    for (const [method, url, body] of routes) {
      const response = await call(method, url, { session: friend.cookie }, body);
      expect(response.status, `${method} ${url}`).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
    }
    expect((await q("SELECT status FROM users WHERE id = $1", [friend.id])).rows).toEqual([{ status: "active" }]);
    expect((await q("SELECT count(*)::int AS n FROM invites WHERE email = 'x@example.test'")).rows[0].n).toBe(0);
    expect((await q("SELECT count(*)::int AS n FROM users")).rows[0].n).toBe(before);
    expect((await q("SELECT count(*)::int AS n FROM admin_audit")).rows[0].n).toBe(0);
  });

  it("[AC-SET-08.3] the real list: people with their roles, statuses and last login, and the invitations that are waiting", async () => {
    await call("GET", "/api/admin/people", { owner: true }); // makes the owner's admin row
    await call("POST", "/api/admin/invites", { owner: true }, { email: "Waiting@Example.test" });
    const body = (await (await call("GET", "/api/admin/people", { owner: true })).json()) as { people: { email: string; role: string; status: string; lastLoginAt: string | null }[]; invites: { email: string; state: string }[] };
    expect(body.people.map((p) => [p.email, p.role, p.status, p.lastLoginAt !== null])).toEqual([
      ["friend@example.test", "user", "active", true],
      ["owner@example.test", "admin", "active", false],
    ]);
    expect(body.invites).toEqual([expect.objectContaining({ email: "waiting@example.test", state: "open" })]);
  });

  it("[AC-SET-08.4][AC-SET-08.6] removing access blocks the person's next request and keeps their data, restoring lets them back, and both are recorded by id", async () => {
    const friend = await session("second.friend@example.test");
    await withRequestUser(friend.id, () => odometerRepository.insert({ date: "2026-11-13", miles: 40_000 }));
    const seeded = (await q("SELECT count(*)::int AS n FROM odometer_readings WHERE user_id = $1", [friend.id])).rows[0].n;
    expect((await call("GET", "/api/odometer", { session: friend.cookie })).status).toBe(200);
    expect((await call("POST", `/api/admin/people/${friend.id}/remove`, { owner: true })).status).toBe(200);
    expect((await call("GET", "/api/odometer", { session: friend.cookie })).status).toBe(401);
    expect((await q("SELECT count(*)::int AS n FROM odometer_readings WHERE user_id = $1", [friend.id])).rows[0].n).toBe(seeded);
    expect((await call("POST", `/api/admin/people/${friend.id}/restore`, { owner: true })).status).toBe(200);
    expect((await call("GET", "/api/odometer", { session: friend.cookie })).status).toBe(200);
    const audit = await auditRepository.recent(10);
    expect(audit.filter((a) => a.targetId === friend.id).map((a) => a.action)).toEqual(["restore_access", "remove_access"]);
    expect(audit.every((a) => a.adminId > 0)).toBe(true);
  });

  it("[AC-SET-08.4] an admin cannot be removed", async () => {
    const owner = (await q("SELECT id FROM users WHERE email = 'owner@example.test'")).rows[0].id as string;
    expect((await call("POST", `/api/admin/people/${owner}/remove`, { owner: true })).status).toBe(409);
    expect((await q("SELECT status FROM users WHERE id = $1", [owner])).rows).toEqual([{ status: "active" }]);
  });

  it("[AC-SET-08.7] no admin route returns anyone's own data: with a person's readings, weights and places in the database, the Admin answers hold only people and invitations", async () => {
    const friend = (await q("SELECT id FROM users WHERE email = 'friend@example.test'")).rows[0].id as string;
    await q("INSERT INTO odometer_readings (reading_date, miles, user_id) VALUES ('2026-11-01', 123456, $1)", [friend]);
    await q("INSERT INTO weight_entries (entry_date, pounds, user_id) VALUES ('2026-11-01', 201.7, $1)", [friend]);
    await q("INSERT INTO service_places (name, user_id) VALUES ('Private Garage Name', $1)", [friend]);
    for (const [method, url, body] of [["GET", "/api/admin/people"], ["POST", "/api/admin/invites", { email: "another@example.test" }], ["POST", `/api/admin/people/${friend}/remove`], ["POST", `/api/admin/people/${friend}/restore`]] as [string, string, unknown?][]) {
      const text = await (await call(method, url, { owner: true }, body)).text();
      for (const secret of ["123456", "201.7", "Private Garage Name", "odometer", "weight", "pounds", "miles"]) expect(text, `${method} ${url} ${secret}`).not.toContain(secret);
    }
  });

  it("[AC-SET-08.6] the audit log keeps a person's id only as a pointer: if the person is deleted later the record stays and the pointer is emptied", async () => {
    const gone = await session("short.lived@example.test");
    await call("POST", `/api/admin/people/${gone.id}/remove`, { owner: true });
    await q("DELETE FROM users WHERE id = $1", [gone.id]);
    const rows = (await q("SELECT action, target_id FROM admin_audit ORDER BY id DESC LIMIT 1")).rows;
    expect(rows).toEqual([{ action: "remove_access", target_id: null }]);
  });
  it("[AC-SET-08.10] cancelling over the real SQL: an open and an expired invitation are deleted, a used one is never touched, the audit table accepts the new word, and the record holds no address", async () => {
    await call("GET", "/api/admin/people", { owner: true }); // makes the owner's admin row
    await q("DELETE FROM invites");
    await call("POST", "/api/admin/invites", { owner: true }, { email: "open.one@example.test" });
    await call("POST", "/api/admin/invites", { owner: true }, { email: "expired.one@example.test" });
    await q("UPDATE invites SET created_at = now() - interval '20 days', expires_at = now() - interval '6 days' WHERE email = 'expired.one@example.test'");
    await q("INSERT INTO invites (email, expires_at, used_at) VALUES ('used.one@example.test', now() + interval '1 day', now())");
    const ids = async () => Object.fromEntries((await q("SELECT email, id FROM invites")).rows.map((r) => [r.email as string, Number(r.id)]));
    const before = await ids();
    expect((await call("POST", `/api/admin/invites/${before["open.one@example.test"]}/cancel`, { owner: true })).status).toBe(200);
    expect((await call("POST", `/api/admin/invites/${before["expired.one@example.test"]}/cancel`, { owner: true })).status).toBe(200);
    const used = await call("POST", `/api/admin/invites/${before["used.one@example.test"]}/cancel`, { owner: true });
    expect(used.status).toBe(404);
    expect(Object.keys(await ids())).toEqual(["used.one@example.test"]);
    const audit = (await q("SELECT action, target_id FROM admin_audit WHERE action = 'cancel_invite'")).rows;
    expect(audit).toEqual([{ action: "cancel_invite", target_id: null }, { action: "cancel_invite", target_id: null }]);
    expect(JSON.stringify((await q("SELECT * FROM admin_audit")).rows)).not.toContain("example.test");
    expect((await call("POST", `/api/admin/invites/${before["open.one@example.test"]}/cancel`, { owner: true })).status).toBe(404); // already gone
  });
});
