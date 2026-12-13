// Passes (PAS-01): memberships and season passes the person pays for, such as a monthly indoor playground or a yearly theme park pass.
// The person types in what they spent and when their card was charged; nothing here reads a bank or holds a balance (ADR-0034).
// Pure: no clock, no I/O. Money is whole cents. Dates are plain calendar dates ("YYYY-MM-DD"), so no time zone is involved until "today" is needed.
import { z } from "zod";
import { daysBetween, isoDateSchema } from "./homework.js";
import { addMonths } from "./serviceIntervals.js";

export const PASS_LIMITS = {
  name: 80,
  /** A label for who is on the pass ("Me", "Kid 1"). The page asks for a nickname, never a full name. */
  personName: 40,
  tier: 40,
  maxPeople: 8,
  maxPasses: 100,
  expenseLabel: 60,
  maxExpenses: 500,
  /** The most one amount can be: $100,000.00 in cents. */
  maxCents: 10_000_000,
  /** A monthly pass is shown as "renews soon" this many days before its next charge, and a yearly one before its renewal. */
  renewsSoonDays: 14,
} as const;

export const BILLINGS = ["monthly", "yearly"] as const;
export type Billing = (typeof BILLINGS)[number];

const cents = z.number().int().min(0).max(PASS_LIMITS.maxCents);

export const passPersonSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(PASS_LIMITS.personName),
  tier: z.string().max(PASS_LIMITS.tier),
  /** What this person's pass costs: per month for a monthly pass, per year for a yearly one. */
  priceCents: cents,
  /** What one visit would cost this person without a pass. Optional: without it there is no break-even for them. */
  walkUpCents: cents.nullable(),
});
export type PassPerson = z.infer<typeof passPersonSchema>;

export const passSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(PASS_LIMITS.name),
  billing: z.enum(BILLINGS),
  startDate: isoDateSchema,
  /** The day the pass was ended, or null while it carries on. */
  endDate: isoDateSchema.nullable(),
  /** The earlier pass this one renewed, or null. */
  renewedFromId: z.number().int().positive().nullable(),
  people: z.array(passPersonSchema).min(1).max(PASS_LIMITS.maxPeople),
});
export type Pass = z.infer<typeof passSchema>;

/** A day someone used the pass, and who. One visit per day. */
export const visitSchema = z.object({ day: isoDateSchema, personIds: z.array(z.number().int().positive()).min(1) });
export type PassVisit = z.infer<typeof visitSchema>;

/**
 * A charge on the card. `assumed` is true for one nobody typed in: a monthly pass is assumed to carry on at the last amount until it is ended.
 * `upcoming` is true for the next one, which has not happened yet.
 */
export const chargeSchema = z.object({
  period: z.number().int().min(0),
  chargedOn: isoDateSchema,
  amountCents: cents,
  assumed: z.boolean(),
  upcoming: z.boolean(),
});
export type PassCharge = z.infer<typeof chargeSchema>;

/** Money spent on top of the pass: parking, food. Tied to a visit day, or to the pass as a whole (visitDay null). */
export const expenseSchema = z.object({
  id: z.number().int().positive(),
  label: z.string().min(1).max(PASS_LIMITS.expenseLabel),
  amountCents: cents,
  spentOn: isoDateSchema,
  visitDay: isoDateSchema.nullable(),
});
export type PassExpense = z.infer<typeof expenseSchema>;

/** A charge the person typed in, as stored. */
export interface StoredCharge {
  period: number;
  chargedOn: string;
  amountCents: number;
}

// ---- dates ----

/** The date a charge is expected: the start date for period 0, then one month (or, for a yearly pass, one year) later for each period. */
export function expectedChargeDate(pass: Pick<Pass, "billing" | "startDate">, period: number): string {
  return addMonths(pass.startDate, pass.billing === "monthly" ? period : period * 12);
}

/** True while the pass has no end date, or its end date is today or later. */
export function isActive(pass: Pick<Pass, "endDate">, today: string): boolean {
  return pass.endDate === null || pass.endDate >= today;
}

// ---- charges ----

const priceTotal = (pass: Pick<Pass, "people">): number => pass.people.reduce((sum, p) => sum + p.priceCents, 0);

