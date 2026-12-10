import { HOMEWORK_LIMITS, WEEKDAY_NAMES } from "@life-tracker/shared";

/** "Mon, Dec 7" for a plain date. The date is read as is, with no time zone shift. */
export function formatDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "Dec 7, 2026" */
export function formatFullDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "Monday to Friday" for a run of days, otherwise a list: "Monday, Wednesday, Friday". */
export function describeWeekdays(weekdays: readonly number[]): string {
  const sorted = [...weekdays].sort((a, b) => a - b);
  if (sorted.length === 5 && sorted.join() === "1,2,3,4,5") return "Monday to Friday";
  if (sorted.length === 7) return "Every day";
  return sorted.map((d) => WEEKDAY_NAMES[d]).join(", ");
}

/** "8 days done, 1 made up, 2 owed" for a plan in the list (HWK-03). */
export function describeCounts({ done, madeUp, owed }: { done: number; madeUp: number; owed: number }): string {
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  return `${days(done)} done, ${madeUp} made up, ${owed} owed`;
}

/** What is wrong with a plan's dates or days, in words, for the New plan and Copy plan forms. */
export const PLAN_PROBLEMS = {
  bad_dates: "The due date cannot be before the start date.",
  too_long: `A plan can last at most ${HOMEWORK_LIMITS.maxSpanDays} days.`,
  no_days: "No day is covered. Pick a weekday that falls between the start and due dates.",
} as const;
