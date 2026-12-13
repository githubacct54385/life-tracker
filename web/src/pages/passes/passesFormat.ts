import { formatCents, type Billing } from "@life-tracker/shared";

export { formatCents };

/** "Dec 7, 2026" for a plain date, read as is with no time zone shift. */
export function formatDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "Mon, Dec 7" */
export function formatShortDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "Dec 7", without the year. */
export function formatMonthDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** What a person types for money ("45", "$1,234.5", "12.50") as whole cents, or undefined when it is not an amount. Blank is not an amount either. */
export function parseDollars(text: string): number | undefined {
  const cleaned = text.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(cleaned)) return undefined;
  return Math.round(Number(cleaned) * 100);
}

/** Cents as the plain number a field shows ("45.00"), with no dollar sign, so it can be edited. */
export function toDollarText(cents: number): string {
  return (cents / 100).toFixed(2);
}

export const BILLING_LABEL: Record<Billing, string> = { monthly: "Monthly", yearly: "Yearly" };

/** "Me (Adult Gold), Kid (Kid Silver)" */
export function describePeople(people: readonly { name: string; tier: string }[]): string {
  return people.map((p) => (p.tier ? `${p.name} (${p.tier})` : p.name)).join(", ");
}

/** "1 more visit", "3 more visits". */
export function moreVisits(count: number): string {
  return `${count} more ${count === 1 ? "visit" : "visits"}`;
}

/** A refusal or a failure that means "this pass is not there" (or is someone else's, which looks the same). */
export function isNotFound(error: unknown): boolean {
  return error instanceof Error && /404|not found/i.test(error.message);
}