/**
 * Every charge of a pass, oldest first. A charge the person typed in is used as it is. A monthly pass that has no end date is assumed to carry
 * on: each month with no typed charge gets the amount of the month before (so a price rise carries forward until it changes again), and the
 * first month falls back to the people's prices added up. The next one is listed as upcoming. A yearly pass has its one charge, and renews as a
 * new pass. Charges after the end date are never assumed, and a typed charge is always kept.
 */
export function chargeSchedule(pass: Pick<Pass, "billing" | "startDate" | "endDate" | "people">, stored: readonly StoredCharge[], today: string): PassCharge[] {
  const byPeriod = new Map(stored.map((c) => [c.period, c]));
  const lastPeriod = pass.billing === "yearly" ? 0 : Math.max(0, ...stored.map((c) => c.period), lastDuePeriod(pass, today));
  const rows: PassCharge[] = [];
  let carried = priceTotal(pass);
  for (let period = 0; period <= lastPeriod; period++) {
    const typed = byPeriod.get(period);
    if (typed) carried = typed.amountCents;
    const chargedOn = typed ? typed.chargedOn : expectedChargeDate(pass, period);
    rows.push({ period, chargedOn, amountCents: carried, assumed: !typed, upcoming: false });
  }
  if (pass.billing === "monthly" && pass.endDate === null) {
    const next = rows.length;
    const chargedOn = expectedChargeDate(pass, next);
    rows.push({ period: next, chargedOn, amountCents: carried, assumed: true, upcoming: true });
  }
  return rows;
}

/** The last monthly period whose date is not after today (or after the end date, if the pass was ended). */
function lastDuePeriod(pass: Pick<Pass, "billing" | "startDate" | "endDate">, today: string): number {
  const limit = pass.endDate !== null && pass.endDate < today ? pass.endDate : today;
  let period = 0;
  while (expectedChargeDate(pass, period + 1) <= limit) period++;
  return period;
}

/** What was paid so far: every charge that has happened (not the upcoming one). Charges dated in the future that were typed in do not count yet. */
export function totalPaid(charges: readonly PassCharge[], today: string): number {
  return charges.filter((c) => !c.upcoming && c.chargedOn <= today).reduce((sum, c) => sum + c.amountCents, 0);
}

// ---- renewal ----

/** The date the pass renews: the next monthly charge, or a year after a yearly pass started. Null once the pass is ended. */
export function renewsOn(pass: Pick<Pass, "billing" | "startDate" | "endDate">, today: string): string | null {
  if (!isActive(pass, today) || pass.endDate !== null) return null;
  if (pass.billing === "yearly") {
    let year = 1;
    while (addMonths(pass.startDate, 12 * year) < today) year++;
    return addMonths(pass.startDate, 12 * year);
  }
  let period = 0;
  while (expectedChargeDate(pass, period) < today) period++;
  return expectedChargeDate(pass, period);
}


/** True when a pass that has no end date renews within the next `renewsSoonDays` days (today counts). This is the only reminder. */
export function renewsSoon(pass: Pick<Pass, "billing" | "startDate" | "endDate">, today: string): boolean {
  const date = renewsOn(pass, today);
  if (date === null) return false;
  const away = daysBetween(today, date);
  return away >= 0 && away <= PASS_LIMITS.renewsSoonDays;
}

// ---- cost per visit and break-even ----

export interface PersonStats {
  personId: number;
  visits: number;
  /** This person's share of what was paid: the total split by price, or equally when every price is zero. */
  shareCents: number;
  costPerVisitCents: number | null;
  /** What their visits would have cost at walk-up prices, or null when no walk-up price was given. */
  savedCents: number | null;
  /** What is still to come back before the pass has paid for itself for them, or null without a walk-up price. */
  toBreakEvenCents: number | null;
  /** About how many more visits that takes at their walk-up price, or null without one. 0 once broken even. */
  visitsToBreakEven: number | null;
}

