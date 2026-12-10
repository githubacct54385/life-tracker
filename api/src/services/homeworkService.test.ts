import { HOMEWORK_LIMITS, addDays, type CreatePlanRequest } from "@life-tracker/shared";
import { describe, expect, it } from "vitest";
import { fakeHomeworkRepo } from "../testing/fakeHomeworkRepository.js";
import { createHomeworkService } from "./homeworkService.js";

// Synthetic plans only. 2026-12-07 is a Monday. "Now" is the evening of Wednesday 2026-12-09 in UTC.
const NOW = new Date("2026-12-09T18:00:00Z");
const LA = "America/Los_Angeles"; // still Wednesday the 9th
const AUCKLAND = "Pacific/Auckland"; // already Thursday the 10th

const request = (over: Partial<CreatePlanRequest> = {}): CreatePlanRequest => ({
  name: "Winter packet",
  startDate: "2026-12-07",
  dueDate: "2026-12-18",
  weekdays: [1, 2, 3, 4, 5],
  tasks: [
    { kind: "title", title: "Book log" },
    { kind: "choice", title: "Choice board", options: ["Reading", "Writing", "Math"] },
  ],
  ...over,
});

function setup() {
  const repo = fakeHomeworkRepo();
  const service = createHomeworkService(repo, { now: () => NOW });
  const create = async (over: Partial<CreatePlanRequest> = {}) => {
    const outcome = await service.createPlan(request(over));
    if (outcome.status !== "created") throw new Error(`plan not created: ${outcome.status}`);
    return outcome.detail;
  };
  return { repo, service, create };
}

describe("making a plan", () => {
  it("[AC-HWK-01.2][AC-HWK-01.4] stores the plan with its tasks in order, and nothing marked and no breaks", async () => {
    const { service, create } = setup();
    const detail = await create();
    expect(detail.plan).toMatchObject({ name: "Winter packet", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5] });
    expect(detail.tasks.map((t) => [t.kind, t.title])).toEqual([["title", "Book log"], ["choice", "Choice board"]]);
    expect(detail.tasks[1]).toMatchObject({ options: ["Reading", "Writing", "Math"] });
    expect(detail.offDays).toEqual([]);
    expect(detail.marks).toEqual([]);
    expect(await service.listPlans()).toHaveLength(1);
  });

  it("[AC-HWK-01.2] a due date before the start is refused, and nothing is stored", async () => {
    const { service, repo } = setup();
    expect(await service.createPlan(request({ startDate: "2026-12-10", dueDate: "2026-12-09" }))).toEqual({ status: "invalid_plan", reason: "bad_dates" });
    expect(repo.plans).toHaveLength(0);
  });

  it("[AC-HWK-01.2] a one-day plan is allowed, and 366 days is the longest", async () => {
    const { service } = setup();
    expect((await service.createPlan(request({ startDate: "2026-12-07", dueDate: "2026-12-07" }))).status).toBe("created");
    expect((await service.createPlan(request({ startDate: "2026-01-01", dueDate: addDays("2026-01-01", 365) }))).status).toBe("created");
    expect(await service.createPlan(request({ startDate: "2026-01-01", dueDate: addDays("2026-01-01", 366) }))).toEqual({ status: "invalid_plan", reason: "too_long" });
  });

  it("[AC-HWK-01.2] a pattern with no day inside the dates is refused as 'no_days'", async () => {
    const { service, repo } = setup();
    expect(await service.createPlan(request({ startDate: "2026-12-07", dueDate: "2026-12-11", weekdays: [6] }))).toEqual({ status: "invalid_plan", reason: "no_days" });
    expect(repo.plans).toHaveLength(0);
  });

  it("[AC-HWK-01.2] a person can have 50 plans and no more", async () => {
    const { service, create } = setup();
    for (let i = 0; i < HOMEWORK_LIMITS.maxPlans; i++) await create({ name: `Plan ${i}` });
    expect(await service.createPlan(request())).toEqual({ status: "plan_limit" });
  });

  it("[AC-HWK-01.2] a plan can be renamed, and nothing else about it changes", async () => {
    const { service, create } = setup();
    const { plan } = await create();
    expect(await service.renamePlan(plan.id, "Spring packet")).toMatchObject({ name: "Spring packet", startDate: "2026-12-07", dueDate: "2026-12-18" });
  });
});

