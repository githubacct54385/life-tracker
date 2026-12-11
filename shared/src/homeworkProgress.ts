// Missed days, what is owed, and the "will it fit" check for a homework plan (HWK-02). Pure: the person's own "today" is passed in, so a time
// zone setting only changes which date that is. Everything is worked out from what is stored, so nothing here can drift from the marks.
import { planCalendar, type PlanDates } from "./homework.js";

/** What progress needs to know about a mark: which task and day it is for, and the day it was recorded. */
export interface ProgressMark {
  taskId: number;
  day: string;
  doneOn: string;
}

/**
 * `done`: every task was marked on or before its own day. `madeUp`: every task is marked, and the last one was recorded on a later day.
 * `missed`: the day has passed and a task is still not marked. `today` and `future` are never missed.
 */
export type DayState = "done" | "madeUp" | "missed" | "today" | "future";

export interface DayProgress {
  date: string;
  state: DayState;
  /** Every task has a mark, whatever the state. */
  complete: boolean;
  /** For `madeUp`: the day the last missing task was recorded. */
  madeUpOn?: string;
  /** How many of the day's items are done, out of `total`. The "pick at least one" group is one item, done when any of its tasks is marked. */
  count: number;
  total: number;
}

export interface HomeworkProgress {
  /** Every covered day (in the pattern and not switched off), oldest first. */
  days: DayProgress[];
  /** The missed days that have not been made up, oldest first. */
  owed: string[];
  madeUp: { date: string; on: string }[];
  /** Covered days from today (if it is covered) through the due date. */
  daysLeft: number;
  /** The due date has passed and something is still owed. */
  overdue: boolean;
  /** Before the due date, more is owed than there are covered days left. */
  wontFit: boolean;
}

/**
 * `taskIds` are all the plan's tasks. `pickIds` (HWK-04) are those of them in the "pick at least one" group: a day is complete when every
 * other task is marked and, if there is a group, at least one of its tasks is. With no group the rule is the old one: every task.
 */
export function homeworkProgress(plan: PlanDates & { dueDate: string }, offDays: readonly string[], taskIds: readonly number[], marks: readonly ProgressMark[], today: string, pickIds: readonly number[] = []): HomeworkProgress {
  const days: DayProgress[] = [];
  for (const { date, covered } of planCalendar(plan, offDays)) {
    if (!covered) continue;
    const forDay = marks.filter((m) => m.day === date && taskIds.includes(m.taskId));
    const marked = (id: number) => forDay.some((m) => m.taskId === id);
    const group = taskIds.filter((id) => pickIds.includes(id));
    const required = taskIds.filter((id) => !group.includes(id));
    const total = required.length + (group.length > 0 ? 1 : 0);
    const count = required.filter(marked).length + (group.some(marked) ? 1 : 0);
    const complete = taskIds.every((id) => group.includes(id) || marked(id)) && (group.length === 0 || group.some(marked));
    if (date >= today) {
      days.push({ date, state: date === today ? "today" : "future", complete, count, total });
    } else if (!complete) {
      days.push({ date, state: "missed", complete, count, total });
    } else {
      const last = forDay.reduce((latest, m) => (m.doneOn > latest ? m.doneOn : latest), date);
      days.push(last > date ? { date, state: "madeUp", complete, madeUpOn: last, count, total } : { date, state: "done", complete, count, total });
    }
  }
  const owed = days.filter((d) => d.state === "missed").map((d) => d.date);
  const daysLeft = days.filter((d) => d.date >= today && d.date <= plan.dueDate).length;
  const ended = today > plan.dueDate;
  return {
    days,
    owed,
    madeUp: days.filter((d) => d.state === "madeUp").map((d) => ({ date: d.date, on: d.madeUpOn! })),
    daysLeft,
    overdue: ended && owed.length > 0,
    wontFit: !ended && owed.length > daysLeft,
  };
}

/** The counts the plans list shows (HWK-03). A plan is finished once today is after its due date; it stays in the list and can still be opened. */
export function summarizeProgress(dueDate: string, progress: HomeworkProgress, today: string): { finished: boolean; done: number; madeUp: number; owed: number } {
  return { finished: today > dueDate, done: progress.days.filter((d) => d.state === "done").length, madeUp: progress.madeUp.length, owed: progress.owed.length };
}
