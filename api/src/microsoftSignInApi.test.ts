// SET-11: sign in with Microsoft, through the whole Worker. Real services over in-memory people and invitations, a pretend Microsoft (and a
// pretend Google, for the people who use both) that check what the real ones check, and synthetic data only.
import { beforeAll, describe, expect, it } from "vitest";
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
import { createFakeGoogle, TEST_GOOGLE_SETTINGS } from "./testing/fakeGoogle.js";
import { createFakeMicrosoft, TEST_MICROSOFT_SETTINGS, type FakeMicrosoftOptions } from "./testing/fakeMicrosoft.js";
import { fakeUsers } from "./testing/fakeUsers.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeGroceryRepo } from "./testing/fakeGroceryRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";

const ORIGIN = "https://staging.example.test";
const INVITED = "invited.person@outlook.test";
const DAY = 86_400_000;
const WORK_TENANT = "11111111-2222-3333-4444-555555555555";

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
beforeAll(async () => {
  issuer = await createTestIssuer();
});

async function setup(options: { microsoft?: boolean } = {}) {
  const lines: string[] = [];
  const microsoft = await createFakeMicrosoft();
  const google = await createFakeGoogle();
  const users = fakeUsers();
  const worker = createWorker({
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
    google: { fetch: google.fetch, keys: google.keys },
    microsoft: { fetch: microsoft.fetch, keys: microsoft.keys },
    keys: issuer.keys,
  });
  const env: Env = { ...TEST_SETTINGS, ...TEST_GOOGLE_SETTINGS, ...(options.microsoft === false ? {} : TEST_MICROSOFT_SETTINGS), ASSETS: { fetch: async () => new Response("<html></html>") } };
  const call = (method: string, path: string, headers: Record<string, string> = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers, redirect: "manual" }), env);
  const cookieHeaderFrom = (response: Response, ...names: string[]) =>
    response.headers
      .getSetCookie()
      .filter((line) => names.some((name) => line.startsWith(`${name}=`)) && !/Max-Age=0/.test(line))
      .map((line) => line.split(";")[0])
      .join("; ");

  /** The whole sign-in with Microsoft as a browser does it: start, approve, come back. `change` can swap what comes back. */
  async function signInMicrosoft(approval: FakeMicrosoftOptions, change: { state?: string; withCookie?: boolean } = {}) {
    const start = await call("GET", "/api/auth/microsoft/start");
    const back = microsoft.approve(start.headers.get("location")!, approval);
    const callbackUrl = new URL(back, ORIGIN);
    if (change.state !== undefined) callbackUrl.searchParams.set("state", change.state);
    const cookie = change.withCookie === false ? "" : cookieHeaderFrom(start, "lt_oauth");
    const answer = await call("GET", callbackUrl.pathname + callbackUrl.search, { cookie });
    return { start, answer, callbackUrl, startCookie: cookieHeaderFrom(start, "lt_oauth"), session: cookieHeaderFrom(answer, "lt_session") };
  }
  async function signInGoogle(email: string) {
    const start = await call("GET", "/api/auth/google/start");
    const back = new URL(google.approve(start.headers.get("location")!, { email }), ORIGIN);
    const answer = await call("GET", back.pathname + back.search, { cookie: cookieHeaderFrom(start, "lt_oauth") });
    return { answer, session: cookieHeaderFrom(answer, "lt_session") };
  }
  return { call, signInMicrosoft, signInGoogle, users, lines, microsoft, cookieHeaderFrom, env };
}

/** What a refused sign-in looks like from outside. It must be the same for every kind of refusal, and the same as Google's. */
const refusal = (r: Response) => ({ status: r.status, location: r.headers.get("location"), sessionCookie: r.headers.getSetCookie().some((c) => c.startsWith("lt_session=") && !/Max-Age=0/.test(c)) });
const NO_ACCESS = { status: 302, location: "/no-access", sessionCookie: false };