describe("breaks", () => {
  it("[AC-HWK-01.3] a pattern day can be switched off and on again, and switching off twice changes nothing more", async () => {
    const { service, create } = setup();
    const { plan } = await create();
    expect(await service.setOffDay(plan.id, "2026-12-09", true)).toBe("ok");
    expect(await service.setOffDay(plan.id, "2026-12-09", true)).toBe("ok");
    expect((await service.getPlan(plan.id))!.offDays).toEqual(["2026-12-09"]);
    expect(await service.setOffDay(plan.id, "2026-12-09", false)).toBe("ok");
    expect((await service.getPlan(plan.id))!.offDays).toEqual([]);
  });

  it("[AC-HWK-01.3] a date outside the plan, or one the pattern does not cover, is refused and nothing changes", async () => {
    const { service, create } = setup();
    const { plan } = await create();
    expect(await service.setOffDay(plan.id, "2026-12-06", true)).toBe("not_a_plan_day"); // the day before the start
    expect(await service.setOffDay(plan.id, "2026-12-19", true)).toBe("not_a_plan_day"); // the day after the due date
    expect(await service.setOffDay(plan.id, "2026-12-12", true)).toBe("not_a_plan_day"); // a Saturday
    expect((await service.getPlan(plan.id))!.offDays).toEqual([]);
  });

  it("[AC-HWK-01.3] a day that already has marks cannot be switched off until they are cleared", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    await service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" }, LA);
    expect(await service.setOffDay(plan.id, "2026-12-08", true)).toBe("day_has_marks");
    expect((await service.getPlan(plan.id))!.offDays).toEqual([]);
    await service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-08", value: "" }, LA);
    expect(await service.setOffDay(plan.id, "2026-12-08", true)).toBe("ok");
  });

  it("[AC-HWK-01.3] a plan that does not exist answers 'not_found'", async () => {
    const { service } = setup();
    expect(await service.setOffDay(999, "2026-12-08", true)).toBe("not_found");
  });
});

describe("tasks", () => {
  it("[AC-HWK-01.4] a task can be added after the others, up to eight, and then the ninth is refused", async () => {
    const { service, create } = setup();
    const { plan } = await create();
    for (let i = 2; i < HOMEWORK_LIMITS.maxTasks; i++) expect((await service.addTask(plan.id, { kind: "title", title: `Task ${i}` })).status).toBe("added");
    expect((await service.getPlan(plan.id))!.tasks).toHaveLength(8);
    expect(await service.addTask(plan.id, { kind: "title", title: "One too many" })).toEqual({ status: "task_limit" });
    expect((await service.getPlan(plan.id))!.tasks).toHaveLength(8);
  });

  it("[AC-HWK-01.4] a task can be renamed, with or without marks, and its kind and options stay", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    await service.setMark(plan.id, { taskId: tasks[1]!.id, day: "2026-12-08", value: "Writing" }, LA);
    expect(await service.renameTask(plan.id, tasks[1]!.id, "Pick one")).toMatchObject({ kind: "choice", title: "Pick one", options: ["Reading", "Writing", "Math"] });
  });

  it("[AC-HWK-01.4] a task with marks cannot be removed, one without can, and the last task of a plan cannot", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    await service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" }, LA);
    expect(await service.removeTask(plan.id, tasks[0]!.id)).toBe("task_has_marks");
    expect(await service.removeTask(plan.id, tasks[1]!.id)).toBe("removed");
    expect(await service.removeTask(plan.id, tasks[0]!.id)).toBe("task_has_marks"); // still marked, and now also the last
    await service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-08", value: "" }, LA);
    expect(await service.removeTask(plan.id, tasks[0]!.id)).toBe("last_task");
    expect((await service.getPlan(plan.id))!.tasks.map((t) => t.id)).toEqual([tasks[0]!.id]);
  });

  it("[AC-HWK-01.4] tasks can be put in a new order, also after they have marks, and only with every task of the plan once", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    await service.addTask(plan.id, { kind: "title", title: "Third" });
    const ids = (await service.getPlan(plan.id))!.tasks.map((t) => t.id);
    await service.setMark(plan.id, { taskId: ids[0]!, day: "2026-12-08", value: "A made-up book" }, LA);
    expect(await service.reorderTasks(plan.id, [ids[2]!, ids[0]!, ids[1]!])).toEqual({ status: "ok", tasks: expect.any(Array) });
    expect((await service.getPlan(plan.id))!.tasks.map((t) => t.id)).toEqual([ids[2], ids[0], ids[1]]);
    expect(await service.reorderTasks(plan.id, [ids[0]!, ids[1]!])).toEqual({ status: "mismatch" }); // one missing
    expect(await service.reorderTasks(plan.id, [ids[0]!, ids[0]!, ids[1]!])).toEqual({ status: "mismatch" }); // one twice
    expect(await service.reorderTasks(plan.id, [ids[0]!, ids[1]!, ids[2]!, 9999])).toEqual({ status: "mismatch" }); // a stranger
    expect(tasks).toHaveLength(2);
  });
});

