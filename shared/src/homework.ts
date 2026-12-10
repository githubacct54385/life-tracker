// Homework plans (HWK-01): the dates and weekday rules, the checks a plan must pass, and the request and response shapes. Pure: no clock,
// no I/O. Dates are plain calendar dates ("YYYY-MM-DD"), never instants, so no time zone is involved until "today" is needed. Nothing here
// names a child: a plan has a name the parent chooses, and the page asks them not to use a child's full name.
import { z } from "zod";

export const HOMEWORK_LIMITS = {
  planName: 80,
  /** A plan lasts at most this many days, the first and the last day both counted. */
  maxSpanDays: 366,
  maxTasks: 8,
  taskTitle: 80,
  minOptions: 2,
  maxOptions: 12,
  optionLength: 40,
  /** What can be typed for a title task on one day. */
  markValue: 120,
  maxPlans: 50,
} as const;

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const DAY_MS = 86_400_000;
const utc = (date: string): number => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));

/** True for a real calendar date written exactly "YYYY-MM-DD" (so "2026-02-29" is false). */
export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const moment = new Date(utc(value));
  return !Number.isNaN(moment.getTime()) && moment.toISOString().slice(0, 10) === value;
}

/** The date `days` days after (or, when negative, before) `date`. */
export function addDays(date: string, days: number): string {
  return new Date(utc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`: positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** 0 for Sunday to 6 for Saturday. */
export function weekdayOf(date: string): number {
  return new Date(utc(date)).getUTCDay();
}

/** The weekdays as one number, one bit each (bit 0 is Sunday), which is how a plan stores its pattern. */
export function weekdaysToMask(days: readonly number[]): number {
  return days.reduce((mask, day) => mask | (1 << day), 0);
}

/** The weekdays in a stored pattern, Sunday first. */
export function weekdaysFromMask(mask: number): number[] {
  return [0, 1, 2, 3, 4, 5, 6].filter((day) => (mask & (1 << day)) !== 0);
}

export interface PlanDates {
  startDate: string;
  dueDate: string;
  weekdays: readonly number[];
}

export type PlanShapeProblem = "bad_dates" | "too_long" | "no_days";

/** Why a plan's dates and pattern cannot work, or undefined when they can. The server and the form both use this. */
export function checkPlanShape({ startDate, dueDate, weekdays }: PlanDates): PlanShapeProblem | undefined {
  const span = daysBetween(startDate, dueDate);
  if (span < 0) return "bad_dates";
  if (span + 1 > HOMEWORK_LIMITS.maxSpanDays) return "too_long";
  for (let offset = 0; offset <= Math.min(span, 6); offset++) if (weekdays.includes(weekdayOf(addDays(startDate, offset)))) return undefined;
  return "no_days"; // a week of dates shows every weekday there is, so no match in the first seven days means there is none
}

export interface CalendarDay {
  date: string;
  weekday: number;
  /** The weekday pattern includes this date. */
  inPattern: boolean;
  /** The parent switched this date off (a break). Only a pattern day can be off. */
  off: boolean;
  /** Homework is expected: in the pattern and not switched off. */
  covered: boolean;
}

/** Every date from the start to the due date, with what the pattern and the breaks make of it. Breaks outside the plan are ignored. */
export function planCalendar({ startDate, dueDate, weekdays }: PlanDates, offDays: readonly string[]): CalendarDay[] {
  const breaks = new Set(offDays);
  const days: CalendarDay[] = [];
  for (let date = startDate; date <= dueDate; date = addDays(date, 1)) {
    const weekday = weekdayOf(date);
    const inPattern = weekdays.includes(weekday);
    const off = inPattern && breaks.has(date);
    days.push({ date, weekday, inPattern, off, covered: inPattern && !off });
  }
  return days;
}

/** The dates homework is expected, oldest first. */
export function coveredDays(plan: PlanDates, offDays: readonly string[]): string[] {
  return planCalendar(plan, offDays)
    .filter((day) => day.covered)
    .map((day) => day.date);
}

// ---- request and response shapes ----

export const isoDateSchema = z.string().refine(isRealDate, "not a real date (YYYY-MM-DD)");

/** Weekdays 0 to 6, at least one, sorted and without repeats. */
export const weekdaysSchema = z
  .array(z.number().int().min(0).max(6))
  .min(1)
  .max(14)
  .transform((days) => [...new Set(days)].sort((a, b) => a - b));

const trimmed = (max: number) => z.string().trim().max(max);

const optionsSchema = z
  .array(trimmed(HOMEWORK_LIMITS.optionLength).min(1))
  .min(HOMEWORK_LIMITS.minOptions)
  .max(HOMEWORK_LIMITS.maxOptions)
  .refine((options) => new Set(options.map((option) => option.toLowerCase())).size === options.length, "options must all be different");

/** A task a parent defines: a title typed each day, or one pick from a choice board. */
export const taskInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("title"), title: trimmed(HOMEWORK_LIMITS.taskTitle).min(1) }),
  z.object({ kind: z.literal("choice"), title: trimmed(HOMEWORK_LIMITS.taskTitle).min(1), options: optionsSchema }),
]);
export type TaskInput = z.infer<typeof taskInputSchema>;
export const addTaskRequestSchema = taskInputSchema;
export type AddTaskRequest = TaskInput;

export const planNameSchema = trimmed(HOMEWORK_LIMITS.planName).min(1);

export const createPlanRequestSchema = z.object({
  name: planNameSchema,
  startDate: isoDateSchema,
  dueDate: isoDateSchema,
  weekdays: weekdaysSchema,
  tasks: z.array(taskInputSchema).min(1).max(HOMEWORK_LIMITS.maxTasks),
});
export type CreatePlanRequest = z.infer<typeof createPlanRequestSchema>;

export const renamePlanRequestSchema = z.object({ name: planNameSchema });
export type RenamePlanRequest = z.infer<typeof renamePlanRequestSchema>;

export const renameTaskRequestSchema = z.object({ title: trimmed(HOMEWORK_LIMITS.taskTitle).min(1) });
export type RenameTaskRequest = z.infer<typeof renameTaskRequestSchema>;

export const reorderTasksRequestSchema = z.object({ taskIds: z.array(z.number().int().positive()).min(1).max(HOMEWORK_LIMITS.maxTasks) });
export type ReorderTasksRequest = z.infer<typeof reorderTasksRequestSchema>;

/** One mark: the value typed or picked for one task on one day. A blank value clears the mark. */
export const markRequestSchema = z.object({
  taskId: z.number().int().positive(),
  day: isoDateSchema,
  value: trimmed(HOMEWORK_LIMITS.markValue),
});
export type MarkRequest = z.infer<typeof markRequestSchema>;

export const planSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(HOMEWORK_LIMITS.planName),
  startDate: isoDateSchema,
  dueDate: isoDateSchema,
  weekdays: z.array(z.number().int().min(0).max(6)).min(1),
});
export type HomeworkPlan = z.infer<typeof planSchema>;

export const planListResponseSchema = z.object({ plans: z.array(planSchema) });
export type PlanListResponse = z.infer<typeof planListResponseSchema>;

/** A task as the screens see it. A title task has no options, a choice board always has them. */
export const taskSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.number().int().positive(), kind: z.literal("title"), title: z.string().min(1), options: z.null() }),
  z.object({ id: z.number().int().positive(), kind: z.literal("choice"), title: z.string().min(1), options: z.array(z.string().min(1)).min(HOMEWORK_LIMITS.minOptions) }),
]);
export type HomeworkTask = z.infer<typeof taskSchema>;

export const markSchema = z.object({ taskId: z.number().int().positive(), day: isoDateSchema, value: z.string().min(1).max(HOMEWORK_LIMITS.markValue) });
export type HomeworkMark = z.infer<typeof markSchema>;

export const planDetailSchema = z.object({
  plan: planSchema,
  tasks: z.array(taskSchema),
  offDays: z.array(isoDateSchema),
  marks: z.array(markSchema),
});
export type PlanDetail = z.infer<typeof planDetailSchema>;

/** The answer to setting a mark: the mark now stored, or null when it was cleared. */
export const markResultSchema = z.object({ mark: markSchema.nullable() });
export type MarkResult = z.infer<typeof markResultSchema>;

/** Why a plan could not be made: its dates or pattern, or the person already has the most plans allowed. */
export const homeworkRefusalSchema = z.object({ error: z.enum(["invalid_plan", "plan_limit", "not_found", "not_a_plan_day", "day_has_marks", "task_has_marks", "last_task", "task_limit", "invalid_mark", "future_day", "bad_choice", "invalid_request"]), reason: z.string().optional() });
export type HomeworkRefusal = z.infer<typeof homeworkRefusalSchema>;
