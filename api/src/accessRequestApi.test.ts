// SET-05: asking for access, and the admin's answers, through the whole API with in-memory repositories. Synthetic data only.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createAccessRequestService } from "./services/accessRequestService.js";
import { createAdminService } from "./services/adminService.js";
import { createGiftService } from "./services/giftService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createWeightService } from "./services/weightService.js";
import { createWorkoutService } from "./services/workoutService.js";
import { createPeopleService } from "./services/peopleService.js";
import { createPersonDataService } from "./services/personDataService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { fakeAccessRequests } from "./testing/fakeAccessRequests.js";
import { fakeDocumentStore } from "./testing/fakeDocuments.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { fakePersonData } from "./testing/fakePersonData.js";
import { fakeUsers } from "./testing/fakeUsers.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";

const OPEN = { ...TEST_SETTINGS, TURNSTILE_SECRET: "test-secret", TURNSTILE_SITE_KEY: "test-site-key", RESEND_API_KEY: "test-resend" };
let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
let ownerToken: string;
beforeAll(async () => {
  issuer = await createTestIssuer();
  ownerToken = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
});

function setup(options: { botOk?: boolean; emailOk?: boolean } = {}) {
  const now = new Date("2026-12-02T12:00:00Z");
  let clock = now;
  const lines: string[] = [];
  const sent: { url: string; body: string }[] = [];
  const users = fakeUsers(() => clock);
  const requests = fakeAccessRequests(() => clock);
  const fetchFake = async (url: string, init?: RequestInit) => {
    sent.push({ url, body: String(init?.body ?? "") });
    if (url.includes("siteverify")) return new Response(JSON.stringify({ success: options.botOk !== false }));
    if (options.emailOk === false) throw new Error("down");
    return new Response("{}", { status: 200 });
  };
  const service = createAccessRequestService(requests, users, users, users, { now: () => clock, fetch: fetchFake });
  const personData = createPersonDataService(fakePersonData(users), fakeDocumentStore());
  const app = createApp({
    logger: createLogger((_level: string, line: string) => lines.push(line)),
    checkDatabase: async () => true,
    odometer: createOdometerService(fakeRepo()),
    gifts: createGiftService(fakeGiftRepo()),
    workouts: createWorkoutService(fakeWorkoutRepo()),
    weight: createWeightService(fakeWeightRepo()),
    maintenance: createMaintenanceService(fakeMaintenanceRepo()),
    people: createPeopleService(users),
    admin: createAdminService(users, users, users, personData, { now: () => clock }),
    accessRequests: service,
    keys: issuer.keys,
  });
  const publicCall = (path: string, body?: unknown, settings: Record<string, string> = OPEN, method = body === undefined ? "GET" : "POST", guard = true) => {
    const headers: Record<string, string> = guard ? { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } : {};
    if (body !== undefined) headers["content-type"] = "application/json";
    return Promise.resolve(app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, settings));
  };
  const admin = (path: string, method = "GET") => Promise.resolve(app.request(path, { method, headers: { "cf-access-jwt-assertion": ownerToken, [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } }, OPEN));
  return { publicCall, admin, users, requests, sent, lines, advance: (days: number) => (clock = new Date(clock.getTime() + days * 86_400_000)) };
}
const ask = (email = "visitor@example.test", extra: Record<string, unknown> = {}) => ({ email, message: "Hello", token: "good", ...extra });

