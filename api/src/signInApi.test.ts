// SET-07: sign in with Google, through the whole Worker. Real services over in-memory people and invitations, a fake Google that checks
// what Google checks (src/testing/fakeGoogle.ts), and synthetic data only. The routes, the cookies and the guard are the real ones.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { createWorker, type Env } from "./worker.js";
import { createGiftService } from "./services/giftService.js";
import { createGroceryService } from "./services/groceryService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createPeopleService } from "./services/peopleService.js";
import { createSignInService } from "./services/signInService.js";
import { createWeightService } from "./services/weightService.js";
import { createWorkoutService } from "./services/workoutService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { createFakeGoogle, TEST_GOOGLE_SETTINGS, type FakeSignInOptions } from "./testing/fakeGoogle.js";
import { fakeUsers } from "./testing/fakeUsers.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";
import { fakeGroceryRepo } from "./testing/fakeGroceryRepository.js";

const ORIGIN = "https://staging.example.test";
const OWNER = TEST_SETTINGS.OWNER_EMAIL;
const INVITED = "invited.person@example.test";

afterEach(() => vi.unstubAllGlobals());

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
beforeAll(async () => {
  issuer = await createTestIssuer();
});

async function setup(options: { google?: boolean; globalFetch?: boolean } = {}) {
  const lines: string[] = [];
  const google = await createFakeGoogle();
  const users = fakeUsers();
  const deps = {
    logger: createLogger((_level: string, line: string) => lines.push(line)),
    checkDatabase: async () => true,
    odometer: createOdometerService(fakeRepo()),
    gifts: createGiftService(fakeGiftRepo()),
    workouts: createWorkoutService(fakeWorkoutRepo()),
    weight: createWeightService(fakeWeightRepo()),
    maintenance: createMaintenanceService(fakeMaintenanceRepo()),
    groceries: createGroceryService(fakeGroceryRepo()),
    people: createPeopleService(users),
    signIn: createSignInService(users, users),
    // With `globalFetch` the app is left to use the real global fetch, which the test replaces with one that refuses to be called as a method.
    google: options.globalFetch ? { keys: google.keys } : { fetch: google.fetch, keys: google.keys },
    keys: issuer.keys,
  };
  const worker = createWorker(deps);
  // Google sign-in is configured on the Worker. Cloudflare Access settings stay (they are the gate until the cutover).
  const env: Env = { ...TEST_SETTINGS, ...(options.google === false ? {} : TEST_GOOGLE_SETTINGS), ASSETS: { fetch: async () => new Response("<html></html>") } };
  const call = (method: string, path: string, headers: Record<string, string> = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers, redirect: "manual" }), env);
  const cookiesOf = (response: Response) => response.headers.getSetCookie();
  const cookieHeaderFrom = (response: Response, ...names: string[]) =>
    cookiesOf(response)
      .filter((line) => names.some((name) => line.startsWith(`${name}=`)) && !/Max-Age=0/.test(line))
      .map((line) => line.split(";")[0])
      .join("; ");

  /** The whole sign-in as a browser does it: start, approve at Google, come back. Returns the callback's answer. */
  async function signIn(approval: FakeSignInOptions, change: { state?: string } = {}) {
    const start = await call("GET", "/api/auth/google/start");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const back = google.approve(start.headers.get("location")!, approval);
    const callbackUrl = new URL(back, ORIGIN);
    if (change.state !== undefined) callbackUrl.searchParams.set("state", change.state);
    const answer = await call("GET", callbackUrl.pathname + callbackUrl.search, { cookie: cookieHeaderFrom(start, "lt_oauth") });
    return { start, state, answer, session: cookieHeaderFrom(answer, "lt_session") };
  }
  if (options.globalFetch) {
    // The Workers runtime throws "Illegal invocation" when the global fetch is called as `object.fetch(...)`. Node does not, so make it do the same.
    vi.stubGlobal("fetch", function (this: unknown, ...args: Parameters<typeof fetch>) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return google.fetch(...args);
    });
  }
  return { call, signIn, users, lines, google, cookiesOf, cookieHeaderFrom, env };
}

/** What a refused sign-in looks like from outside. The same for every kind of refusal. */
const refusal = (r: Response) => ({ status: r.status, location: r.headers.get("location"), sessionCookie: r.headers.getSetCookie().some((c) => c.startsWith("lt_session=") && !/Max-Age=0/.test(c)) });