describe("marking", () => {
  it("[AC-HWK-01.6] a title task is marked with what was typed, changed, and cleared with a blank", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    const mark = (value: string) => service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-08", value }, LA);
    expect(await mark("A made-up book")).toEqual({ status: "ok", mark: { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book", doneOn: "2026-12-09" } });
    expect(await mark("Another made-up book")).toMatchObject({ status: "ok", mark: { value: "Another made-up book" } });
    expect((await service.getPlan(plan.id))!.marks).toHaveLength(1); // changed, not added
    expect(await mark("")).toEqual({ status: "ok", mark: null });
    expect((await service.getPlan(plan.id))!.marks).toEqual([]);
  });

  it("[AC-HWK-01.6] a choice task takes only an option on its board, spelled exactly", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    const mark = (value: string) => service.setMark(plan.id, { taskId: tasks[1]!.id, day: "2026-12-08", value }, LA);
    expect(await mark("Writing")).toMatchObject({ status: "ok", mark: { value: "Writing" } });
    expect(await mark("Painting")).toEqual({ status: "bad_choice" });
    expect(await mark("writing")).toEqual({ status: "bad_choice" });
    expect((await service.getPlan(plan.id))!.marks).toEqual([{ taskId: tasks[1]!.id, day: "2026-12-08", value: "Writing", doneOn: "2026-12-09" }]); // the refusals changed nothing
  });

  it("[AC-HWK-01.6] a day the plan does not cover is refused: outside the dates, a weekend, a break", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    await service.setOffDay(plan.id, "2026-12-09", true);
    for (const day of ["2026-12-04", "2026-12-12", "2026-12-09", "2026-12-21"]) {
      expect(await service.setMark(plan.id, { taskId: tasks[0]!.id, day, value: "A made-up book" }, LA), day).toEqual({ status: "not_a_plan_day" });
    }
    expect((await service.getPlan(plan.id))!.marks).toEqual([]);
  });

  it("[AC-HWK-01.6] a day in the future is refused, today and earlier days are allowed, and today follows the person's time zone", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    const mark = (day: string, zone?: string) => service.setMark(plan.id, { taskId: tasks[0]!.id, day, value: "A made-up book" }, zone);
    expect((await mark("2026-12-10", LA)).status).toBe("future_day"); // Wednesday evening in Los Angeles: Thursday has not started
    expect((await mark("2026-12-09", LA)).status).toBe("ok"); // today
    expect((await mark("2026-12-07", LA)).status).toBe("ok"); // earlier
    expect((await mark("2026-12-10", AUCKLAND)).status).toBe("ok"); // already Thursday in Auckland
    expect((await mark("2026-12-11", AUCKLAND)).status).toBe("future_day");
    expect((await mark("2026-12-11", "Not/AZone")).status).toBe("future_day"); // an unknown zone falls back to the default zone
  });

  it("[AC-HWK-01.6] a task that is not in this plan answers 'not_found', even one that exists in another plan of the same person", async () => {
    const { service, create } = setup();
    const first = await create();
    const second = await create({ name: "Another packet" });
    expect(await service.setMark(first.plan.id, { taskId: second.tasks[0]!.id, day: "2026-12-08", value: "A made-up book" }, LA)).toEqual({ status: "not_found" });
    expect(await service.setMark(first.plan.id, { taskId: 99999, day: "2026-12-08", value: "A made-up book" }, LA)).toEqual({ status: "not_found" });
  });

  it("[AC-HWK-01.6] two taps on the same day leave one mark", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    const tap = () => service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" }, LA);
    await Promise.all([tap(), tap()]);
    expect((await service.getPlan(plan.id))!.marks).toHaveLength(1);
  });
});

