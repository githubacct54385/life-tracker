// SET-08 / SET-09 with a real Postgres: erasing one person over the real SQL, in every table that holds a person's data. Synthetic data only.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createApp } from "./app.js";
import { readGoogleConfig } from "./auth/google/oidc.js";
import { startSession } from "./auth/google/session.js";
import { TEST_GOOGLE_SETTINGS } from "./testing/fakeGoogle.js";
import { createAccountService } from "./services/accountService.js";
import { signInService } from "./services/signInService.js";
import { auditRepository } from "./repositories/auditRepository.js";
import { inviteRepository } from "./repositories/inviteRepository.js";
import { connectFreshAppDatabase, disconnectAppDatabase } from "./repositories/odometerTestDatabase.js";
import { personDataRepository } from "./repositories/personDataRepository.js";
import { addTestPerson, PERSON_TABLES, testOwnerId, testQuery as q } from "./repositories/personTestDatabase.js";
import { userRepository } from "./repositories/userRepository.js";
import { createAdminService } from "./services/adminService.js";
import { createGiftService } from "./services/giftService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createPersonDataService } from "./services/personDataService.js";
import { peopleService } from "./services/peopleService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { fakeDocumentStore } from "./testing/fakeDocuments.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";

const server = inject("postgres");

/** One row for a person in each table. A table that is added to PERSON_TABLES must be added here too, and the first test fails until it is. */
const SEEDS: Record<(typeof PERSON_TABLES)[number], string> = {
  passes: "INSERT INTO passes (user_id, name, billing, start_date) VALUES ($1, 'Sample pass', 'monthly', '2026-11-01')",
  pass_people: "INSERT INTO pass_people (pass_id, user_id, position, name, tier, price_cents, walk_up_cents) SELECT id, user_id, 0, 'Me', 'Standard', 4500, 1200 FROM passes WHERE user_id = $1::bigint",
  pass_visits: "INSERT INTO pass_visits (pass_id, user_id, day) SELECT id, user_id, '2026-11-08' FROM passes WHERE user_id = $1::bigint",
  pass_visit_people: "INSERT INTO pass_visit_people (pass_id, user_id, day, person_id) SELECT v.pass_id, v.user_id, v.day, p.id FROM pass_visits v JOIN pass_people p ON p.pass_id = v.pass_id WHERE v.user_id = $1::bigint",
  pass_charges: "INSERT INTO pass_charges (pass_id, user_id, period, charged_on, amount_cents) SELECT id, user_id, 0, '2026-11-01', 4500 FROM passes WHERE user_id = $1::bigint",
  pass_expenses: "INSERT INTO pass_expenses (pass_id, user_id, label, amount_cents, spent_on) SELECT id, user_id, 'Parking', 500, '2026-11-08' FROM passes WHERE user_id = $1::bigint",
  homework_plans: "INSERT INTO homework_plans (user_id, name, start_date, due_date, weekday_mask) VALUES ($1, 'Sample packet', '2026-12-07', '2026-12-18', 62)",
  homework_tasks: "INSERT INTO homework_tasks (plan_id, user_id, position, title, kind) SELECT id, user_id, 0, 'Book log', 'title' FROM homework_plans WHERE user_id = $1::bigint",
  homework_off_days: "INSERT INTO homework_off_days (plan_id, user_id, day) SELECT id, user_id, '2026-12-09' FROM homework_plans WHERE user_id = $1::bigint",
  homework_marks: "INSERT INTO homework_marks (task_id, plan_id, user_id, day, value) SELECT id, plan_id, user_id, '2026-12-08', 'A made-up book' FROM homework_tasks WHERE user_id = $1::bigint",
  grocery_items: "INSERT INTO grocery_items (id, user_id, name, section) VALUES (gen_random_uuid(), $1, 'Milk', 'Dairy and eggs')",
  maintenance_documents:
    "INSERT INTO maintenance_documents (record_id, object_key, content_type, bytes, user_id) SELECT id, $1::bigint::text || '/' || gen_random_uuid()::text, 'application/pdf', 10, $1::bigint FROM maintenance_records WHERE user_id = $1::bigint",
  service_intervals: "INSERT INTO service_intervals (user_id, service_name, miles) VALUES ($1, 'Oil change', 5000)",
  maintenance_records: "INSERT INTO maintenance_records (service_date, done_by, services, user_id) VALUES ('2026-11-01', 'home', ARRAY['Wipers'], $1)",
  service_places: "INSERT INTO service_places (name, user_id) VALUES ('Sample Garage', $1)",
  odometer_readings: "INSERT INTO odometer_readings (reading_date, miles, user_id) VALUES ('2026-11-01', 1000, $1)",
  user_settings: "INSERT INTO user_settings (user_id, time_zone) VALUES ($1, 'America/Chicago')",
  regular_gifts: "INSERT INTO regular_gifts (given_on, for_month, amount, method, user_id) VALUES ('2026-11-01', '2026-11-01', 10, 'card', $1)",
  special_contributions: "INSERT INTO special_contributions (given_on, occasion, amount, method, user_id) VALUES ('2026-11-01', 'Sample', 5, 'card', $1)",
};

