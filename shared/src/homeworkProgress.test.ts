import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays } from "./homework";
import { homeworkProgress, summarizeProgress, type ProgressMark } from "./homeworkProgress";

// Synthetic plans only. 2026-12-07 is a Monday. The plan runs Monday to Friday, two weeks, with two tasks (ids 1 and 2).
const PLAN = { startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5] };
const TASKS = [1, 2];
const done = (day: string, doneOn = day): ProgressMark[] => TASKS.map((taskId) => ({ taskId, day, doneOn }));
const run = (today: string, marks: ProgressMark[] = [], offDays: string[] = [], tasks = TASKS, plan = PLAN) => homeworkProgress(plan, offDays, tasks, marks, today);

describe("missed days", () => {
  it("[AC-HWK-02.1] a covered day that has passed with no task done is missed, and today and later days are not", () => {
    const p = run("2026-12-09");
    expect(p.days.filter((d) => d.state === "missed").map((d) => d.date)).toEqual(["2026-12-07", "2026-12-08"]);
    expect(p.days.find((d) => d.date === "2026-12-09")!.state).toBe("today");
    expect(p.days.find((d) => d.date === "2026-12-10")!.state).toBe("future");
    expect(p.owed).toEqual(["2026-12-07", "2026-12-08"]);
  });

  it("[AC-HWK-02.1] today is covered but nothing is done: not missed, not owed, and it becomes missed only once the day has passed", () => {
    expect(run("2026-12-07").owed).toEqual([]);
    expect(run("2026-12-07").days[0]!.state).toBe("today");
    expect(run("2026-12-08").owed).toEqual(["2026-12-07"]);
  });

  it("[AC-HWK-02.1] a day with no tasks is never missed", () => {
    expect(run("2026-12-18", [], [], []).owed).toEqual([]);
  });

  it("[AC-HWK-02.1] partly done is still missed: a day is owed until every task is done", () => {
    const partly: ProgressMark[] = [{ taskId: 1, day: "2026-12-07", doneOn: "2026-12-07" }];
    expect(run("2026-12-08", partly).owed).toEqual(["2026-12-07"]);
    expect(run("2026-12-08", done("2026-12-07")).owed).toEqual([]);
  });

  it("[AC-HWK-02.1] days outside the pattern are not part of the progress at all", () => {
    expect(run("2026-12-14").days.map((d) => d.date)).not.toContain("2026-12-12");
  });
});

describe("made up", () => {
  it("[AC-HWK-02.3] a missed day whose tasks are all done on a later day stops being owed and says when it was made up", () => {
    const marks = done("2026-12-07", "2026-12-12"); // a Saturday: make-up on a day the plan does not cover
    const p = run("2026-12-14", marks);
    expect(p.owed).not.toContain("2026-12-07");
    expect(p.days[0]).toMatchObject({ date: "2026-12-07", state: "madeUp", madeUpOn: "2026-12-12" });
    expect(p.madeUp).toEqual([{ date: "2026-12-07", on: "2026-12-12" }]);
  });

  it("[AC-HWK-02.3] a day done on its own day is done, not made up", () => {
    const p = run("2026-12-09", done("2026-12-07"));
    expect(p.days[0]!.state).toBe("done");
    expect(p.madeUp).toEqual([]);
  });

  it("[AC-HWK-02.3] the make-up date of a day finished in two goes is the date of the last task", () => {
    const marks: ProgressMark[] = [
      { taskId: 1, day: "2026-12-07", doneOn: "2026-12-07" },
      { taskId: 2, day: "2026-12-07", doneOn: "2026-12-10" },
    ];
    expect(run("2026-12-11", marks).days[0]).toMatchObject({ state: "madeUp", madeUpOn: "2026-12-10" });
  });

  it("[AC-HWK-02.3] clearing a mark on a made-up day makes it owed again, with no make-up date", () => {
    const marks = done("2026-12-07", "2026-12-10");
    expect(run("2026-12-11", marks).owed).not.toContain("2026-12-07");
    const cleared = marks.filter((m) => m.taskId !== 2);
    const p = run("2026-12-11", cleared);
    expect(p.owed).toContain("2026-12-07");
    expect(p.days[0]!.madeUpOn).toBeUndefined();
  });
});

