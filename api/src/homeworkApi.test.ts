// The homework endpoints with an in-memory repository, so they run without Docker (the same rules run against Postgres in homeworkApi.int.test.ts).
import { HOMEWORK_LIMITS, REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE, TIME_ZONE_HEADER } from "@life-tracker/shared";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createGiftService } from "./services/giftService";
import { createHomeworkService } from "./services/homeworkService";
import { createMaintenanceService } from "./services/maintenanceService";
import { createOdometerService } from "./services/odometerService";
import { createWeightService } from "./services/weightService";
import { createWorkoutService } from "./services/workoutService";
import { createLogger } from "./telemetry/logger";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens";
import { fakeGiftRepo } from "./testing/fakeGiftRepository";
import { fakeHomeworkRepo } from "./testing/fakeHomeworkRepository";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository";
import { fakePeople } from "./testing/fakePeople.js";
import { fakeRepo } from "./testing/fakeOdometerRepository";
import { fakeWeightRepo } from "./testing/fakeWeightRepository";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository";

// Synthetic plans only. 2026-12-07 is a Monday; "now" is the evening of Wednesday 2026-12-09 UTC.
const NOW = new Date("2026-12-09T18:00:00Z");
const LA = "America/Los_Angeles";
const PLAN = {
  name: "Winter packet",
  startDate: "2026-12-07",
  dueDate: "2026-12-18",
  weekdays: [1, 2, 3, 4, 5],
  tasks: [
    { kind: "title", title: "Book log" },
    { kind: "choice", title: "Choice board", options: ["Reading", "Writing", "Math"] },
  ],
};