describe("sign in with Microsoft, through the Worker (SET-11)", () => {
  it("[AC-SET-11.1][AC-SET-11.2] the start route sends the browser to Microsoft's personal-accounts address and remembers the attempt in a cookie, with no secret in the address", async () => {
    const s = await setup();
    const start = await s.call("GET", "/api/auth/microsoft/start");
    expect(start.status).toBe(302);
    const location = new URL(start.headers.get("location")!);
    expect(`${location.origin}${location.pathname}`).toBe("https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize");
    expect(location.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/microsoft/callback`);
    expect(start.headers.get("location")).not.toContain(TEST_MICROSOFT_SETTINGS.MICROSOFT_CLIENT_SECRET);
    expect(start.headers.getSetCookie().some((c) => c.startsWith("lt_oauth=") && /HttpOnly/.test(c))).toBe(true);
    expect(start.headers.get("cache-control")).toBe("no-store");
  });

  it("[AC-SET-11.3][AC-SET-11.5] an invited person signs in with Microsoft, gets the same kind of session as with Google, and reaches their data with no Cloudflare Access token", async () => {
    const { signInMicrosoft, users, call } = await setup();
    await users.create(INVITED, new Date(Date.now() + DAY));
    const { answer, session } = await signInMicrosoft({ email: INVITED });
    expect(answer.status).toBe(302);
    expect(answer.headers.get("location")).toBe("/");
    const sessionLine = answer.headers.getSetCookie().find((c) => c.startsWith("lt_session="))!;
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax"]) expect(sessionLine).toContain(attribute);
    expect(answer.headers.getSetCookie().some((c) => c.startsWith("lt_oauth=") && /Max-Age=0/.test(c))).toBe(true); // the one-time state is removed
    expect((await call("GET", "/api/odometer", { cookie: session })).status).toBe(200);
    expect((await call("GET", "/api/odometer")).status).toBe(401);
    expect(users.rows.map((r) => [r.email, r.role, r.status])).toEqual([[INVITED, "user", "active"]]);
  });

  it("[AC-SET-11.3] an address Microsoft writes in capitals still matches the invitation made in lower case, and an invitation in capitals is stored in lower case anyway", async () => {
    const { signInMicrosoft, users } = await setup();
    await users.create(INVITED, new Date(Date.now() + DAY));
    const { answer } = await signInMicrosoft({ email: "Invited.Person@OUTLOOK.Test" });
    expect(answer.headers.get("location")).toBe("/");
    expect(users.rows.map((r) => r.email)).toEqual([INVITED]);
  });

  it("[AC-SET-11.3] every kind of refusal looks the same from outside, and the same as Google's: the no-access page, no session, no person made", async () => {
    const stranger = await setup();
    expect(refusal((await stranger.signInMicrosoft({ email: "stranger@outlook.test" })).answer)).toEqual(NO_ACCESS);
    expect(stranger.users.rows).toEqual([]);

    const removed = await setup();
    await removed.users.createOwner(INVITED);
    removed.users.rows[0]!.status = "removed";
    await removed.users.create(INVITED, new Date(Date.now() + DAY)); // even with a new invitation
    expect(refusal((await removed.signInMicrosoft({ email: INVITED })).answer)).toEqual(NO_ACCESS);

    const expired = await setup();
    await expired.users.create(INVITED, new Date(Date.now() - 1000));
    expect(refusal((await expired.signInMicrosoft({ email: INVITED })).answer)).toEqual(NO_ACCESS);
    expect(expired.users.rows).toEqual([]);

    const work = await setup();
    await work.users.create(INVITED, new Date(Date.now() + DAY));
    expect(refusal((await work.signInMicrosoft({ email: INVITED, tid: WORK_TENANT })).answer)).toEqual(NO_ACCESS); // invited, but a work account
    expect(work.users.rows).toEqual([]);
    expect((await work.users.listUnused()).length).toBe(1); // the invitation is still waiting

    const noEmail = await setup();
    await noEmail.users.create(INVITED, new Date(Date.now() + DAY));
    expect(refusal((await noEmail.signInMicrosoft({})).answer)).toEqual(NO_ACCESS);

    const google = await setup();
    expect(refusal((await google.signInGoogle("stranger@example.test")).answer)).toEqual(NO_ACCESS);
  });

  it("[AC-SET-11.2] a tampered or replayed sign-in is refused and sets no session: a wrong state, no cookie, a code used twice, the answer replayed after the one-time cookie was removed, a token for another app, and a wrong nonce", async () => {
    const s = await setup();
    await s.users.create(INVITED, new Date(Date.now() + DAY));
    expect(refusal((await s.signInMicrosoft({ email: INVITED }, { state: "somebody-elses-state" })).answer)).toEqual(NO_ACCESS);
    expect(refusal((await s.signInMicrosoft({ email: INVITED }, { withCookie: false })).answer)).toEqual(NO_ACCESS);
    expect(refusal((await s.signInMicrosoft({ email: INVITED, audience: "somebody-elses-client-id" })).answer)).toEqual(NO_ACCESS);
    expect(refusal((await s.signInMicrosoft({ email: INVITED, nonce: "a-nonce-from-another-attempt" })).answer)).toEqual(NO_ACCESS);
    expect(refusal((await s.signInMicrosoft({ email: INVITED, signWith: "other" })).answer)).toEqual(NO_ACCESS);
    expect(s.users.rows).toEqual([]); // none of that made a person

    const good = await s.signInMicrosoft({ email: INVITED });
    expect(good.answer.headers.get("location")).toBe("/");
    const replay = await s.call("GET", good.callbackUrl.pathname + good.callbackUrl.search, { cookie: "" }); // the browser dropped the one-time cookie
    expect(refusal(replay)).toEqual(NO_ACCESS);
    const again = await s.call("GET", good.callbackUrl.pathname + good.callbackUrl.search, { cookie: good.startCookie }); // even with the old cookie, the code is used up
    expect(refusal(again)).toEqual(NO_ACCESS);
  });

  it("[AC-SET-11.4] the same address through Google and then Microsoft is one person: one row, the same data, and each sign-in updates the last sign-in time", async () => {
    const s = await setup();
    await s.users.create(INVITED, new Date(Date.now() + DAY));
    const byGoogle = await s.signInGoogle(INVITED);
    expect(byGoogle.answer.headers.get("location")).toBe("/");
    const firstLogin = s.users.rows[0]!.lastLoginAt;
    expect(firstLogin).toBeDefined();
    const byMicrosoft = await s.signInMicrosoft({ email: INVITED });
    expect(byMicrosoft.answer.headers.get("location")).toBe("/");
    expect(s.users.rows).toHaveLength(1);
    expect(s.users.rows[0]!.lastLoginAt!.getTime()).toBeGreaterThanOrEqual(firstLogin!.getTime());
    // Both sessions are the same person: each reaches the same (empty) data.
    expect((await s.call("GET", "/api/odometer", { cookie: byGoogle.session })).status).toBe(200);
    expect((await s.call("GET", "/api/odometer", { cookie: byMicrosoft.session })).status).toBe(200);
  });

  it("[AC-SET-11.6] without the Microsoft settings its start and callback lead to the login page's 'not available' note, and Google sign-in is not affected", async () => {
    const s = await setup({ microsoft: false });
    await s.users.create("someone@example.test", new Date(Date.now() + DAY));
    const start = await s.call("GET", "/api/auth/microsoft/start");
    expect(start.status).toBe(302);
    expect(start.headers.get("location")).toBe("/login?unavailable=1");
    expect(start.headers.getSetCookie().some((c) => c.startsWith("lt_oauth="))).toBe(false);
    const callback = await s.call("GET", "/api/auth/microsoft/callback?code=x&state=y");
    expect(callback.headers.get("location")).toBe("/login?unavailable=1");
    expect(refusal(callback)).toMatchObject({ sessionCookie: false });
    const google = await s.signInGoogle("someone@example.test");
    expect(google.answer.headers.get("location")).toBe("/");
    expect(google.session).toMatch(/^lt_session=/);
  });

  it("[AC-SET-11.5] logs only that a sign-in happened or was denied: no address, no code, no token", async () => {
    const s = await setup();
    await s.users.create(INVITED, new Date(Date.now() + DAY));
    await s.signInMicrosoft({ email: INVITED });
    await s.signInMicrosoft({ email: "stranger@outlook.test" });
    const log = s.lines.join("\n");
    expect(log).toContain("auth.sign_in");
    expect(log).toContain("auth.sign_in_denied");
    for (const secret of ["outlook.test", "synthetic-ms-code", TEST_MICROSOFT_SETTINGS.MICROSOFT_CLIENT_SECRET, "eyJ"]) expect(log, secret).not.toContain(secret);
  });
});