describe("sign in with Google, through the Worker (SET-07)", () => {
  it("[AC-SET-07.1] the start route sends the browser to Google and remembers the attempt in a cookie, with no secret in the address", async () => {
    const { call, cookiesOf } = await setup();
    const response = await call("GET", "/api/auth/google/start");
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!);
    expect(location.origin).toBe("https://accounts.google.com");
    expect(location.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/google/callback`);
    expect(response.headers.get("location")).not.toContain(TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_SECRET);
    expect(cookiesOf(response).some((c) => c.startsWith("lt_oauth=") && /HttpOnly/.test(c))).toBe(true);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("[AC-SET-07.1] an invited person signs in, gets a session cookie, and is taken to the app", async () => {
    const { signIn, users } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { answer, session } = await signIn({ email: INVITED });
    expect(answer.status).toBe(302);
    expect(answer.headers.get("location")).toBe("/");
    const sessionLine = answer.headers.getSetCookie().find((c) => c.startsWith("lt_session="))!;
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax"]) expect(sessionLine).toContain(attribute);
    expect(session).toMatch(/^lt_session=/);
    expect(answer.headers.getSetCookie().some((c) => c.startsWith("lt_oauth=") && /Max-Age=0/.test(c))).toBe(true); // the one-time state is removed
  });

  it("[AC-SET-07.1] signing in works with the real global fetch, which the Workers runtime refuses if it is called as a method of another object", async () => {
    const { signIn, users } = await setup({ globalFetch: true });
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { answer, session } = await signIn({ email: INVITED });
    expect(answer.headers.get("location")).toBe("/"); // not "/login?unavailable=1", which is where a refused fetch ends up
    expect(session).toMatch(/^lt_session=/);
  });

  it("[AC-SET-07.5] the session is all a request needs: it reaches the person's data with no Cloudflare Access token, and nothing does without it", async () => {
    const { signIn, users, call } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { session } = await signIn({ email: INVITED });
    const withSession = await call("GET", "/api/odometer", { cookie: session });
    expect(withSession.status).toBe(200);
    const without = await call("GET", "/api/odometer");
    expect(without.status).toBe(401);
    expect(await without.json()).toEqual({ error: "unauthorized" });
  });

  it("[AC-SET-07.2] a verified email with no person and no invite gets nothing: sent to the no-access page, no session, no person made", async () => {
    const { signIn, users } = await setup();
    const { answer } = await signIn({ email: "stranger@example.test" });
    expect(refusal(answer)).toEqual({ status: 302, location: "/no-access", sessionCookie: false });
    expect(users.rows).toEqual([]);
  });

  it("[AC-SET-07.2] every kind of refusal gives the same answer, so it never says whether an email has an account", async () => {
    const known = await setup();
    await known.signIn({ email: INVITED }); // not invited: refused
    const a = refusal((await known.signIn({ email: INVITED })).answer);

    const removed = await setup();
    await removed.users.createOwner(INVITED);
    removed.users.rows[0]!.status = "removed";
    await removed.users.create(INVITED, new Date(Date.now() + 86_400_000)); // even with a new invite
    const b = refusal((await removed.signIn({ email: INVITED })).answer);

    const unverified = await setup();
    await unverified.users.create(INVITED, new Date(Date.now() + 86_400_000));
    const c = refusal((await unverified.signIn({ email: INVITED, emailVerified: false })).answer);

    const expired = await setup();
    await expired.users.create(INVITED, new Date(Date.now() - 1000));
    const d = refusal((await expired.signIn({ email: INVITED })).answer);

    const wrongState = await setup();
    await wrongState.users.create(INVITED, new Date(Date.now() + 86_400_000));
    const e = refusal((await wrongState.signIn({ email: INVITED }, { state: "not-the-state" })).answer);

    expect([b, c, d, e]).toEqual([a, a, a, a]);
    expect(a).toEqual({ status: 302, location: "/no-access", sessionCookie: false });
  });

  it("[AC-SET-07.2] an invite works once: the same email can sign in again as a person, and a used invite makes no second person", async () => {
    const { signIn, users } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    expect((await signIn({ email: INVITED })).answer.headers.get("location")).toBe("/");
    expect((await signIn({ email: INVITED })).answer.headers.get("location")).toBe("/"); // now a person, no invite needed
    expect(users.rows).toHaveLength(1);
    expect(users.invites[0]!.usedAt).toBeInstanceOf(Date);
  });

  it("[AC-SET-07.4] the role comes only from the person's row: the owner's first sign-in makes an admin, an invited person is an ordinary user", async () => {
    const { signIn, users } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    await signIn({ email: INVITED });
    await signIn({ email: OWNER.toUpperCase() });
    expect(users.rows.map((r) => [r.email, r.role])).toEqual([
      [INVITED, "user"],
      [OWNER, "admin"],
    ]);
  });

  it("[AC-SET-07.4] each sign-in records the last login time", async () => {
    const { signIn, users } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    expect(users.rows).toEqual([]);
    await signIn({ email: INVITED });
    expect(users.rows[0]!.lastLoginAt).toBeInstanceOf(Date);
  });

  it("[AC-SET-07.5] removing a person's access blocks their very next request with a 401", async () => {
    const { signIn, users, call } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { session } = await signIn({ email: INVITED });
    expect((await call("GET", "/api/odometer", { cookie: session })).status).toBe(200);
    users.rows[0]!.status = "removed";
    const next = await call("GET", "/api/odometer", { cookie: session });
    expect(next.status).toBe(401);
    expect(await next.json()).toEqual({ error: "unauthorized" });
  });

  it("[AC-SET-07.5] a session for a person who no longer exists is refused", async () => {
    const { signIn, users, call } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { session } = await signIn({ email: INVITED });
    users.rows.length = 0;
    expect((await call("GET", "/api/odometer", { cookie: session })).status).toBe(401);
  });

  it("[AC-SET-07.3] a forged, changed or empty session cookie is no session: the request is refused like any signed-out one", async () => {
    const { signIn, users, call } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { session } = await signIn({ email: INVITED });
    const value = session.replace("lt_session=", "");
    const [body, signature] = value.split(".") as [string, string];
    const cookies = [
      "lt_session=",
      "lt_session=1.2",
      // The FIRST character of the signature carries six whole bits, so changing it always changes the decoded bytes. (The last character carries
      // only some of its bits, and changing it can leave the bytes the same: that made this test fail by chance about one run in sixteen.)
      `lt_session=${body}.${signature.replace(/^./, signature.startsWith("A") ? "B" : "A")}`,
      `lt_session=${body}.${signature.slice(0, -4)}`, // a signature that is cut short
      `lt_session=${body}.${signature.replace(/./g, (ch) => (ch === "A" ? "B" : "A"))}`, // every character changed
      `lt_session=${Buffer.from(JSON.stringify({ u: 1, e: 99_999_999_999 })).toString("base64url")}.${signature}`,
    ];
    for (const cookie of cookies) expect((await call("GET", "/api/odometer", { cookie })).status, cookie).toBe(401);
  });

  it("[AC-SET-07.3] writes are protected against cross-site requests: a signed-in write without the custom header is refused", async () => {
    const { signIn, users, call } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { session } = await signIn({ email: INVITED });
    const noHeader = await call("POST", "/api/odometer", { cookie: session, "content-type": "application/json" });
    expect(noHeader.status).toBe(403);
    const signOutWithout = await call("POST", "/api/auth/signout", { cookie: session });
    expect(signOutWithout.status).toBe(403);
  });

  it("[AC-SET-07.3] sign out ends the session: the cookie is removed in the browser", async () => {
    const { signIn, users, call } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { session } = await signIn({ email: INVITED });
    const out = await call("POST", "/api/auth/signout", { cookie: session, [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE });
    expect(out.status).toBe(204);
    const line = out.headers.getSetCookie().find((c) => c.startsWith("lt_session="))!;
    expect(line).toContain("Max-Age=0");
    expect((await call("GET", "/api/odometer")).status).toBe(401); // the browser no longer sends the cookie
  });

  it("[AC-SET-07.7] with Cloudflare Access in front, a signed-in person who is not the owner still gets in on their session; the Access token is only the outer layer", async () => {
    const { signIn, users, call } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { session } = await signIn({ email: INVITED });
    const accessToken = await issuer.sign(INVITED); // Access lets this person through its door, but they are not the owner
    expect((await call("GET", "/api/odometer", { cookie: session, "cf-access-jwt-assertion": accessToken })).status).toBe(200);
    expect((await call("GET", "/api/odometer", { "cf-access-jwt-assertion": accessToken })).status).toBe(403); // the old path still says owner only
  });

  it("[AC-SET-07.7] the Access path is unchanged: the owner's Access token still works with no session, and the smoke-test identity still can only read", async () => {
    const { call } = await setup();
    const owner = await issuer.sign(OWNER);
    expect((await call("GET", "/api/odometer", { "cf-access-jwt-assertion": owner })).status).toBe(200);
    const smoke = await issuer.sign(null, { commonName: "smoke-client" });
    const smokeSettings = { ...TEST_SETTINGS, SMOKE_CLIENT_ID: "smoke-client" };
    const worker = createWorker({ logger: createLogger(() => {}), checkDatabase: async () => true, odometer: createOdometerService(fakeRepo()), gifts: createGiftService(fakeGiftRepo()), workouts: createWorkoutService(fakeWorkoutRepo()), weight: createWeightService(fakeWeightRepo()), maintenance: createMaintenanceService(fakeMaintenanceRepo()), people: createPeopleService(fakeUsers()), keys: issuer.keys });
    const env: Env = { ...smokeSettings, ASSETS: { fetch: async () => new Response("") } };
    expect((await worker.fetch(new Request(`${ORIGIN}/api/odometer`, { headers: { "cf-access-jwt-assertion": smoke } }), env)).status).toBe(200);
    expect((await worker.fetch(new Request(`${ORIGIN}/api/odometer`, { method: "POST", headers: { "cf-access-jwt-assertion": smoke, [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } }), env)).status).toBe(403);
  });

  it("[AC-SET-07.1] when Google sign-in is not configured on the Worker, the start route says sign-in is not available and nobody gets a session", async () => {
    const { call, lines } = await setup({ google: false });
    const start = await call("GET", "/api/auth/google/start");
    expect(start.status).toBe(503);
    expect(await start.json()).toEqual({ error: "unavailable", part: "signIn" });
    const callback = await call("GET", "/api/auth/google/callback?code=x&state=y");
    expect(callback.headers.get("location")).toBe("/login?unavailable=1");
    expect(lines.some((l) => l.includes('"part":"signIn"'))).toBe(true);
  });

  it("[AC-SET-07.1] when Google cannot be reached, the person is told sign-in is not available, not that they have no access", async () => {
    const { signIn, users, google } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    google.setDown(true);
    const { answer } = await signIn({ email: INVITED });
    expect(refusal(answer)).toEqual({ status: 302, location: "/login?unavailable=1", sessionCookie: false });
  });

  it("[AC-SET-07.6] nothing about a sign-in reaches the log but the outcome: no email, code, token, session or secret", async () => {
    const { signIn, users, lines } = await setup();
    await users.create(INVITED, new Date(Date.now() + 86_400_000));
    const { session } = await signIn({ email: INVITED });
    await signIn({ email: "stranger@example.test" });
    const log = lines.join("\n");
    expect(log).toContain("auth.sign_in");
    expect(log).toContain("auth.sign_in_denied");
    for (const secret of [INVITED, "stranger@example.test", "synthetic-code", TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_SECRET, TEST_GOOGLE_SETTINGS.SESSION_KEY, session.replace("lt_session=", ""), "id_token"]) {
      expect(log, secret).not.toContain(secret);
    }
  });
});

describe("the public surface (SET-07, SET-10)", () => {
  it("[AC-SET-07.5][AC-SET-11.3] besides the health check, the only routes open to a signed-out visitor are the sign-in routes (Google and Microsoft) and sign-out, and every other route refuses with a 401", async () => {
    const users = fakeUsers();
    const app = createApp({
      logger: createLogger(() => {}),
      checkDatabase: async () => true,
      odometer: createOdometerService(fakeRepo()),
      gifts: createGiftService(fakeGiftRepo()),
      workouts: createWorkoutService(fakeWorkoutRepo()),
      weight: createWeightService(fakeWeightRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      groceries: createGroceryService(fakeGroceryRepo()),
      people: createPeopleService(users),
      signIn: createSignInService(users, users),
      keys: issuer.keys,
    });
    const routes = app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`);
    const open = routes.filter((r) => r.includes("/api/auth/") || r.includes("/api/health"));
    expect(open.filter((r) => r.includes("/api/auth/")).sort()).toEqual(["GET /api/auth/google/callback", "GET /api/auth/google/start", "GET /api/auth/microsoft/callback", "GET /api/auth/microsoft/start", "POST /api/auth/signout"]);
    const closed = routes.filter((r) => !open.includes(r));
    expect(closed.length).toBeGreaterThan(30);
    for (const route of closed) {
      const [method, path] = route.split(" ") as [string, string];
      const response = await app.request(path.replace(/:[A-Za-z]+/g, "1"), { method, headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } }, TEST_SETTINGS);
      expect(response.status, route).toBe(401);
    }
  });
});
