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

