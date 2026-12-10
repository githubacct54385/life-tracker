import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addDays,
  checkPlanShape,
  coveredDays,
  daysBetween,
  HOMEWORK_LIMITS,
  isRealDate,
  planCalendar,
  planDetailSchema,
  weekdayOf,
  weekdaysFromMask,
  weekdaysToMask,
} from "./homework";
import { addTaskRequestSchema, createPlanRequestSchema, markRequestSchema, taskInputSchema } from "./homeworkRequests";

// Synthetic plans only. 2026-12-07 is a Monday.
const MON_FRI = [1, 2, 3, 4, 5];
const plan = (over: Partial<{ startDate: string; dueDate: string; weekdays: number[] }> = {}) => ({ startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: MON_FRI, ...over });
const choice = { kind: "choice" as const, title: "Choice board", options: ["Reading", "Writing", "Math"] };

describe("dates", () => {
  it("[AC-HWK-01.2] knows a real calendar date from one that only looks like one", () => {
    expect(isRealDate("2026-12-07")).toBe(true);
    expect(isRealDate("2028-02-29")).toBe(true); // a leap day
    for (const bad of ["2026-02-29", "2026-13-01", "2026-00-10", "2026-12-32", "2026-1-5", "12/07/2026", "", "2026-12-07T00:00:00Z"]) expect(isRealDate(bad), bad).toBe(false);
  });

  it("[AC-HWK-01.5] adds days across month and year ends, and finds the weekday", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-12-07", "2026-12-18")).toBe(11);
    expect(weekdayOf("2026-12-07")).toBe(1); // Monday
    expect(weekdayOf("2026-12-13")).toBe(0); // Sunday
  });

  it("[AC-HWK-01.5] a seeded loop: adding then subtracting a number of days returns the date, and the weekday moves by the same number modulo seven", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 20_000 }), fc.integer({ min: -4000, max: 4000 }), (offset, n) => {
        const date = addDays("2000-01-01", offset);
        expect(addDays(addDays(date, n), -n)).toBe(date);
        expect((weekdayOf(addDays(date, n)) - weekdayOf(date) - n) % 7 === 0).toBe(true);
        expect(daysBetween(date, addDays(date, n))).toBe(n);
      }),
    );
  });
});

describe("the weekday pattern", () => {
  it("[AC-HWK-01.2] turns a list of weekdays into a number and back, sorted and without repeats", () => {
    expect(weekdaysToMask([5, 1, 3, 1])).toBe(0b0101010);
    expect(weekdaysFromMask(weekdaysToMask([5, 1, 3, 1]))).toEqual([1, 3, 5]);
    fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 0, max: 6 })), (days) => {
        expect(weekdaysFromMask(weekdaysToMask(days))).toEqual([...days].sort((a, b) => a - b));
      }),
    );
  });
});

describe("checkPlanShape", () => {
  it("[AC-HWK-01.2] accepts a normal plan and a plan of one day", () => {
    expect(checkPlanShape(plan())).toBeUndefined();
    expect(checkPlanShape(plan({ startDate: "2026-12-07", dueDate: "2026-12-07" }))).toBeUndefined(); // a Monday, one day long
  });

  it("[AC-HWK-01.2] refuses a due date before the start", () => {
    expect(checkPlanShape(plan({ startDate: "2026-12-10", dueDate: "2026-12-09" }))).toBe("bad_dates");
  });

  it("[AC-HWK-01.2] refuses a plan longer than 366 days, and accepts exactly 366", () => {
    expect(checkPlanShape(plan({ startDate: "2026-01-01", dueDate: addDays("2026-01-01", 365) }))).toBeUndefined();
    expect(checkPlanShape(plan({ startDate: "2026-01-01", dueDate: addDays("2026-01-01", 366) }))).toBe("too_long");
  });

  it("[AC-HWK-01.2] refuses a pattern with no day inside the dates (a Saturday-only pattern over Monday to Friday)", () => {
    expect(checkPlanShape(plan({ startDate: "2026-12-07", dueDate: "2026-12-11", weekdays: [6] }))).toBe("no_days");
    expect(checkPlanShape(plan({ startDate: "2026-12-07", dueDate: "2026-12-12", weekdays: [6] }))).toBeUndefined(); // Saturday the 12th is inside
  });
});

describe("planCalendar and coveredDays", () => {
  it("[AC-HWK-01.3][AC-HWK-01.5] lists every date, marks the pattern days, and takes the breaks out of the covered days", () => {
    const calendar = planCalendar(plan({ dueDate: "2026-12-13" }), ["2026-12-09"]);
    expect(calendar).toHaveLength(7);
    expect(calendar.find((d) => d.date === "2026-12-09")).toEqual({ date: "2026-12-09", weekday: 3, inPattern: true, off: true, covered: false });
    expect(calendar.find((d) => d.date === "2026-12-12")).toMatchObject({ inPattern: false, covered: false }); // a Saturday
    expect(coveredDays(plan({ dueDate: "2026-12-13" }), ["2026-12-09"])).toEqual(["2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11"]);
  });

  it("[AC-HWK-01.3] a break outside the dates or on a day the pattern does not cover changes nothing", () => {
    expect(coveredDays(plan({ dueDate: "2026-12-11" }), ["2027-01-01", "2026-12-12"])).toHaveLength(5);
  });
});