export interface PassStats {
  visits: number;
  paidCents: number;
  expensesCents: number;
  /** Paid divided by visits (rounded to the cent), or null before the first visit. */
  costPerVisitCents: number | null;
  /** The same with parking, food and other expenses added to what was paid. */
  costPerVisitWithExtrasCents: number | null;
  /** What all the visits would have cost at walk-up prices, or null when nobody has a walk-up price. */
  savedCents: number | null;
  toBreakEvenCents: number | null;
  /** About how many more visits at the average value of the visits so far (or of everyone going, before the first). 0 once broken even. */
  visitsToBreakEven: number | null;
  people: PersonStats[];
}

const perVisit = (total: number, visits: number): number | null => (visits > 0 ? Math.round(total / visits) : null);

/** Cost per visit, break-even and the per-person figures. Walk-up prices are optional: without them break-even is null. */
export function passStats(pass: Pick<Pass, "people">, visits: readonly PassVisit[], charges: readonly PassCharge[], expenses: readonly PassExpense[], today: string): PassStats {
  const paid = totalPaid(charges, today);
  const extras = expenses.reduce((sum, e) => sum + e.amountCents, 0);
  const total = priceTotal(pass);
  const people: PersonStats[] = pass.people.map((person) => {
    const mine = visits.filter((v) => v.personIds.includes(person.id)).length;
    const share = total > 0 ? Math.round((paid * person.priceCents) / total) : Math.round(paid / pass.people.length);
    const walk = person.walkUpCents;
    const saved = walk === null ? null : walk * mine;
    const toGo = saved === null ? null : Math.max(0, share - saved);
    return {
      personId: person.id,
      visits: mine,
      shareCents: share,
      costPerVisitCents: perVisit(share, mine),
      savedCents: saved,
      toBreakEvenCents: toGo,
      visitsToBreakEven: toGo === null || walk === null ? null : walk > 0 ? Math.ceil(toGo / walk) : toGo === 0 ? 0 : null,
    };
  });
  const priced = pass.people.filter((p) => p.walkUpCents !== null);
  let saved: number | null = null;
  let toGo: number | null = null;
  let more: number | null = null;
  if (priced.length > 0) {
    saved = 0;
    for (const visit of visits) for (const person of priced) if (visit.personIds.includes(person.id)) saved += person.walkUpCents ?? 0;
    toGo = Math.max(0, paid - saved);
    const typical = visits.length > 0 ? saved / visits.length : priced.reduce((sum, p) => sum + (p.walkUpCents ?? 0), 0);
    more = toGo === 0 ? 0 : typical > 0 ? Math.ceil(toGo / typical) : null;
  }
  return {
    visits: visits.length,
    paidCents: paid,
    expensesCents: extras,
    costPerVisitCents: perVisit(paid, visits.length),
    costPerVisitWithExtrasCents: perVisit(paid + extras, visits.length),
    savedCents: saved,
    toBreakEvenCents: toGo,
    visitsToBreakEven: more,
    people,
  };
}

// ---- the list ----

/** A pass in the list: the pass, where it stands today, and its cost per visit. */
export const passSummarySchema = passSchema.extend({
  active: z.boolean(),
  renewsOn: isoDateSchema.nullable(),
  renewsSoon: z.boolean(),
  visits: z.number().int().min(0),
  paidCents: z.number().int().min(0),
  costPerVisitCents: z.number().int().min(0).nullable(),
});
export type PassSummary = z.infer<typeof passSummarySchema>;

export const passListResponseSchema = z.object({ passes: z.array(passSummarySchema) });
export type PassListResponse = z.infer<typeof passListResponseSchema>;

/** One pass with its visits, its charges (assumed ones included) and its expenses. The figures are worked out from these with `passStats`. */
export const passDetailSchema = z.object({
  pass: passSchema,
  visits: z.array(visitSchema),
  charges: z.array(chargeSchema),
  expenses: z.array(expenseSchema),
});
export type PassDetail = z.infer<typeof passDetailSchema>;

/** Money as dollars for the screen, such as 4500 to "$45.00". */
export function formatCents(value: number): string {
  return `$${(value / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

/** The first day a visit can be recorded is the pass's start date; the last is today, or the end date if the pass was ended. */
export function visitWindow(pass: Pick<Pass, "startDate" | "endDate">, today: string): { first: string; last: string } {
  return { first: pass.startDate, last: pass.endDate !== null && pass.endDate < today ? pass.endDate : today };
}