async function seed(personId: number) {
  for (const table of [...PERSON_TABLES].reverse()) await q(SEEDS[table], [personId]); // the list is in deleting order, so seed it backwards: a service before its documents
}
const count = async (table: string, personId: number) => (await q(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [personId])).rows[0].n as number;

describe.skipIf(!server)("erasing a person with a real Postgres (SET-08)", () => {
  beforeAll(async () => {
    await connectFreshAppDatabase(server!);
  });
  afterAll(disconnectAppDatabase);

  it("[AC-SET-08.5] every table that holds a person's data has a row in this test, so none can be missed by deletion", () => {
    expect(Object.keys(SEEDS).sort()).toEqual([...PERSON_TABLES].sort());
  });

  it("[AC-SET-08.5][AC-SET-09.9] erasing a person deletes their rows in every table, their invitations and the person, and nobody else's", async () => {
    const friend = await addTestPerson("friend@example.test");
    const other = await addTestPerson("other@example.test");
    await seed(friend);
    await seed(other);
    await q("INSERT INTO invites (email, expires_at, used_at) VALUES ('friend@example.test', now() + interval '1 day', now()), ('other@example.test', now() + interval '1 day', now())");
    for (const table of PERSON_TABLES) expect(await count(table, friend), table).toBe(1);

    const keys = await personDataRepository.eraseRows(friend);

    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(new RegExp(`^${friend}/`));
    for (const table of PERSON_TABLES) {
      expect(await count(table, friend), `${table} of the deleted person`).toBe(0);
      expect(await count(table, other), `${table} of the other person`).toBe(1);
    }
    expect((await q("SELECT id FROM users WHERE id = $1", [friend])).rows).toEqual([]);
    expect((await q("SELECT email FROM invites ORDER BY email")).rows).toEqual([{ email: "other@example.test" }]);
    expect((await q("SELECT id FROM users WHERE id = $1", [other])).rows).toHaveLength(1);
  });

  it("[AC-SET-08.5] if one step fails, nothing at all is deleted (all or nothing)", async () => {
    const friend = await addTestPerson("halfway@example.test");
    await seed(friend);
    // Pointing an audit record's admin at the person makes the last step (deleting the person) fail, after every table was already emptied.
    await q("INSERT INTO admin_audit (admin_id, action) VALUES ($1, 'invite')", [friend]);
    await expect(personDataRepository.eraseRows(friend)).rejects.toThrow();
    for (const table of PERSON_TABLES) expect(await count(table, friend), table).toBe(1);
    expect((await q("SELECT id FROM users WHERE id = $1", [friend])).rows).toHaveLength(1);
    await q("DELETE FROM admin_audit WHERE admin_id = $1", [friend]);
    await expect(personDataRepository.eraseRows(friend)).resolves.toBeDefined(); // and a second try, once the cause is gone, finishes it
    expect((await q("SELECT id FROM users WHERE id = $1", [friend])).rows).toEqual([]);
  });

  it("[AC-SET-08.5] knowing a person exists deletes nothing, and the keys list only that person's files", async () => {
    const friend = await addTestPerson("keys@example.test");
    const other = await addTestPerson("other.keys@example.test");
    await seed(friend);
    await seed(other);
    expect(await personDataRepository.exists(friend)).toBe(true);
    expect(await personDataRepository.exists(999_999)).toBe(false);
    expect((await userRepository.findById(friend))?.status).toBe("active");
    expect(await personDataRepository.documentKeys(friend)).toEqual([expect.stringMatching(new RegExp(`^${friend}/`))]);
  });

  it("[AC-SET-08.5][AC-SET-08.6] through the Admin route: the data and files go, the audit line stays without a pointer, and the other admin is refused", async () => {
    const issuer = await createTestIssuer();
    const ownerToken = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
    const owner = await testOwnerId(TEST_SETTINGS.OWNER_EMAIL);
    const store = fakeDocumentStore();
    const app = createApp({
      logger: createLogger(() => {}),
      checkDatabase: async () => true,
      odometer: createOdometerService(fakeRepo()),
      gifts: createGiftService(fakeGiftRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      people: peopleService,
      admin: createAdminService(userRepository, inviteRepository, auditRepository, createPersonDataService(personDataRepository, store)),
      keys: issuer.keys,
    });
    const post = (path: string, body: unknown) =>
      Promise.resolve(app.request(path, { method: "POST", headers: { "cf-access-jwt-assertion": ownerToken, "content-type": "application/json", [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE }, body: JSON.stringify(body) }, TEST_SETTINGS));
    const friend = await addTestPerson("route.friend@example.test");
    await seed(friend);
    const [key] = await personDataRepository.documentKeys(friend);
    store.files.set(key!, { bytes: new Uint8Array([1]), contentType: "application/pdf" });

    expect((await post(`/api/admin/people/${friend}/delete`, { email: "wrong@example.test" })).status).toBe(409);
    expect((await post(`/api/admin/people/${owner}/delete`, { email: TEST_SETTINGS.OWNER_EMAIL })).status).toBe(409);
    expect((await q("SELECT id FROM users WHERE id = $1", [owner])).rows).toHaveLength(1);

    expect((await post(`/api/admin/people/${friend}/delete`, { email: "route.friend@example.test" })).status).toBe(200);
    expect(store.files.size).toBe(0);
    for (const table of PERSON_TABLES) expect(await count(table, friend), table).toBe(0);
    expect((await q("SELECT id FROM users WHERE id = $1", [friend])).rows).toEqual([]);
    const line = (await auditRepository.recent(1))[0]!;
    expect([line.adminId, line.action, line.targetId]).toEqual([owner, "delete_data", null]); // kept as a record; the pointer to the deleted person is gone
  });

  it("[AC-SET-09.2][AC-SET-09.5][AC-SET-09.9] through Delete my data: a signed-in person's own rows, grocery list and files go, their session ends, and another person's data stays", async () => {
    const settings = { ...TEST_SETTINGS, ...TEST_GOOGLE_SETTINGS };
    const issuer = await createTestIssuer();
    const store = fakeDocumentStore();
    const app = createApp({
      logger: createLogger(() => {}),
      checkDatabase: async () => true,
      odometer: createOdometerService(fakeRepo()),
      gifts: createGiftService(fakeGiftRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      people: peopleService,
      signIn: signInService,
      account: createAccountService(userRepository, createPersonDataService(personDataRepository, store)),
      keys: issuer.keys,
    });
    await signInService.invite("self.delete@example.test");
    const me = (await signInService.admit("self.delete@example.test", undefined))!;
    const other = await addTestPerson("self.other@example.test");
    await seed(me.id);
    await seed(other);
    const [key] = await personDataRepository.documentKeys(me.id);
    store.files.set(key!, { bytes: new Uint8Array([1]), contentType: "application/pdf" });
    const cookie = `lt_session=${(await startSession(me.id, readGoogleConfig(settings)!.sessionKey)).split(";")[0]!.split("=").slice(1).join("=")}`;
    const post = (body: unknown) => Promise.resolve(app.request("/api/me/delete", { method: "POST", headers: { cookie, "content-type": "application/json", [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE }, body: JSON.stringify(body) }, settings));

    expect((await post({ email: "self.other@example.test" })).status).toBe(409); // another person's email: refused, nothing deleted
    expect(await count("grocery_items", me.id)).toBe(1);
    expect((await post({ email: "self.delete@example.test" })).status).toBe(200);
    expect(store.files.size).toBe(0);
    for (const table of PERSON_TABLES) {
      expect(await count(table, me.id), `${table} of the person who deleted`).toBe(0);
      expect(await count(table, other), `${table} of the other person`).toBe(1);
    }
    expect(await count("grocery_items", me.id)).toBe(0);
    expect((await q("SELECT id FROM users WHERE id = $1", [me.id])).rows).toEqual([]);
    expect((await q("SELECT count(*)::int AS n FROM invites WHERE email = 'self.delete@example.test'")).rows[0].n).toBe(0);
    expect((await signInService.admit("self.delete@example.test", undefined))).toBeUndefined(); // signing in again is a refusal
    expect((await post({ email: "self.delete@example.test" })).status).toBe(401); // the old cookie names no one
  });
});