describe("asking for access (SET-05)", () => {
  it("[AC-SET-05.2] stores only an email and a message of up to 200 characters", async () => {
    const { publicCall, requests } = setup();
    expect((await publicCall("/api/access-requests", ask(" Visitor@Example.test "))).status).toBe(202);
    expect(requests.rows).toHaveLength(1);
    expect(Object.keys(requests.rows[0]!).sort()).toEqual(["createdAt", "email", "id", "message"]);
    expect(requests.rows[0]!.email).toBe("visitor@example.test");
    expect((await publicCall("/api/access-requests", ask("long@example.test", { message: "x".repeat(201) }))).status).toBe(400);
    expect((await publicCall("/api/access-requests", ask("bad"))).status).toBe(400);
    expect((await publicCall("/api/access-requests", ask("ok@example.test", { message: "x".repeat(200) }))).status).toBe(202);
  });

  it("[AC-SET-05.3] gives the same answer for a new email, a repeated one, and one that already has access", async () => {
    const { publicCall, users, requests } = setup();
    await users.createOwner("member@example.test");
    const answers = [];
    for (const email of ["new@example.test", "new@example.test", "member@example.test"]) {
      const response = await publicCall("/api/access-requests", ask(email));
      answers.push([response.status, await response.text()]);
    }
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    expect(requests.rows.map((r) => r.email)).toEqual(["new@example.test"]); // nothing stored for the person who has access
    expect((await publicCall("/api/access-requests", ask(TEST_SETTINGS.OWNER_EMAIL!))).status).toBe(202); // nor for the owner, whose row may not exist yet
    expect(requests.rows).toHaveLength(1);
  });

  it("[AC-SET-05.4] merges the same email into one request and emails the owner once", async () => {
    const { publicCall, requests, sent } = setup();
    await publicCall("/api/access-requests", ask("same@example.test", { message: "first" }));
    await publicCall("/api/access-requests", ask("same@example.test", { message: "second" }));
    expect(requests.rows).toHaveLength(1);
    expect(requests.rows[0]!.message).toBe("second");
    expect(sent.filter((s) => s.url.includes("resend"))).toHaveLength(1);
  });

  it("[AC-SET-05.4] refuses without a passing bot check and stores nothing", async () => {
    const { publicCall, requests } = setup({ botOk: false });
    expect((await publicCall("/api/access-requests", ask())).status).toBe(400);
    expect((await publicCall("/api/access-requests", ask("a@example.test", { token: "" }))).status).toBe(400);
    expect(requests.rows).toHaveLength(0);
  });

  it("[AC-SET-05.4] stops at 50 waiting requests, says so, and stores nothing more", async () => {
    const { publicCall, requests } = setup();
    for (let i = 0; i < 50; i++) expect((await publicCall("/api/access-requests", ask(`p${i}@example.test`))).status).toBe(202);
    const full = await publicCall("/api/access-requests", ask("extra@example.test"));
    expect(full.status).toBe(429);
    expect(await full.json()).toEqual({ error: "full" });
    expect(requests.rows).toHaveLength(50);
    expect((await publicCall("/api/access-requests", ask("p3@example.test", { message: "update" }))).status).toBe(202); // a repeat still merges
  });

  it("[AC-SET-05.9] says it is not available, and stores nothing, when the bot check is not set up", async () => {
    const { publicCall, requests } = setup();
    const closed = { ...TEST_SETTINGS };
    expect(await (await publicCall("/api/access-requests/form", undefined, closed)).json()).toEqual({ available: false, siteKey: null });
    expect((await publicCall("/api/access-requests", ask(), closed)).status).toBe(503);
    expect(requests.rows).toHaveLength(0);
    expect(await (await publicCall("/api/access-requests/form")).json()).toEqual({ available: true, siteKey: "test-site-key" });
  });

  it("[AC-SET-05.9] keeps the request when the email to the owner fails", async () => {
    const { publicCall, requests } = setup({ emailOk: false });
    expect((await publicCall("/api/access-requests", ask())).status).toBe(202);
    expect(requests.rows).toHaveLength(1);
  });

  it("[AC-SET-05.7] emails only the owner, with no request text, and logs no address or message", async () => {
    const { publicCall, sent, lines } = setup();
    await publicCall("/api/access-requests", ask("private.person@example.test", { message: "secret words" }));
    const mail = sent.find((s) => s.url.includes("resend"))!;
    expect(JSON.parse(mail.body).to).toEqual([TEST_SETTINGS.OWNER_EMAIL]);
    expect(mail.body).not.toContain("private.person");
    expect(mail.body).not.toContain("secret words");
    const log = lines.join("\n");
    expect(log).not.toContain("private.person");
    expect(log).not.toContain("secret words");
    expect(log).not.toContain("good");
  });

  it("[AC-SET-05.5] needs the custom header for the write, like every other write", async () => {
    const { publicCall, requests } = setup();
    expect((await publicCall("/api/access-requests", ask(), OPEN, "POST", false)).status).toBe(403);
    expect(requests.rows).toHaveLength(0);
  });

  it("[AC-SET-05.5][AC-SET-10.5] leaves every other route closed to a signed-out visitor", async () => {
    const { publicCall } = setup();
    for (const [method, path] of [["GET", "/api/odometer"], ["GET", "/api/admin/people"], ["GET", "/api/admin/requests"], ["POST", "/api/admin/requests/1/approve"], ["POST", "/api/admin/requests/1/decline"], ["GET", "/api/me"], ["POST", "/api/me/delete"], ["GET", "/api/gifts"], ["GET", "/api/access-requests/other"]]) {
      const response = await publicCall(path!, method === "POST" ? {} : undefined, OPEN, method);
      expect(response.status, `${method} ${path}`).toBeGreaterThanOrEqual(401);
      expect([401, 404], `${method} ${path}`).toContain(response.status);
    }
  });
});

describe("the admin's answers (SET-05)", () => {
  it("[AC-SET-05.6] lists waiting requests, approves one into an invitation, and declines another", async () => {
    const { publicCall, admin, requests, users } = setup();
    await publicCall("/api/access-requests", ask("one@example.test", { message: "please" }));
    await publicCall("/api/access-requests", ask("two@example.test"));
    const listed = await (await admin("/api/admin/requests")).json() as { requests: { id: number; email: string; message: string }[] };
    expect(listed.requests.map((r) => r.email)).toEqual(["two@example.test", "one@example.test"]);
    const one = listed.requests.find((r) => r.email === "one@example.test")!;
    expect((await admin(`/api/admin/requests/${one.id}/approve`, "POST")).status).toBe(200);
    expect(users.invites.map((i) => i.email)).toEqual(["one@example.test"]);
    const two = listed.requests.find((r) => r.email === "two@example.test")!;
    expect((await admin(`/api/admin/requests/${two.id}/decline`, "POST")).status).toBe(200);
    expect(requests.rows).toHaveLength(0);
    expect(users.invites).toHaveLength(1); // declining makes no invitation
    expect(users.audit.map((a) => a.action)).toEqual(["invite", "decline_request"]);
    expect(users.audit.every((a) => a.targetId === null)).toBe(true);
    expect((await admin(`/api/admin/requests/${two.id}/decline`, "POST")).status).toBe(404);
  });

  it("[AC-SET-05.6] deletes requests older than 30 days", async () => {
    const { publicCall, admin, requests, advance } = setup();
    await publicCall("/api/access-requests", ask("old@example.test"));
    advance(31);
    await publicCall("/api/access-requests", ask("new@example.test"));
    expect(requests.rows.map((r) => r.email)).toEqual(["new@example.test"]);
    advance(31);
    expect(((await (await admin("/api/admin/requests")).json()) as { requests: unknown[] }).requests).toEqual([]);
  });
});
