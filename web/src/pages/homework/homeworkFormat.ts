import { WEEKDAY_NAMES } from "@life-tracker/shared";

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