describe("one person cannot reach another's plan", () => {
  it("[AC-HWK-01.7] reading, renaming, tasks, breaks and marks all answer 'not found' for a plan that is someone else's", async () => {
    const { service, repo, create } = setup();
    const { plan, tasks } = await create();
    await service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-08", value: "A made-up book" }, LA);
    repo.as(2);
    expect(await service.listPlans()).toEqual([]);
    expect(await service.getPlan(plan.id)).toBeUndefined();
    expect(await service.renamePlan(plan.id, "Mine now")).toBeUndefined();
    expect(await service.addTask(plan.id, { kind: "title", title: "Sneaky" })).toEqual({ status: "not_found" });
    expect(await service.renameTask(plan.id, tasks[0]!.id, "Sneaky")).toBeUndefined();
    expect(await service.removeTask(plan.id, tasks[0]!.id)).toBe("not_found");
    expect(await service.reorderTasks(plan.id, tasks.map((t) => t.id))).toEqual({ status: "not_found" });
    expect(await service.setOffDay(plan.id, "2026-12-08", true)).toBe("not_found");
    expect(await service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-08", value: "Changed" }, LA)).toEqual({ status: "not_found" });
    repo.as(1);
    expect((await service.getPlan(plan.id))!.marks[0]!.value).toBe("A made-up book"); // nothing was touched
    expect((await service.getPlan(plan.id))!.plan.name).toBe("Winter packet");
  });

  it("[AC-HWK-01.7] each person's plan limit and list are their own", async () => {
    const { service, repo, create } = setup();
    for (let i = 0; i < HOMEWORK_LIMITS.maxPlans; i++) await create({ name: `Plan ${i}` });
    repo.as(2);
    expect((await service.createPlan(request())).status).toBe("created");
    expect(await service.listPlans()).toHaveLength(1);
  });
});

describe("the day a mark was recorded (HWK-02)", () => {
  it("[AC-HWK-02.3] a mark carries the person's own day as the day it was recorded, so an earlier day marked later says it was made up", async () => {
    const { service, create } = setup();
    const { plan, tasks } = await create();
    const la = await service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-07", value: "A made-up book" }, LA);
    expect(la).toMatchObject({ status: "ok", mark: { day: "2026-12-07", doneOn: "2026-12-09" } });
    const nz = await service.setMark(plan.id, { taskId: tasks[1]!.id, day: "2026-12-07", value: "Math" }, AUCKLAND);
    expect(nz).toMatchObject({ status: "ok", mark: { doneOn: "2026-12-10" } });
  });

  it("[AC-HWK-02.3] changing a mark keeps the date it was first recorded, and clearing it then marking again records a new date", async () => {
    const repo = fakeHomeworkRepo();
    let now = NOW;
    const service = createHomeworkService(repo, { now: () => now });
    const made = await service.createPlan(request());
    if (made.status !== "created") throw new Error("setup failed");
    const { plan, tasks } = made.detail;
    const mark = (value: string) => service.setMark(plan.id, { taskId: tasks[0]!.id, day: "2026-12-07", value }, LA);
    await mark("A made-up book");
    now = new Date("2026-12-11T18:00:00Z");
    expect(await mark("A fixed typo")).toMatchObject({ mark: { value: "A fixed typo", doneOn: "2026-12-09" } });
    await mark("");
    expect(await mark("Marked again")).toMatchObject({ mark: { doneOn: "2026-12-11" } });
  });
});


describe("copying a plan", () => {
  const dates = { name: "Spring packet", startDate: "2027-01-04", dueDate: "2027-01-15", weekdays: [1, 2, 3, 4, 5] };

  async function markedPlan() {
    const ctx = setup();
    const detail = await ctx.create();
    const [book, board] = detail.tasks;
    await ctx.service.setMark(detail.plan.id, { taskId: book!.id, day: "2026-12-07", value: "Charlotte's Web" }, LA);
    await ctx.service.setMark(detail.plan.id, { taskId: board!.id, day: "2026-12-07", value: "Math" }, LA);
    await ctx.service.setMark(detail.plan.id, { taskId: book!.id, day: "2026-12-08", value: "Chapter 2" }, LA);
    await ctx.service.setMark(detail.plan.id, { taskId: board!.id, day: "2026-12-08", value: "Reading" }, LA);
    await ctx.service.setOffDay(detail.plan.id, "2026-12-14", true);
    return { ...ctx, detail };
  }

  it("[AC-HWK-03.1] brings the tasks and choice options across in order, with new ids, and no marks, no breaks and nothing owed", async () => {
    const { service, detail } = await markedPlan();
    const outcome = await service.copyPlan(detail.plan.id, dates);
    if (outcome.status !== "created") throw new Error(outcome.status);
    expect(outcome.detail.plan).toMatchObject(dates);
    expect(outcome.detail.plan.id).not.toBe(detail.plan.id);
    expect(outcome.detail.tasks.map(({ kind, title, options }) => ({ kind, title, options }))).toEqual(detail.tasks.map(({ kind, title, options }) => ({ kind, title, options })));
    expect(outcome.detail.tasks[1]).toMatchObject({ options: ["Reading", "Writing", "Math"] });
    expect(outcome.detail.tasks.map((t) => t.id)).not.toEqual(detail.tasks.map((t) => t.id));
    expect(outcome.detail.marks).toEqual([]);
    expect(outcome.detail.offDays).toEqual([]);
    // the original is untouched
    const original = (await service.getPlan(detail.plan.id))!;
    expect(original.marks).toHaveLength(4);
    expect(original.offDays).toEqual(["2026-12-14"]);
    const copy = (await service.listPlans(LA)).find((p) => p.id === outcome.detail.plan.id)!;
    expect(copy).toMatchObject({ done: 0, madeUp: 0, owed: 0, finished: false });
  });

  it("[AC-HWK-03.1] the copy's own dates and weekdays are used, not the original's", async () => {
    const { service, detail } = await markedPlan();
    const outcome = await service.copyPlan(detail.plan.id, { name: "Short", startDate: "2027-02-01", dueDate: "2027-02-05", weekdays: [2, 4] });
    expect(outcome.status === "created" && outcome.detail.plan).toMatchObject({ startDate: "2027-02-01", dueDate: "2027-02-05", weekdays: [2, 4] });
  });

  it("[AC-HWK-03.1] bad dates or a pattern with no covered day are refused as in a new plan, and no plan is created", async () => {
    const { service, repo, detail } = await markedPlan();
    expect(await service.copyPlan(detail.plan.id, { ...dates, startDate: "2027-01-15", dueDate: "2027-01-04" })).toEqual({ status: "invalid_plan", reason: "bad_dates" });
    expect(await service.copyPlan(detail.plan.id, { ...dates, startDate: "2027-01-04", dueDate: "2027-01-05", weekdays: [0, 6] })).toEqual({ status: "invalid_plan", reason: "no_days" });
    expect(repo.plans).toHaveLength(1);
  });

  it("[AC-HWK-03.1] with the most plans already made it is refused, and there are still that many", async () => {
    const { service, repo, detail } = await markedPlan();
    for (let i = 1; i < HOMEWORK_LIMITS.maxPlans; i++) await service.createPlan(request({ name: `Plan ${i}` }));
    expect(repo.plans).toHaveLength(HOMEWORK_LIMITS.maxPlans);
    expect(await service.copyPlan(detail.plan.id, dates)).toEqual({ status: "plan_limit" });
    expect(repo.plans).toHaveLength(HOMEWORK_LIMITS.maxPlans);
  });

  it("[AC-HWK-03.2] another person's plan, or one that does not exist, is not found, and nothing is created", async () => {
    const { service, repo, detail } = await markedPlan();
    repo.as(2);
    expect(await service.copyPlan(detail.plan.id, dates)).toEqual({ status: "not_found" });
    expect(await service.copyPlan(9999, dates)).toEqual({ status: "not_found" });
    // not found wins even when the dates are bad, so a refusal never confirms that someone else's plan exists
    expect(await service.copyPlan(detail.plan.id, { ...dates, startDate: "2027-01-15", dueDate: "2027-01-04" })).toEqual({ status: "not_found" });
    expect(repo.plans).toHaveLength(1);
    expect(repo.tasks).toHaveLength(2);
  });
});

describe("the plans list", () => {
  it("[AC-HWK-03.3] current plans come first (soonest due first), then finished plans (latest due first)", async () => {
    const { service, create } = setup();
    const lateFinished = await create({ name: "Finished late", startDate: "2026-11-02", dueDate: "2026-12-08" });
    const earlyFinished = await create({ name: "Finished early", startDate: "2026-10-05", dueDate: "2026-10-30" });
    const dueToday = await create({ name: "Due today", startDate: "2026-12-01", dueDate: "2026-12-09" });
    const later = await create({ name: "Due later", startDate: "2026-12-07", dueDate: "2026-12-31" });
    const notStarted = await create({ name: "Not started", startDate: "2027-01-04", dueDate: "2027-01-15" });
    const list = await service.listPlans(LA);
    expect(list.map((p) => p.id)).toEqual([dueToday, later, notStarted, lateFinished, earlyFinished].map((d) => d.plan.id));
    expect(list.map((p) => p.finished)).toEqual([false, false, false, true, true]);
  });

  it("[AC-HWK-03.3] each plan shows how many days were done, made up and are still owed, matching its own page", async () => {
    const { repo, create } = setup();
    const onMonday = createHomeworkService(repo, { now: () => new Date("2026-12-07T18:00:00Z") });
    const onWednesday = createHomeworkService(repo, { now: () => NOW });
    const detail = await create(); // Mon 7 to Fri 18 Dec, two tasks
    const fill = (service: typeof onMonday, day: string) =>
      Promise.all(detail.tasks.map((t) => service.setMark(detail.plan.id, { taskId: t.id, day, value: t.kind === "choice" ? "Math" : "Chapter" }, LA)));
    await fill(onMonday, "2026-12-07"); // Monday, ticked on Monday: done
    // Tuesday is never ticked: owed. Wednesday is today and not ticked yet: neither owed nor done.
    expect((await onWednesday.listPlans(LA))[0]).toMatchObject({ done: 1, madeUp: 0, owed: 1, finished: false });
    await fill(onWednesday, "2026-12-08"); // Tuesday ticked on Wednesday: made up
    const [plan] = await onWednesday.listPlans(LA);
    expect(plan).toMatchObject({ done: 1, madeUp: 1, owed: 0 });
    const page = (await onWednesday.getPlan(detail.plan.id))!;
    expect(page.marks).toHaveLength(4);
  });

  it("[AC-HWK-03.3] a plan due on the 9th is current in Los Angeles that evening, finished in Auckland, and the setting moves it between the groups", async () => {
    const { service, create } = setup();
    await create({ name: "Due the 9th", startDate: "2026-12-01", dueDate: "2026-12-09" });
    await create({ name: "Due the 18th" });
    expect((await service.listPlans(LA)).map((p) => [p.name, p.finished])).toEqual([["Due the 9th", false], ["Due the 18th", false]]);
    expect((await service.listPlans(AUCKLAND)).map((p) => [p.name, p.finished])).toEqual([["Due the 18th", false], ["Due the 9th", true]]);
  });

  it("[AC-HWK-03.3] a finished plan is never removed and can still be opened with all its marks", async () => {
    const { service, create } = setup();
    const old = await create({ name: "Old packet", startDate: "2026-11-02", dueDate: "2026-11-13" });
    await service.setMark(old.plan.id, { taskId: old.tasks[0]!.id, day: "2026-11-02", value: "Chapter 1" }, LA);
    expect((await service.listPlans(LA)).map((p) => p.name)).toEqual(["Old packet"]);
    expect((await service.getPlan(old.plan.id))!.marks).toHaveLength(1);
  });

  it("[AC-HWK-03.3] a made-up day is counted as made up, not done and not owed", async () => {
    const { repo, create } = setup();
    const service = createHomeworkService(repo, { now: () => new Date("2026-12-11T18:00:00Z") });
    const detail = await create({ startDate: "2026-12-07", dueDate: "2026-12-18" });
    const day = "2026-12-08";
    for (const t of detail.tasks) await service.setMark(detail.plan.id, { taskId: t.id, day, value: t.kind === "choice" ? "Math" : "x" }, LA);
    expect((await service.listPlans(LA))[0]).toMatchObject({ done: 0, madeUp: 1, owed: 3 });
  });
});

describe("deleting a plan", () => {
  it("[AC-HWK-03.4] removes the plan with its tasks, breaks and marks, and leaves the person's other plans alone", async () => {
    const { service, repo, create } = setup();
    const doomed = await create({ name: "Doomed" });
    const kept = await create({ name: "Kept" });
    await service.setMark(doomed.plan.id, { taskId: doomed.tasks[0]!.id, day: "2026-12-07", value: "Chapter" }, LA);
    await service.setMark(kept.plan.id, { taskId: kept.tasks[0]!.id, day: "2026-12-07", value: "Chapter" }, LA);
    await service.setOffDay(doomed.plan.id, "2026-12-14", true);
    expect(await service.deletePlan(doomed.plan.id)).toBe(true);
    expect(await service.getPlan(doomed.plan.id)).toBeUndefined();
    expect(repo.tasks.filter((t) => t.planId === doomed.plan.id)).toEqual([]);
    expect(repo.marks.filter((m) => m.planId === doomed.plan.id)).toEqual([]);
    expect(repo.off.filter((o) => o.planId === doomed.plan.id)).toEqual([]);
    expect((await service.getPlan(kept.plan.id))!.marks).toHaveLength(1);
    expect(repo.tasks).toHaveLength(2);
  });

  it("[AC-HWK-03.4] deleting twice says not found the second time, and another person's plan is not found and stays", async () => {
    const { service, repo, create } = setup();
    const detail = await create();
    repo.as(2);
    expect(await service.deletePlan(detail.plan.id)).toBe(false);
    repo.as(1);
    expect(await service.getPlan(detail.plan.id)).toBeDefined();
    expect(await service.deletePlan(detail.plan.id)).toBe(true);
    expect(await service.deletePlan(detail.plan.id)).toBe(false);
  });
});

describe("a pick-at-least-one group (HWK-04)", () => {
  const packet = request({
    tasks: [
      { kind: "title", title: "Read and log the book" },
      { kind: "choice", title: "Math", options: ["Add", "Subtract"], pickOne: true },
      { kind: "choice", title: "Art", options: ["Draw", "Map"], pickOne: true },
    ],
  });

  async function packetPlan() {
    const { service } = setup();
    const outcome = await service.createPlan(packet);
    if (outcome.status !== "created") throw new Error(outcome.status);
    const [log, math, art] = outcome.detail.tasks;
    return { service, planId: outcome.detail.plan.id, log: log!, math: math!, art: art!, detail: outcome.detail };
  }

  it("keeps the group setting on each task, and a task that says nothing is not in it", async () => {
    const { detail } = await packetPlan();
    expect(detail.tasks.map((t) => t.pickOne)).toEqual([false, true, true]);
  });

  it("counts a past day as done with the required task and one of the group, and as owed with the required task alone", async () => {
    const { service, planId, log, math, art } = await packetPlan();
    // Monday 12-07: the log and Art. Tuesday 12-08: the log alone. NOW is Wednesday 12-09, so both days have passed (and marks made now count as made up).
    await service.setMark(planId, { taskId: log.id, day: "2026-12-07", value: "A book" }, LA);
    await service.setMark(planId, { taskId: art.id, day: "2026-12-07", value: "Draw" }, LA);
    await service.setMark(planId, { taskId: log.id, day: "2026-12-08", value: "A book" }, LA);
    expect((await service.listPlans(LA))[0]).toMatchObject({ madeUp: 1, owed: 1 });
    await service.setMark(planId, { taskId: math.id, day: "2026-12-08", value: "Add" }, LA);
    await service.setMark(planId, { taskId: art.id, day: "2026-12-08", value: "Map" }, LA);
    expect((await service.listPlans(LA))[0]).toMatchObject({ madeUp: 2, owed: 0 });
  });

  it("brings the group setting across when a plan is copied", async () => {
    const { service, planId } = await packetPlan();
    const outcome = await service.copyPlan(planId, { name: "Next", startDate: "2027-02-01", dueDate: "2027-02-05", weekdays: [1, 2, 3, 4, 5] });
    expect(outcome.status === "created" && outcome.detail.tasks.map((t) => t.pickOne)).toEqual([false, true, true]);
  });
});
