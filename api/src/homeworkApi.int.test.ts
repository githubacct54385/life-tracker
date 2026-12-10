// The homework endpoints end to end against a real Postgres built from the real migrations (HWK-01).
import { HOMEWORK_LIMITS, REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE, TIME_ZONE_HEADER } from "@life-tracker/shared";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createApp } from "./app.js";
import { homeworkRepository } from "./repositories/homeworkRepository.js";
import { adminQuery, connectFreshAppDatabase, disconnectAppDatabase } from "./repositories/odometerTestDatabase.js";
import { addTestPerson, asPerson, testQuery } from "./repositories/personTestDatabase.js";
import { createGiftService } from "./services/giftService.js";
import { createHomeworkService } from "./services/homeworkService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { personDataRepository } from "./repositories/personDataRepository.js";
import { peopleService } from "./services/peopleService.js";
import { createWeightService } from "./services/weightService.js";
import { createWorkoutService } from "./services/workoutService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";

const server = inject("postgres");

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

describe.skipIf(!server)("/api/homework (real Postgres)", () => {
  let call: (method: string, url: string, body?: unknown) => Promise<Response>;
  let otherId = 0;
  let other: ReturnType<typeof createHomeworkService>;

  beforeAll(async () => {
    await connectFreshAppDatabase(server!);
    otherId = await addTestPerson("someone-else@example.test");
    other = createHomeworkService(asPerson(homeworkRepository, () => otherId), { now: () => NOW });
    const issuer = await createTestIssuer();
    const ownerToken = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
    const app = createApp({
      logger: createLogger(() => {}),
      checkDatabase: async () => true,
      odometer: createOdometerService(fakeRepo()),
      gifts: createGiftService(fakeGiftRepo()),
      workouts: createWorkoutService(fakeWorkoutRepo()),
      weight: createWeightService(fakeWeightRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      homework: createHomeworkService(homeworkRepository, { now: () => NOW }),
      people: peopleService,
      keys: issuer.keys,
    });
    call = (method, url, body) => {
      const headers: Record<string, string> = { "content-type": "application/json", "cf-access-jwt-assertion": ownerToken, [TIME_ZONE_HEADER]: LA };
      if (method !== "GET") headers[REQUEST_GUARD_HEADER] = REQUEST_GUARD_VALUE;
      return Promise.resolve(app.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, TEST_SETTINGS));
    };
  });
  afterAll(disconnectAppDatabase);

  const make = async (over: object = {}) => (await (await call("POST", "/api/homework/plans", { ...PLAN, ...over })).json()) as { plan: { id: number }; tasks: { id: number }[] };
  const detailOf = async (planId: number) => (await (await call("GET", `/api/homework/plans/${planId}`)).json()) as { plan: Record<string, unknown>; tasks: { id: number; title: string }[]; offDays: string[]; marks: { taskId: number; day: string; value: string }[] };

  it("[AC-HWK-01.2][AC-HWK-01.3][AC-HWK-01.4][AC-HWK-01.5][AC-HWK-01.6] make a plan, switch a break, mark, change, clear, reorder and remove, stored in Postgres, with dates kept exactly as written", async () => {
    const { plan, tasks } = await make();
    expect(await detailOf(plan.id)).toMatchObject({ plan: { name: "Winter packet", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5] }, offDays: [], marks: [] });

    expect((await call("PUT", `/api/homework/plans/${plan.id}/off-days/2026-12-11`)).status).toBe(204);
    expect((await call("PUT", `/api/homework/plans/${plan.id}/off-days/2026-12-11`)).status).toBe(204); // twice: still one
    expect((await detailOf(plan.id)).offDays).toEqual(["2026-12-11"]);

    const put = (taskId: number, day: string, value: string) => call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId, day, value });
    expect((await put(tasks[0]!.id, "2026-12-08", "A made-up book")).status).toBe(200);
    expect((await put(tasks[1]!.id, "2026-12-08", "Math")).status).toBe(200);
    expect((await put(tasks[0]!.id, "2026-12-08", "Another made-up book")).status).toBe(200);
    expect((await put(tasks[1]!.id, "2026-12-08", "Painting")).status).toBe(400);
    expect((await put(tasks[0]!.id, "2026-12-11", "A made-up book")).status).toBe(409); // a break
    expect((await put(tasks[0]!.id, "2026-12-10", "A made-up book")).status).toBe(409); // tomorrow in Los Angeles
    expect((await detailOf(plan.id)).marks).toEqual([
      { taskId: tasks[0]!.id, day: "2026-12-08", value: "Another made-up book", doneOn: "2026-12-09" },
      { taskId: tasks[1]!.id, day: "2026-12-08", value: "Math", doneOn: "2026-12-09" },
    ]);
    expect(await (await put(tasks[1]!.id, "2026-12-08", "")).json()).toEqual({ mark: null });
    expect((await detailOf(plan.id)).marks).toHaveLength(1);

    const reordered = await call("POST", `/api/homework/plans/${plan.id}/tasks/reorder`, { taskIds: [tasks[1]!.id, tasks[0]!.id] });
    expect(reordered.status).toBe(200);
    expect((await detailOf(plan.id)).tasks.map((t) => t.id)).toEqual([tasks[1]!.id, tasks[0]!.id]);
    expect((await call("DELETE", `/api/homework/plans/${plan.id}/tasks/${tasks[1]!.id}`)).status).toBe(204);
    const positions = (await testQuery("SELECT position FROM homework_tasks WHERE plan_id = $1 ORDER BY position", [plan.id])).rows.map((r) => r.position);
    expect(positions).toEqual([0]); // the gap closed up
  });

  it("[AC-HWK-02.3] a mark records the day it was made, a change keeps that day, and clearing then marking again records a new one", async () => {
    const { plan, tasks } = await make();
    const mark = (value: string) => call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day: "2026-12-07", value });
    expect(await (await mark("A made-up book")).json()).toMatchObject({ mark: { day: "2026-12-07", doneOn: "2026-12-09" } }); // a Monday, recorded on Wednesday: made up
    await testQuery("UPDATE homework_marks SET done_on = '2026-12-08' WHERE plan_id = $1", [plan.id]); // pretend it was first recorded a day earlier
    expect(await (await mark("A fixed typo")).json()).toMatchObject({ mark: { value: "A fixed typo", doneOn: "2026-12-08" } });
    await mark("");
    expect(await (await mark("Marked again")).json()).toMatchObject({ mark: { doneOn: "2026-12-09" } });
    expect((await detailOf(plan.id)).marks[0]).toMatchObject({ doneOn: "2026-12-09" });
  });

  it("[AC-HWK-01.6] two taps on the same day at once leave one mark", async () => {
    const { plan, tasks } = await make();
    const tap = () => call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" });
    const responses = await Promise.all([tap(), tap(), tap(), tap(), tap()]);
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect((await testQuery("SELECT count(*)::int AS n FROM homework_marks WHERE plan_id = $1", [plan.id])).rows[0].n).toBe(1);
  });

  it("[AC-HWK-01.4] adding tasks at once never goes over eight", async () => {
    const { plan } = await make();
    await Promise.all(Array.from({ length: 10 }, (_, i) => call("POST", `/api/homework/plans/${plan.id}/tasks`, { kind: "title", title: `Extra ${i}` })));
    expect((await testQuery("SELECT count(*)::int AS n FROM homework_tasks WHERE plan_id = $1", [plan.id])).rows[0].n).toBeLessThanOrEqual(HOMEWORK_LIMITS.maxTasks);
  });

  it("[AC-HWK-01.7] one person's plans, tasks and marks are invisible to another, in both directions, and ids from one are useless in the other", async () => {
    const mine = await make({ name: "Owner packet" });
    await call("PUT", `/api/homework/plans/${mine.plan.id}/marks`, { taskId: mine.tasks[0]!.id, day: "2026-12-08", value: "A made-up book" });

    const created = await other.createPlan({ ...PLAN, name: "Other packet", tasks: [{ kind: "title", title: "Their task" }] } as never);
    if (created.status !== "created") throw new Error("setup failed");
    const theirs = created.detail;

    // The other person cannot see, change or mark the owner's plan.
    expect(await other.getPlan(mine.plan.id)).toBeUndefined();
    expect(await other.renamePlan(mine.plan.id, "Stolen")).toBeUndefined();
    expect(await other.setOffDay(mine.plan.id, "2026-12-09", true)).toBe("not_found");
    expect(await other.setMark(mine.plan.id, { taskId: mine.tasks[0]!.id, day: "2026-12-08", value: "Changed" }, LA)).toEqual({ status: "not_found" });
    expect((await other.listPlans()).map((p) => p.name)).toEqual(["Other packet"]);

    // The owner cannot reach theirs either, and cannot attach a mark to their task through the owner's own plan.
    expect((await call("GET", `/api/homework/plans/${theirs.plan.id}`)).status).toBe(404);
    expect((await call("PUT", `/api/homework/plans/${theirs.plan.id}/marks`, { taskId: theirs.tasks[0]!.id, day: "2026-12-08", value: "x" })).status).toBe(404);
    expect((await call("PUT", `/api/homework/plans/${mine.plan.id}/marks`, { taskId: theirs.tasks[0]!.id, day: "2026-12-08", value: "x" })).status).toBe(404);
    const names = ((await (await call("GET", "/api/homework/plans")).json()) as { plans: { name: string }[] }).plans.map((p) => p.name);
    expect(names).not.toContain("Other packet");

    // Nothing of the owner's was changed.
    const detail = await detailOf(mine.plan.id);
    expect(detail.plan.name).toBe("Owner packet");
    expect(detail.marks).toEqual([{ taskId: mine.tasks[0]!.id, day: "2026-12-08", value: "A made-up book", doneOn: "2026-12-09" }]);
  });

  it("[AC-HWK-01.7] erasing a person's data removes their plans, tasks, breaks and marks and leaves everyone else's", async () => {
    const leaver = await addTestPerson("leaving@example.test");
    const leaverService = createHomeworkService(asPerson(homeworkRepository, () => leaver), { now: () => NOW });
    const made = await leaverService.createPlan({ ...PLAN, name: "Leaving packet" } as never);
    if (made.status !== "created") throw new Error("setup failed");
    await leaverService.setOffDay(made.detail.plan.id, "2026-12-11", true);
    await leaverService.setMark(made.detail.plan.id, { taskId: made.detail.tasks[0]!.id, day: "2026-12-08", value: "A made-up book" }, LA);
    const kept = await make({ name: "Kept packet" });
    await personDataRepository.eraseRows(leaver);
    const left = async (table: string, who: number | string) => (await testQuery(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [who])).rows[0].n as number;
    for (const table of ["homework_plans", "homework_tasks", "homework_off_days", "homework_marks"]) expect(await left(table, leaver)).toBe(0);
    expect((await detailOf(kept.plan.id)).plan.name).toBe("Kept packet");
  });

  it("[AC-HWK-01.2][AC-HWK-01.4][AC-HWK-01.6] the database itself refuses a plan, task or mark that breaks the rules, even if the code were wrong", async () => {
    const owner = (await testQuery("SELECT id FROM users WHERE email = $1", [TEST_SETTINGS.OWNER_EMAIL])).rows[0].id as string;
    const plan = (day: string, due: string, mask: number) => testQuery("INSERT INTO homework_plans (user_id, name, start_date, due_date, weekday_mask) VALUES ($1, 'Rules', $2, $3, $4)", [owner, day, due, mask]);
    await expect(plan("2026-12-10", "2026-12-09", 62)).rejects.toThrow(/check constraint/); // due before start
    await expect(plan("2026-01-01", "2027-01-02", 62)).rejects.toThrow(/check constraint/); // 367 days
    await expect(plan("2026-12-07", "2026-12-18", 0)).rejects.toThrow(/check constraint/); // no weekday
    await expect(plan("2026-12-07", "2026-12-18", 128)).rejects.toThrow(/check constraint/); // a weekday that does not exist
    await expect(plan("2026-12-07", "2026-12-07", 62)).resolves.toBeDefined(); // a one-day plan is fine

    const planId = (await testQuery("SELECT id FROM homework_plans WHERE name = 'Rules' LIMIT 1")).rows[0].id as string;
    const task = (kind: string, options: string[] | null, position: number) =>
      testQuery("INSERT INTO homework_tasks (plan_id, user_id, position, title, kind, options) VALUES ($1, $2, $3, 'T', $4, $5)", [planId, owner, position, kind, options]);
    await expect(task("choice", ["Only one"], 0)).rejects.toThrow(/check constraint/);
    await expect(task("title", ["a", "b"], 0)).rejects.toThrow(/check constraint/);
    await expect(task("choice", null, 0)).rejects.toThrow(/check constraint/);
    await expect(task("choice", Array.from({ length: 13 }, (_, i) => `o${i}`), 0)).rejects.toThrow(/check constraint/);
    await expect(task("title", null, 0)).resolves.toBeDefined();
    await expect(task("title", null, 0)).rejects.toThrow(/unique constraint/); // the same position twice

    const taskId = (await testQuery("SELECT id FROM homework_tasks WHERE plan_id = $1 LIMIT 1", [planId])).rows[0].id as string;
    const mark = (value: string) => testQuery("INSERT INTO homework_marks (task_id, plan_id, user_id, day, value) VALUES ($1, $2, $3, '2026-12-07', $4)", [taskId, planId, owner, value]);
    await expect(mark("x".repeat(121))).rejects.toThrow(/check constraint/);
    await expect(mark("")).rejects.toThrow(/check constraint/);
    await expect(mark("fine")).resolves.toBeDefined();
    await expect(mark("again")).rejects.toThrow(/unique constraint|duplicate key/); // one mark per task per day
  });

  const COPY = { name: "Spring packet", startDate: "2027-01-04", dueDate: "2027-01-15", weekdays: [1, 2, 3, 4, 5] };
  const planCount = async () => Number((await testQuery("SELECT count(*) AS n FROM homework_plans")).rows[0].n);

  it("[AC-HWK-03.1][AC-HWK-03.2] a copy takes the tasks and options in order and nothing else, and another person's plan is not found", async () => {
    const { plan, tasks } = await make();
    await call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" });
    await call("PUT", `/api/homework/plans/${plan.id}/off-days/2026-12-11`);
    const copy = (await (await call("POST", `/api/homework/plans/${plan.id}/copy`, COPY)).json()) as { plan: { id: number }; tasks: { id: number; title: string; options: string[] | null }[] };
    expect(copy.tasks.map((t) => [t.title, t.options])).toEqual([["Book log", null], ["Choice board", ["Reading", "Writing", "Math"]]]);
    expect(copy.tasks.map((t) => t.id)).not.toContain(tasks[0]!.id);
    const stored = await detailOf(copy.plan.id);
    expect(stored).toMatchObject({ plan: COPY, offDays: [], marks: [] });
    expect((await detailOf(plan.id)).marks).toHaveLength(1);

    const before = await planCount();
    expect((await other.copyPlan(plan.id, COPY)).status).toBe("not_found");
    expect(await planCount()).toBe(before);
  });

  it("[AC-HWK-03.1] the copy is all or nothing: if saving its tasks fails, no half-made plan is left behind", async () => {
    const { plan } = await make();
    const before = await planCount();
    await adminQuery("CREATE FUNCTION fail_task_copy() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'copy interrupted'; END $$ LANGUAGE plpgsql");
    await adminQuery("CREATE TRIGGER fail_task_copy BEFORE INSERT ON homework_tasks FOR EACH ROW EXECUTE FUNCTION fail_task_copy()");
    try {
      const response = await call("POST", `/api/homework/plans/${plan.id}/copy`, { ...COPY, name: "Interrupted copy" });
      expect(response.status).toBeGreaterThanOrEqual(500);
    } finally {
      await adminQuery("DROP TRIGGER fail_task_copy ON homework_tasks");
      await adminQuery("DROP FUNCTION fail_task_copy()");
    }
    expect(await planCount()).toBe(before);
    expect(Number((await testQuery("SELECT count(*) AS n FROM homework_plans WHERE name = $1", ["Interrupted copy"])).rows[0].n)).toBe(0);
  });

  it("[AC-HWK-03.3] the list's counts match the plan's own page, with finished plans after current ones", async () => {
    const { plan, tasks } = await make({ name: "Counted", startDate: "2026-12-07", dueDate: "2026-12-18" });
    for (const [i, t] of tasks.entries()) await call("PUT", `/api/homework/plans/${plan.id}/marks`, { taskId: t.id, day: "2026-12-07", value: i === 0 ? "Chapter" : "Math" });
    const old = await make({ name: "Counted old", startDate: "2020-01-06", dueDate: "2020-01-10" });
    const list = (await (await call("GET", "/api/homework/plans")).json()) as { plans: { id: number; finished: boolean; done: number; madeUp: number; owed: number }[] };
    const mine = list.plans.find((p) => p.id === plan.id)!;
    expect(mine).toMatchObject({ finished: false, madeUp: 1, owed: 1, done: 0 }); // Monday ticked on Wednesday: made up. Tuesday: owed.
    const oldRow = list.plans.find((p) => p.id === old.plan.id)!;
    expect(oldRow).toMatchObject({ finished: true, done: 0, madeUp: 0, owed: 5 });
    expect(list.plans.findIndex((p) => p.finished)).toBeGreaterThan(list.plans.map((p) => p.finished).lastIndexOf(false));
    expect((await detailOf(old.plan.id)).plan).toMatchObject({ dueDate: "2020-01-10" }); // a finished plan opens
  });

  it("[AC-HWK-03.4] deleting a plan removes its tasks, breaks and marks, and nobody else's plans", async () => {
    const doomed = await make({ name: "Doomed" });
    const kept = await make({ name: "Kept" });
    const theirs = await other.createPlan({ ...PLAN, name: "Theirs", tasks: [{ kind: "title", title: "Reading" }] } as never);
    if (theirs.status !== "created") throw new Error(theirs.status);
    await call("PUT", `/api/homework/plans/${doomed.plan.id}/marks`, { taskId: doomed.tasks[0]!.id, day: "2026-12-08", value: "Gone soon" });
    await call("PUT", `/api/homework/plans/${doomed.plan.id}/off-days/2026-12-11`);
    await call("PUT", `/api/homework/plans/${kept.plan.id}/marks`, { taskId: kept.tasks[0]!.id, day: "2026-12-08", value: "Stays" });

    expect(await other.deletePlan(doomed.plan.id)).toBe(false); // someone else's: not found, and still there
    expect((await call("GET", `/api/homework/plans/${doomed.plan.id}`)).status).toBe(200);
    expect((await call("DELETE", `/api/homework/plans/${doomed.plan.id}`)).status).toBe(204);
    expect((await call("DELETE", `/api/homework/plans/${doomed.plan.id}`)).status).toBe(404);
    for (const table of ["homework_tasks", "homework_marks", "homework_off_days"]) {
      expect(Number((await testQuery(`SELECT count(*) AS n FROM ${table} WHERE plan_id = $1`, [doomed.plan.id])).rows[0].n), table).toBe(0);
    }
    expect((await detailOf(kept.plan.id)).marks).toHaveLength(1);
    expect(await other.getPlan(theirs.detail.plan.id)).toBeDefined();
  });

  it("the pick-at-least-one setting is stored on each task, defaults to off, and comes across in a copy (HWK-04)", async () => {
    const { plan, tasks } = await make({
      tasks: [{ kind: "title", title: "Book log" }, { kind: "choice", title: "Math", options: ["Add", "Subtract"], pickOne: true }],
    });
    expect(tasks).toHaveLength(2);
    const added = await call("POST", `/api/homework/plans/${plan.id}/tasks`, { kind: "choice", title: "Art", options: ["Draw", "Map"], pickOne: true });
    expect(added.status).toBe(201);
    const flags = async (planId: number) => ((await detailOf(planId)) as unknown as { tasks: { title: string; pickOne: boolean }[] }).tasks.map((t) => [t.title, t.pickOne]);
    expect(await flags(plan.id)).toEqual([["Book log", false], ["Math", true], ["Art", true]]);
    const copy = (await (await call("POST", `/api/homework/plans/${plan.id}/copy`, { name: "Copied packet", startDate: "2027-02-01", dueDate: "2027-02-05", weekdays: [1, 2, 3, 4, 5] })).json()) as { plan: { id: number } };
    expect(await flags(copy.plan.id)).toEqual([["Book log", false], ["Math", true], ["Art", true]]);
  });
});