describe("request shapes", () => {
  const base = { name: "  Winter packet ", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [5, 1, 1, 3], tasks: [{ kind: "title", title: "Book log" }, choice] };

  it("[AC-HWK-01.2][AC-HWK-01.4] trims the name, sorts and de-duplicates the weekdays, and accepts a title task and a choice board together", () => {
    const parsed = createPlanRequestSchema.parse(base);
    expect(parsed.name).toBe("Winter packet");
    expect(parsed.weekdays).toEqual([1, 3, 5]);
    expect(parsed.tasks).toHaveLength(2);
  });

  it("[AC-HWK-01.2] refuses a blank or too long name, a date that is not a date, no weekdays, and a weekday out of range", () => {
    const bad = (over: object) => createPlanRequestSchema.safeParse({ ...base, ...over }).success;
    expect(bad({ name: "   " })).toBe(false);
    expect(bad({ name: "x".repeat(HOMEWORK_LIMITS.planName + 1) })).toBe(false);
    expect(bad({ name: "x".repeat(HOMEWORK_LIMITS.planName) })).toBe(true);
    expect(bad({ startDate: "2026-02-30" })).toBe(false);
    expect(bad({ weekdays: [] })).toBe(false);
    expect(bad({ weekdays: [7] })).toBe(false);
    expect(bad({ weekdays: [-1] })).toBe(false);
  });

  it("[AC-HWK-01.4] a plan has between one and eight tasks", () => {
    const task = { kind: "title", title: "Book log" };
    expect(createPlanRequestSchema.safeParse({ ...base, tasks: [] }).success).toBe(false);
    expect(createPlanRequestSchema.safeParse({ ...base, tasks: Array.from({ length: 8 }, () => task) }).success).toBe(true);
    expect(createPlanRequestSchema.safeParse({ ...base, tasks: Array.from({ length: 9 }, () => task) }).success).toBe(false);
  });

  it("[AC-HWK-01.4] a choice board needs two to twelve different options of up to 40 characters, and a title task takes no options", () => {
    const board = (options: string[]) => addTaskRequestSchema.safeParse({ kind: "choice", title: "Board", options }).success;
    expect(board(["Reading"])).toBe(false);
    expect(board(["Reading", "Writing"])).toBe(true);
    expect(board(["Reading", "reading"])).toBe(false); // the same option twice, whatever the letter case
    expect(board(["Reading", " Reading "])).toBe(false); // or with spaces around it
    expect(board(["Reading", ""])).toBe(false);
    expect(board(["Reading", "x".repeat(HOMEWORK_LIMITS.optionLength + 1)])).toBe(false);
    expect(board(Array.from({ length: 12 }, (_, i) => `Option ${i}`))).toBe(true);
    expect(board(Array.from({ length: 13 }, (_, i) => `Option ${i}`))).toBe(false);
    expect(addTaskRequestSchema.safeParse({ kind: "title", title: "Book log", options: ["a", "b"] }).success).toBe(true); // extra keys are dropped, not kept
    expect(addTaskRequestSchema.parse({ kind: "title", title: "Book log", options: ["a", "b"] })).toEqual({ kind: "title", title: "Book log" });
  });

  it("[AC-HWK-01.6] a mark is a task, a real day and a value of up to 120 characters; blank means clear", () => {
    expect(markRequestSchema.parse({ taskId: 3, day: "2026-12-08", value: "  Charlotte's Web " })).toEqual({ taskId: 3, day: "2026-12-08", value: "Charlotte's Web" });
    expect(markRequestSchema.parse({ taskId: 3, day: "2026-12-08", value: "   " }).value).toBe("");
    expect(markRequestSchema.safeParse({ taskId: 3, day: "2026-12-08", value: "x".repeat(121) }).success).toBe(false);
    expect(markRequestSchema.safeParse({ taskId: 3, day: "2026-12-08", value: "x".repeat(120) }).success).toBe(true);
    expect(markRequestSchema.safeParse({ taskId: 0, day: "2026-12-08", value: "a" }).success).toBe(false);
    expect(markRequestSchema.safeParse({ taskId: 3, day: "2026-12-80", value: "a" }).success).toBe(false);
  });

  it("[AC-HWK-01.5] the plan detail shape carries the plan, its tasks, the breaks and the marks", () => {
    const detail = {
      plan: { id: 1, name: "Winter packet", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: MON_FRI },
      tasks: [{ id: 1, kind: "title", title: "Book log", options: null, pickOne: false }, { id: 2, kind: "choice", title: "Choice board", options: ["Reading", "Writing"], pickOne: true }],
      offDays: ["2026-12-09"],
      marks: [{ taskId: 1, day: "2026-12-07", value: "A made-up book", doneOn: "2026-12-09" }],
    };
    expect(planDetailSchema.parse(detail)).toEqual(detail);
    expect(planDetailSchema.safeParse({ ...detail, tasks: [{ id: 2, kind: "choice", title: "Board", options: null, pickOne: false }] }).success).toBe(false); // a board always has options
  });

  it("a task input may say it is in the pick-at-least-one group, and by default it is not", () => {
    expect(taskInputSchema.parse({ kind: "choice", title: "Math", options: ["Add", "Subtract"], pickOne: true }).pickOne).toBe(true);
    expect(taskInputSchema.parse({ kind: "title", title: "Book log" }).pickOne).toBeUndefined();
    expect(taskInputSchema.safeParse({ kind: "title", title: "Book log", pickOne: "yes" }).success).toBe(false);
  });
});