describe("/api/homework", () => {
  let call: (method: string, url: string, body?: unknown, extra?: { token?: string | null; guard?: boolean; zone?: string }) => Promise<Response>;
  let repo: ReturnType<typeof fakeHomeworkRepo>;
  let logged: string[];
  let token: string;

  beforeAll(async () => {
    const issuer = await createTestIssuer();
    token = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
    logged = [];
    repo = fakeHomeworkRepo();
    const app = createApp({
      logger: createLogger((_level, line) => logged.push(line)),
      checkDatabase: async () => true,
      odometer: createOdometerService(fakeRepo()),
      gifts: createGiftService(fakeGiftRepo()),
      workouts: createWorkoutService(fakeWorkoutRepo()),
      weight: createWeightService(fakeWeightRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      homework: createHomeworkService(repo, { now: () => NOW }),
      people: fakePeople(),
      keys: issuer.keys,
    });
    call = async (method, url, body, { token: who = token, guard = true, zone = LA } = {}) => {
      const headers: Record<string, string> = { "content-type": "application/json", [TIME_ZONE_HEADER]: zone };
      if (who) headers["cf-access-jwt-assertion"] = who;
      if (method !== "GET" && guard) headers[REQUEST_GUARD_HEADER] = REQUEST_GUARD_VALUE;
      return app.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, TEST_SETTINGS);
    };
  });

  beforeEach(() => {
    repo.as(1);
    repo.plans.length = repo.tasks.length = repo.marks.length = repo.off.length = 0;
  });

  const makePlan = async (over: object = {}) => (await (await call("POST", "/api/homework/plans", { ...PLAN, ...over })).json()) as { plan: { id: number }; tasks: { id: number }[] };

  it("[AC-HWK-01.2][AC-HWK-01.4] makes a plan with its tasks, and the list and the plan page show it", async () => {
    expect((await (await call("GET", "/api/homework/plans")).json()).plans).toEqual([]);
    const created = await call("POST", "/api/homework/plans", { ...PLAN, name: "  Winter packet ", weekdays: [5, 3, 1, 1, 2, 4] });
    expect(created.status).toBe(201);
    const detail = await created.json();
    expect(detail.plan).toMatchObject({ name: "Winter packet", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5] });
    expect(detail.tasks).toEqual([
      { id: expect.any(Number), kind: "title", title: "Book log", options: null, pickOne: false },
      { id: expect.any(Number), kind: "choice", title: "Choice board", options: ["Reading", "Writing", "Math"], pickOne: false },
    ]);
    expect(detail.offDays).toEqual([]);
    expect(detail.marks).toEqual([]);
    expect((await (await call("GET", "/api/homework/plans")).json()).plans).toHaveLength(1);
    expect(await (await call("GET", `/api/homework/plans/${detail.plan.id}`)).json()).toEqual(detail);
  });

  it("[AC-HWK-01.2] refuses a plan that does not make sense: bad shape is 400, bad dates are 400 with the reason, and nothing is stored", async () => {
    for (const body of [undefined, {}, { ...PLAN, name: "   " }, { ...PLAN, startDate: "2026-02-30" }, { ...PLAN, weekdays: [] }, { ...PLAN, tasks: [] }]) {
      expect((await call("POST", "/api/homework/plans", body)).status, JSON.stringify(body)).toBe(400);
    }
    const reasons: [object, string][] = [
      [{ startDate: "2026-12-10", dueDate: "2026-12-09" }, "bad_dates"],
      [{ startDate: "2026-01-01", dueDate: "2027-01-02" }, "too_long"],
      [{ startDate: "2026-12-07", dueDate: "2026-12-11", weekdays: [6] }, "no_days"],
    ];
    for (const [over, reason] of reasons) {
      const response = await call("POST", "/api/homework/plans", { ...PLAN, ...over });
      expect(response.status, reason).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_plan", reason });
    }
    expect(repo.plans).toHaveLength(0);
  });

  it("[AC-HWK-01.2] a person can have 50 plans, and the 51st is refused with 409", async () => {
    for (let i = 0; i < HOMEWORK_LIMITS.maxPlans; i++) expect((await call("POST", "/api/homework/plans", PLAN)).status).toBe(201);
    const response = await call("POST", "/api/homework/plans", PLAN);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "plan_limit" });
  });

  it("[AC-HWK-01.7] a signed-out request is refused, and so is a write without the cross-site header", async () => {
    expect((await call("GET", "/api/homework/plans", undefined, { token: null })).status).toBe(401);
    expect((await call("POST", "/api/homework/plans", PLAN, { token: null })).status).toBe(401);
    expect((await call("POST", "/api/homework/plans", PLAN, { guard: false })).status).toBe(403);
    expect(repo.plans).toHaveLength(0);
  });

  it("[AC-HWK-01.2] a plan id that is not a plain whole number is a bad request, and one that does not exist is not found", async () => {
    for (const id of ["abc", "0", "01", "-1", "1.5", "99999999999999999999"]) expect((await call("GET", `/api/homework/plans/${id}`)).status, id).toBe(400);
    expect((await call("GET", "/api/homework/plans/424242")).status).toBe(404);
  });

  it("[AC-HWK-01.2] renames a plan", async () => {
    const { plan } = await makePlan();
    const renamed = await call("PUT", `/api/homework/plans/${plan.id}`, { name: " Spring packet " });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ name: "Spring packet", startDate: "2026-12-07" });
    expect((await call("PUT", `/api/homework/plans/${plan.id}`, { name: "" })).status).toBe(400);
  });

  it("[AC-HWK-01.4] adds, renames, reorders and removes tasks, and refuses what the rules refuse", async () => {
    const { plan, tasks } = await makePlan();
    const base = `/api/homework/plans/${plan.id}/tasks`;
    const added = await call("POST", base, { kind: "choice", title: "Extra", options: ["One", "Two"] });
    expect(added.status).toBe(201);
    const third = (await added.json()) as { id: number };
    expect((await call("POST", base, { kind: "choice", title: "Bad", options: ["One"] })).status).toBe(400);
    expect((await call("POST", base, { kind: "choice", title: "Bad", options: ["One", "one"] })).status).toBe(400);

    const renamed = await call("PUT", `${base}/${third.id}`, { title: "Renamed" });
    expect(await renamed.json()).toMatchObject({ kind: "choice", title: "Renamed", options: ["One", "Two"] });

    const order = [third.id, tasks[0]!.id, tasks[1]!.id];
    const reordered = await call("POST", `${base}/reorder`, { taskIds: order });
    expect(reordered.status).toBe(200);
    expect(((await reordered.json()) as { tasks: { id: number }[] }).tasks.map((t) => t.id)).toEqual(order);
    expect((await call("POST", `${base}/reorder`, { taskIds: [third.id] })).status).toBe(400); // not every task
    expect((await call("POST", `${base}/reorder`, { taskIds: [third.id, third.id, tasks[0]!.id] })).status).toBe(400);

    await call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" });
    const marked = await call("DELETE", `${base}/${tasks[0]!.id}`);
    expect(marked.status).toBe(409);
    expect(await marked.json()).toEqual({ error: "task_has_marks" });
    expect((await call("DELETE", `${base}/${third.id}`)).status).toBe(204);
    expect((await call("DELETE", `${base}/${tasks[1]!.id}`)).status).toBe(204);
    const last = await call("DELETE", `${base}/${tasks[0]!.id}`);
    expect([last.status, await last.json()]).toEqual([409, { error: "task_has_marks" }]); // marked, so refused for that reason first
    expect((await call("DELETE", `${base}/777777`)).status).toBe(404);
  });

  it("[AC-HWK-01.4] the ninth task is refused with 409", async () => {
    const { plan } = await makePlan();
    for (let i = 2; i < HOMEWORK_LIMITS.maxTasks; i++) expect((await call("POST", `/api/homework/plans/${plan.id}/tasks`, { kind: "title", title: `Task ${i}` })).status).toBe(201);
    const response = await call("POST", `/api/homework/plans/${plan.id}/tasks`, { kind: "title", title: "One too many" });
    expect([response.status, await response.json()]).toEqual([409, { error: "task_limit" }]);
  });

  it("[AC-HWK-01.3] switches a day off and on, and refuses a date outside the plan, a weekend, a bad date, and a day that has marks", async () => {
    const { plan, tasks } = await makePlan();
    const day = (date: string) => `/api/homework/plans/${plan.id}/off-days/${date}`;
    expect((await call("PUT", day("2026-12-11"))).status).toBe(204);
    expect(((await (await call("GET", `/api/homework/plans/${plan.id}`)).json()) as { offDays: string[] }).offDays).toEqual(["2026-12-11"]);
    expect((await call("DELETE", day("2026-12-11"))).status).toBe(204);
    expect(((await (await call("GET", `/api/homework/plans/${plan.id}`)).json()) as { offDays: string[] }).offDays).toEqual([]);

    for (const date of ["2026-12-06", "2026-12-19", "2026-12-12"]) {
      const response = await call("PUT", day(date));
      expect([response.status, await response.json()], date).toEqual([409, { error: "not_a_plan_day" }]);
    }
    expect((await call("PUT", day("2026-02-30"))).status).toBe(400);
    expect((await call("PUT", day("tomorrow"))).status).toBe(400);

    await call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" });
    const refused = await call("PUT", day("2026-12-08"));
    expect([refused.status, await refused.json()]).toEqual([409, { error: "day_has_marks" }]);
  });

  it("[AC-HWK-01.6] marks a title task, changes it, and clears it with a blank", async () => {
    const { plan, tasks } = await makePlan();
    const put = (value: string, day = "2026-12-08") => call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day, value });
    const first = await put(" A made-up book ");
    expect([first.status, await first.json()]).toEqual([200, { mark: { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book", doneOn: "2026-12-09" } }]);
    expect((await (await put("Another made-up book")).json()).mark.value).toBe("Another made-up book");
    expect(((await (await call("GET", `/api/homework/plans/${plan.id}`)).json()) as { marks: unknown[] }).marks).toHaveLength(1);
    expect(await (await put("   ")).json()).toEqual({ mark: null });
    expect(((await (await call("GET", `/api/homework/plans/${plan.id}`)).json()) as { marks: unknown[] }).marks).toEqual([]);
    expect((await put("x".repeat(HOMEWORK_LIMITS.markValue + 1))).status).toBe(400);
  });

  it("[AC-HWK-01.6] a choice task takes only an option on its board", async () => {
    const { plan, tasks } = await makePlan();
    const put = (value: string) => call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[1]!.id, day: "2026-12-08", value });
    expect((await put("Writing")).status).toBe(200);
    const refused = await put("Painting");
    expect([refused.status, await refused.json()]).toEqual([400, { error: "bad_choice" }]);
    expect(((await (await call("GET", `/api/homework/plans/${plan.id}`)).json()) as { marks: { value: string }[] }).marks.map((m) => m.value)).toEqual(["Writing"]);
  });

  it("[AC-HWK-01.6] refuses a day in the future (by the person's time zone), and a day the plan does not cover", async () => {
    const { plan, tasks } = await makePlan();
    const put = (day: string, zone = LA) => call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day, value: "A made-up book" }, { zone });
    const future = await put("2026-12-10");
    expect([future.status, await future.json()]).toEqual([409, { error: "future_day" }]);
    expect((await put("2026-12-10", "Pacific/Auckland")).status).toBe(200); // already Thursday there
    for (const day of ["2026-12-12", "2026-12-04", "2026-12-21"]) {
      const response = await put(day);
      expect([response.status, await response.json()], day).toEqual([409, { error: "not_a_plan_day" }]);
    }
  });

  it("[AC-HWK-01.7] another person's plan answers 404 for every read and write, exactly like one that does not exist", async () => {
    const { plan, tasks } = await makePlan();
    await call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" });
    repo.as(2);
    const base = `/api/homework/plans/${plan.id}`;
    const attempts: [string, string, unknown?][] = [
      ["GET", base],
      ["PUT", base, { name: "Mine now" }],
      ["POST", `${base}/tasks`, { kind: "title", title: "Sneaky" }],
      ["PUT", `${base}/tasks/${tasks[0]!.id}`, { title: "Sneaky" }],
      ["DELETE", `${base}/tasks/${tasks[0]!.id}`],
      ["POST", `${base}/tasks/reorder`, { taskIds: tasks.map((t) => t.id) }],
      ["PUT", `${base}/off-days/2026-12-09`],
      ["DELETE", `${base}/off-days/2026-12-09`],
      ["PUT", `${base}/marks`, { taskId: tasks[0]!.id, day: "2026-12-08", value: "Changed" }],
      ["POST", `${base}/copy`, { name: "Mine now", startDate: "2027-01-04", dueDate: "2027-01-15", weekdays: [1] }],
      ["DELETE", base],
    ];
    for (const [method, url, body] of attempts) {
      const response = await call(method, url, body);
      expect([response.status, await response.json()], `${method} ${url}`).toEqual([404, { error: "not_found" }]);
    }
    expect((await (await call("GET", "/api/homework/plans")).json()).plans).toEqual([]);
    repo.as(1);
    const detail = (await (await call("GET", base)).json()) as { plan: { name: string }; marks: { value: string }[] };
    expect([detail.plan.name, detail.marks[0]!.value]).toEqual(["Winter packet", "A made-up book"]); // nothing was touched
  });

  it("[AC-HWK-01.7] the log never holds a plan name, a task title, or what was typed", async () => {
    const { plan, tasks } = await makePlan({ name: "Quokka packet" });
    await call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day: "2026-12-08", value: "Wombat chronicles" });
    await call("GET", `/api/homework/plans/${plan.id}`);
    const text = logged.join("\n");
    expect(text).not.toMatch(/Quokka|Wombat|Book log|Winter packet/);
    expect(logged.some((line) => line.includes("homework.plan_created"))).toBe(true);
  });

  const COPY = { name: "Spring packet", startDate: "2027-01-04", dueDate: "2027-01-15", weekdays: [1, 2, 3, 4, 5] };

  it("[AC-HWK-03.1] copies a plan's tasks and options under new dates, with no marks or breaks, and leaves the original as it was", async () => {
    const { plan, tasks } = await makePlan();
    await call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" });
    await call("PUT", `/api/homework/plans/${plan.id}/off-days/2026-12-14`);
    const response = await call("POST", `/api/homework/plans/${plan.id}/copy`, COPY);
    expect(response.status).toBe(201);
    const copy = await response.json();
    expect(copy.plan).toMatchObject(COPY);
    expect(copy.plan.id).not.toBe(plan.id);
    expect(copy.tasks.map((t: { title: string; options: string[] | null }) => [t.title, t.options])).toEqual([["Book log", null], ["Choice board", ["Reading", "Writing", "Math"]]]);
    expect([copy.marks, copy.offDays]).toEqual([[], []]);
    const original = await (await call("GET", `/api/homework/plans/${plan.id}`)).json();
    expect([original.marks.length, original.offDays]).toEqual([1, ["2026-12-14"]]);
  });

  it("[AC-HWK-03.1] refuses a copy with bad dates (400 with the reason) or a malformed request, and nothing is created", async () => {
    const { plan } = await makePlan();
    const bad = await call("POST", `/api/homework/plans/${plan.id}/copy`, { ...COPY, startDate: "2027-01-15", dueDate: "2027-01-04" });
    expect([bad.status, await bad.json()]).toEqual([400, { error: "invalid_plan", reason: "bad_dates" }]);
    for (const body of [undefined, {}, { ...COPY, name: "  " }, { ...COPY, weekdays: [] }, { ...COPY, startDate: "2027-02-30" }]) {
      expect((await call("POST", `/api/homework/plans/${plan.id}/copy`, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await call("POST", "/api/homework/plans/0/copy", COPY)).status).toBe(400);
    expect(repo.plans).toHaveLength(1);
  });

  it("[AC-HWK-03.1] with the most plans already made, a copy is refused with 409 and nothing is created", async () => {
    const { plan } = await makePlan();
    for (let i = 1; i < HOMEWORK_LIMITS.maxPlans; i++) await makePlan({ name: `Plan ${i}` });
    const response = await call("POST", `/api/homework/plans/${plan.id}/copy`, COPY);
    expect([response.status, await response.json()]).toEqual([409, { error: "plan_limit" }]);
    expect(repo.plans).toHaveLength(HOMEWORK_LIMITS.maxPlans);
  });

  it("[AC-HWK-03.2] another person's plan, or a missing one, is 404 not found for a copy, and nothing is created", async () => {
    const { plan } = await makePlan();
    repo.as(2);
    for (const id of [plan.id, 9999]) {
      const response = await call("POST", `/api/homework/plans/${id}/copy`, COPY);
      expect([response.status, await response.json()]).toEqual([404, { error: "not_found" }]);
    }
    expect(repo.plans).toHaveLength(1);
  });

  it("[AC-HWK-03.3] the list marks finished plans, orders current first, and counts done, made up and owed", async () => {
    await makePlan({ name: "Old", startDate: "2026-11-02", dueDate: "2026-11-13" });
    await makePlan({ name: "Now" });
    const { plans } = await (await call("GET", "/api/homework/plans")).json();
    expect(plans.map((p: { name: string; finished: boolean; done: number; madeUp: number; owed: number }) => [p.name, p.finished, p.done, p.madeUp, p.owed])).toEqual([
      ["Now", false, 0, 0, 2],
      ["Old", true, 0, 0, 10],
    ]);
    // Auckland is already the 10th, but both plans are on the same side there too; the zone header is what decides "today"
    const auckland = await (await call("GET", "/api/homework/plans", undefined, { zone: "Pacific/Auckland" })).json();
    expect(auckland.plans[0].owed).toBe(3);
  });

  it("[AC-HWK-03.4] deletes a plan with everything on it (204), then says not found, and keeps the other plans", async () => {
    const doomed = await makePlan({ name: "Doomed" });
    const kept = await makePlan({ name: "Kept" });
    await call("PUT", `/api/homework/plans/${doomed.plan.id}/marks`, { taskId: doomed.tasks[0]!.id, day: "2026-12-08", value: "Gone soon" });
    expect((await call("DELETE", `/api/homework/plans/${doomed.plan.id}`)).status).toBe(204);
    expect((await call("GET", `/api/homework/plans/${doomed.plan.id}`)).status).toBe(404);
    expect((await call("DELETE", `/api/homework/plans/${doomed.plan.id}`)).status).toBe(404);
    expect((await call("GET", `/api/homework/plans/${kept.plan.id}`)).status).toBe(200);
    expect(repo.marks).toEqual([]);
    expect((await call("DELETE", "/api/homework/plans/abc")).status).toBe(400);
  });

  it("[AC-HWK-03.4] without the request guard header a delete or copy is refused", async () => {
    const { plan } = await makePlan();
    expect((await call("DELETE", `/api/homework/plans/${plan.id}`, undefined, { guard: false })).status).toBeGreaterThanOrEqual(400);
    expect((await call("POST", `/api/homework/plans/${plan.id}/copy`, COPY, { guard: false })).status).toBeGreaterThanOrEqual(400);
    expect(repo.plans).toHaveLength(1);
  });
});