describe("covered days left and the warning", () => {
  it("[AC-HWK-02.4][AC-HWK-02.5] owed zero: no warning and not overdue", () => {
    const p = run("2026-12-07");
    expect(p).toMatchObject({ owed: [], wontFit: false, overdue: false });
  });

  it("[AC-HWK-02.4][AC-HWK-02.5] counts today when it is covered, through the due date, and ignores breaks", () => {
    expect(run("2026-12-16").daysLeft).toBe(3); // Wed, Thu, Fri
    expect(run("2026-12-16", [], ["2026-12-17"]).daysLeft).toBe(2);
    expect(run("2026-12-12").daysLeft).toBe(5); // a Saturday: the next five weekdays
  });

  it("[AC-HWK-02.4][AC-HWK-02.5] the due date is today: today counts as one day left; one owed fits, two owed warn", () => {
    const one = run("2026-12-18", done("2026-12-17").concat(done("2026-12-16"), done("2026-12-15"), done("2026-12-14"), done("2026-12-11"), done("2026-12-10"), done("2026-12-09"), done("2026-12-08")));
    expect(one).toMatchObject({ daysLeft: 1, owed: ["2026-12-07"], wontFit: false });
    const two = run("2026-12-18", done("2026-12-17").concat(done("2026-12-16"), done("2026-12-15"), done("2026-12-14"), done("2026-12-11"), done("2026-12-10"), done("2026-12-09")));
    expect(two).toMatchObject({ daysLeft: 1, owed: ["2026-12-07", "2026-12-08"], wontFit: true });
  });

  it("[AC-HWK-02.4][AC-HWK-02.5] no covered days left: the warning says 0 left, and after the due date what is owed is overdue", () => {
    const friday = run("2026-12-18", done("2026-12-07").concat(done("2026-12-08"), done("2026-12-09"), done("2026-12-10"), done("2026-12-11"), done("2026-12-14"), done("2026-12-15"), done("2026-12-16")), ["2026-12-18"]);
    expect(friday).toMatchObject({ daysLeft: 0, owed: ["2026-12-17"], wontFit: true, overdue: false });
    const after = run("2026-12-21", done("2026-12-07"));
    expect(after.daysLeft).toBe(0);
    expect(after.overdue).toBe(true);
    expect(after.wontFit).toBe(false); // overdue is its own message, with no "days left" wording
    expect(after.owed).toHaveLength(9);
  });

  it("[AC-HWK-02.4][AC-HWK-02.5] a plan not started yet has nothing missed and every covered day left; one that ended with nothing owed is not overdue", () => {
    expect(run("2026-12-01")).toMatchObject({ owed: [], daysLeft: 10, wontFit: false, overdue: false });
    const all = Array.from({ length: 10 }, (_, i) => i).flatMap((i) => done(addDays("2026-12-07", i + Math.floor(i / 5) * 2)));
    expect(run("2026-12-21", all)).toMatchObject({ owed: [], overdue: false, wontFit: false });
  });
});

describe("a break after the fact, and the person's own today", () => {
  it("[AC-HWK-02.5] switching a missed day off stops it being owed at once, and switching it back on brings it back", () => {
    expect(run("2026-12-09", [], ["2026-12-07"]).owed).toEqual(["2026-12-08"]);
    expect(run("2026-12-09", [], []).owed).toEqual(["2026-12-07", "2026-12-08"]);
  });

  it("[AC-HWK-02.1][AC-HWK-02.5] the same marks give a different answer when the person's today is a day later", () => {
    const losAngeles = "2026-12-09";
    const tokyo = "2026-12-10";
    expect(run(losAngeles).owed).not.toContain("2026-12-09");
    expect(run(tokyo).owed).toContain("2026-12-09");
  });
});

describe("properties", () => {
  const dayArb = fc.integer({ min: 0, max: 13 }).map((n) => addDays("2026-12-07", n));
  const marksArb = fc.array(fc.record({ taskId: fc.constantFrom(1, 2), day: dayArb, doneOn: dayArb }), { maxLength: 30 });
  const offArb = fc.array(dayArb, { maxLength: 5 });
  const todayArb = fc.integer({ min: -3, max: 20 }).map((n) => addDays("2026-12-07", n));

  it("[AC-HWK-02.5] every covered day is in exactly one state, owed and made-up days never overlap, and today and later are never owed", () => {
    fc.assert(
      fc.property(marksArb, offArb, todayArb, (marks, off, today) => {
        const p = run(today, marks, off);
        const owed = new Set(p.owed);
        expect(p.madeUp.every((m) => !owed.has(m.date))).toBe(true);
        expect(p.owed.every((d) => d < today)).toBe(true);
        expect(p.days.every((d) => (d.state === "missed") === owed.has(d.date))).toBe(true);
        expect(p.days.map((d) => d.date)).toEqual([...p.days.map((d) => d.date)].sort());
      }),
    );
  });

  it("[AC-HWK-02.5] marking more never increases what is owed, and a break never adds a day", () => {
    fc.assert(
      fc.property(marksArb, marksArb, offArb, todayArb, (a, extra, off, today) => {
        expect(run(today, a.concat(extra), off).owed.length).toBeLessThanOrEqual(run(today, a, off).owed.length);
        expect(run(today, a, off.concat("2026-12-10")).owed.length).toBeLessThanOrEqual(run(today, a, off).owed.length);
      }),
    );
  });
});

