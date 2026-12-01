// SET-07 end to end with a real Postgres: the sign-in routes, the session guard, the real people and invitation SQL, and one real data
// route (the odometer) to show each person sees only their own rows. Google is the fake from src/testing/fakeGoogle.ts. Synthetic data only.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createApp } from "./app.js";
import { odometerRepository } from "./repositories/odometerRepository.js";
import { connectFreshAppDatabase, disconnectAppDatabase } from "./repositories/odometerTestDatabase.js";
import { testQuery as q } from "./repositories/personTestDatabase.js";
import { SeedRefusal, withStagingAdminConnection } from "./repositories/adminConnection.js";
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
import { createFakeGoogle, TEST_GOOGLE_SETTINGS } from "./testing/fakeGoogle.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeGroceryRepo } from "./testing/fakeGroceryRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";

const server = inject("postgres");
const ORIGIN = "https://staging.example.test";
const SETTINGS = { ...TEST_SETTINGS, ...TEST_GOOGLE_SETTINGS };
const OWNER = TEST_SETTINGS.OWNER_EMAIL;
const FRIEND = "friend@example.test";

describe.skipIf(!server)("sign in with Google, with a real Postgres (SET-07)", () => {
  let request: (method: string, path: string, headers?: Record<string, string>, body?: unknown) => Promise<Response>;
  let signIn: (email: string) => Promise<{ answer: Response; session: string }>;

  beforeAll(async () => {
    await connectFreshAppDatabase(server!);
    const issuer = await createTestIssuer();
    const google = await createFakeGoogle();
    const app = createApp({
      logger: createLogger(() => {}),
      checkDatabase: async () => true,
      odometer: createOdometerService(odometerRepository, { now: () => new Date("2026-11-13T12:00:00Z") }),
      gifts: createGiftService(fakeGiftRepo()),
      workouts: createWorkoutService(fakeWorkoutRepo()),
      weight: createWeightService(fakeWeightRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      groceries: createGroceryService(fakeGroceryRepo()),
      people: peopleService,
      signIn: signInService,
      google: { fetch: google.fetch, keys: google.keys },
      keys: issuer.keys,
    });
    request = (method, path, headers = {}, body) =>
      Promise.resolve(app.request(path, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(method !== "GET" ? { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }, SETTINGS));
    const cookieOf = (response: Response, name: string) =>
      response.headers.getSetCookie().filter((line) => line.startsWith(`${name}=`) && !/Max-Age=0/.test(line)).map((line) => line.split(";")[0]!).join("; ");
    signIn = async (email) => {
      const start = await request("GET", `${ORIGIN}/api/auth/google/start`);
      const back = new URL(google.approve(start.headers.get("location")!, { email }), ORIGIN);
      const answer = await request("GET", `${ORIGIN}${back.pathname}${back.search}`, { cookie: cookieOf(start, "lt_oauth") });
      return { answer, session: cookieOf(answer, "lt_session") };
    };
  });
  afterAll(disconnectAppDatabase);

  it("[AC-SET-07.2][AC-SET-07.4] the owner's first sign-in makes the admin row and records the login; a stranger gets nothing and no row", async () => {
    const stranger = await signIn("stranger@example.test");
    expect(stranger.answer.headers.get("location")).toBe("/no-access");
    expect(stranger.session).toBe("");
    expect((await q("SELECT count(*)::int AS n FROM users")).rows[0].n).toBe(0);

    const owner = await signIn(OWNER);
    expect(owner.answer.headers.get("location")).toBe("/");
    expect((await q("SELECT email, role, last_login_at IS NOT NULL AS signed_in FROM users")).rows).toEqual([{ email: OWNER, role: "admin", signed_in: true }]);
  });

  it("[AC-SET-07.2][AC-SET-07.9] an invited person signs in once as an ordinary user, and each person sees only their own readings", async () => {
    await signInService.invite(FRIEND);
    const friend = await signIn(FRIEND);
    expect(friend.answer.headers.get("location")).toBe("/");
    expect((await q("SELECT role FROM users WHERE email = $1", [FRIEND])).rows).toEqual([{ role: "user" }]);
    expect((await q("SELECT used_at IS NOT NULL AS used FROM invites WHERE email = $1", [FRIEND])).rows).toEqual([{ used: true }]);

    const owner = await signIn(OWNER);
    const saved = await request("POST", `${ORIGIN}/api/odometer`, { cookie: friend.session }, { miles: 12_345 });
    expect(saved.status).toBe(201);
    expect(((await (await request("GET", `${ORIGIN}/api/odometer?all=1`, { cookie: friend.session })).json()) as { readings: unknown[] }).readings).toHaveLength(1);
    expect(((await (await request("GET", `${ORIGIN}/api/odometer?all=1`, { cookie: owner.session })).json()) as { readings: unknown[] }).readings).toHaveLength(0);
  });

  it("[AC-SET-07.5] removing a person blocks their very next request, read from the real row", async () => {
    const friend = await signIn(FRIEND);
    expect((await request("GET", `${ORIGIN}/api/odometer`, { cookie: friend.session })).status).toBe(200);
    await q("UPDATE users SET status = 'removed' WHERE email = $1", [FRIEND]);
    expect((await request("GET", `${ORIGIN}/api/odometer`, { cookie: friend.session })).status).toBe(401);
    expect((await signIn(FRIEND)).answer.headers.get("location")).toBe("/no-access"); // and they cannot sign back in
  });

  it("[AC-SET-07.3] a request with no session and no Access token gets a 401, and sign out clears the cookie", async () => {
    expect((await request("GET", `${ORIGIN}/api/odometer`)).status).toBe(401);
    const owner = await signIn(OWNER);
    const out = await request("POST", `${ORIGIN}/api/auth/signout`, { cookie: owner.session });
    expect(out.status).toBe(204);
    expect(out.headers.getSetCookie().join("\n")).toContain("Max-Age=0");
  });

  it("[AC-SET-07.9] the invite script's connection helper refuses any database that is not named lt_staging, saying so in plain words", async () => {
    await expect(withStagingAdminConnection("postgres://someone@127.0.0.1:5432/lt_production", async () => "ran")).rejects.toThrow(SeedRefusal);
    await expect(withStagingAdminConnection("not a url", async () => "ran")).rejects.toThrow(/valid connection address/);
  });
});