describe("the counts in the plans list", () => {
  const counts = (today: string, marks: ProgressMark[] = []) => summarizeProgress(PLAN.dueDate, run(today, marks), today);

  it("[AC-HWK-03.3] a plan due today is still current, one due yesterday is finished, and one not started yet is current", () => {
    expect(counts("2026-12-18").finished).toBe(false);
    expect(counts("2026-12-19").finished).toBe(true);
    expect(counts("2026-12-01").finished).toBe(false);
  });

  it("[AC-HWK-03.3] counts the days done, made up and still owed, and they match the plan's own progress", () => {
    const marks = [...done("2026-12-07"), ...done("2026-12-08", "2026-12-10")];
    expect(counts("2026-12-11", marks)).toEqual({ finished: false, done: 1, madeUp: 1, owed: 2 });
    const p = run("2026-12-11", marks);
    expect([p.owed.length, p.madeUp.length]).toEqual([2, 1]);
  });

  it("[AC-HWK-03.3] a finished plan keeps what is still owed, and a plan with nothing marked owes every covered day", () => {
    expect(counts("2026-12-30")).toEqual({ finished: true, done: 0, madeUp: 0, owed: 10 });
  });
});

describe("a pick-at-least-one group", () => {
  // Task 1 is always required; tasks 2, 3 and 4 are the group (a reading log, and three categories of a choice board).
  const ALL = [1, 2, 3, 4];
  const GROUP = [2, 3, 4];
  const mark = (taskId: number, day = "2026-12-07"): ProgressMark => ({ taskId, day, doneOn: day });
  const owed = (marks: ProgressMark[]) => homeworkProgress(PLAN, [], ALL, marks, "2026-12-08", GROUP).owed;

  it("is done with the required task and one task of the group", () => {
    expect(owed([mark(1), mark(3)])).toEqual([]);
  });

  it("is done with the required task and several tasks of the group", () => {
    expect(owed([mark(1), mark(2), mark(4)])).toEqual([]);
  });

  it("is missed with the required task alone, or with the group alone", () => {
    expect(owed([mark(1)])).toEqual(["2026-12-07"]);
    expect(owed([mark(2), mark(3), mark(4)])).toEqual(["2026-12-07"]);
  });

  it("is made up when the last missing part is recorded on a later day", () => {
    const p = homeworkProgress(PLAN, [], ALL, [mark(1), { taskId: 3, day: "2026-12-07", doneOn: "2026-12-08" }], "2026-12-08", GROUP);
    expect(p.days[0]).toMatchObject({ state: "madeUp", madeUpOn: "2026-12-08" });
  });

  it("changes nothing for a plan with no group: every task is still required", () => {
    expect(homeworkProgress(PLAN, [], ALL, [mark(1), mark(2)], "2026-12-08").owed).toEqual(["2026-12-07"]);
    expect(homeworkProgress(PLAN, [], ALL, [mark(1), mark(2), mark(3), mark(4)], "2026-12-08", []).owed).toEqual([]);
  });

  it("a group of every task needs just one mark", () => {
    expect(homeworkProgress(PLAN, [], ALL, [mark(4)], "2026-12-08", ALL).owed).toEqual([]);
  });
});

describe("per-day counts (HWK-05)", () => {
  it("[AC-HWK-05.1] counts the tasks done out of all of them for a day", () => {
    const p = run("2026-12-09", [{ taskId: 1, day: "2026-12-07", doneOn: "2026-12-07" }]);
    expect(p.days[0]).toMatchObject({ count: 1, total: 2 });
    expect(p.days[1]).toMatchObject({ count: 0, total: 2 });
    expect(run("2026-12-09", done("2026-12-07")).days[0]).toMatchObject({ count: 2, total: 2 });
  });

  it("[AC-HWK-05.1] a pick-at-least-one group is one item, done when any of its tasks is", () => {
    const at = (marks: ProgressMark[]) => homeworkProgress(PLAN, [], [1, 2, 3], marks, "2026-12-09", [2, 3]).days[0]!;
    expect(at([])).toMatchObject({ count: 0, total: 2 });
    expect(at([{ taskId: 1, day: "2026-12-07", doneOn: "2026-12-07" }])).toMatchObject({ count: 1, total: 2, complete: false });
    expect(at([{ taskId: 1, day: "2026-12-07", doneOn: "2026-12-07" }, { taskId: 3, day: "2026-12-07", doneOn: "2026-12-07" }])).toMatchObject({ count: 2, total: 2, complete: true });
  });
});
