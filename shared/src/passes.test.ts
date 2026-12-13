import { describe, expect, it } from "vitest";
import { chargeSchedule, expectedChargeDate, formatCents, passStats, renewsOn, renewsSoon, totalPaid, visitWindow, type Pass, type PassExpense, type PassVisit } from "./passes.js";
import { savePassRequestSchema } from "./passesRequests.js";

const person = (id: number, priceCents: number, walkUpCents: number | null) => ({ id, name: `Person ${id}`, tier: "Standard", priceCents, walkUpCents });
const monthly = (over: Partial<Pass> = {}): Pass => ({ id: 1, name: "Indoor playground", billing: "monthly", startDate: "2026-07-03", endDate: null, renewedFromId: null, people: [person(1, 4500, 1200)], ...over });
const yearly = (over: Partial<Pass> = {}): Pass => ({ id: 2, name: "Theme park", billing: "yearly", startDate: "2026-12-01", endDate: null, renewedFromId: null, people: [person(1, 18900, 6200), person(2, 12900, 5200)], ...over });

describe("dates", () => {
  it("[AC-PAS-01.2] charge dates fall on the same day of each month", () => {
    expect(expectedChargeDate(monthly(), 2)).toBe("2026-09-03");
    expect(expectedChargeDate(yearly(), 1)).toBe("2027-12-01");
    expect(expectedChargeDate(monthly({ startDate: "2026-01-31" }), 1)).toBe("2026-02-28");
  });
});

describe("charge schedule", () => {
  it("[AC-PAS-01.2] assumes a monthly pass carries on every month until today, and lists the next one as upcoming", () => {
    const rows = chargeSchedule(monthly(), [], "2026-12-13");
    expect(rows.map((r) => r.chargedOn)).toEqual(["2026-07-03", "2026-08-03", "2026-09-03", "2026-10-03", "2026-11-03", "2026-12-03", "2027-01-03"]);
    expect(rows.every((r) => r.assumed && r.amountCents === 4500)).toBe(true);
    expect(rows.filter((r) => r.upcoming).map((r) => r.chargedOn)).toEqual(["2027-01-03"]);
    expect(totalPaid(rows, "2026-12-13")).toBe(6 * 4500);
  });

  it("[AC-PAS-01.3] a typed charge replaces the assumed one, and a price rise carries on to the months after it", () => {
    const rows = chargeSchedule(monthly(), [{ period: 3, chargedOn: "2026-10-05", amountCents: 5000 }], "2026-12-13");
    expect(rows[3]).toMatchObject({ chargedOn: "2026-10-05", amountCents: 5000, assumed: false });
    expect(rows[2]!.amountCents).toBe(4500);
    expect(rows.slice(4).every((r) => r.amountCents === 5000 && r.assumed)).toBe(true);
    expect(totalPaid(rows, "2026-12-13")).toBe(3 * 4500 + 3 * 5000);
  });

  it("[AC-PAS-01.2] stops assuming charges after the end date and lists no upcoming one", () => {
    const rows = chargeSchedule(monthly({ endDate: "2026-10-20" }), [], "2026-12-13");
    expect(rows.map((r) => r.chargedOn)).toEqual(["2026-07-03", "2026-08-03", "2026-09-03", "2026-10-03"]);
    expect(rows.some((r) => r.upcoming)).toBe(false);
  });

  it("[AC-PAS-01.1] a yearly pass has one charge that adds up the people's prices", () => {
    const rows = chargeSchedule(yearly(), [], "2026-12-13");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ chargedOn: "2026-12-01", amountCents: 31800, upcoming: false });
  });

  it("[AC-PAS-01.3] a charge dated later than today is kept but does not count as paid yet", () => {
    const rows = chargeSchedule(yearly(), [{ period: 0, chargedOn: "2026-12-20", amountCents: 30000 }], "2026-12-13");
    expect(totalPaid(rows, "2026-12-13")).toBe(0);
  });
});

describe("renewal", () => {
  it("[AC-PAS-01.7] a monthly pass renews on its next charge date and shows renews soon in the last 14 days", () => {
    expect(renewsOn(monthly(), "2026-12-13")).toBe("2027-01-03");
    expect(renewsSoon(monthly(), "2026-12-13")).toBe(false);
    expect(renewsSoon(monthly(), "2026-12-19")).toBe(false);
    expect(renewsSoon(monthly(), "2026-12-20")).toBe(true);
    expect(renewsSoon(monthly(), "2027-01-03")).toBe(true);
  });

  it("[AC-PAS-01.7] a yearly pass renews a year after it started", () => {
    expect(renewsOn(yearly(), "2026-12-13")).toBe("2027-12-01");
    expect(renewsSoon(yearly(), "2026-12-13")).toBe(false);
    expect(renewsSoon(yearly(), "2027-11-20")).toBe(true);
  });

  it("[AC-PAS-01.7] an ended pass never renews", () => {
    expect(renewsOn(monthly({ endDate: "2026-12-10" }), "2026-12-13")).toBeNull();
    expect(renewsSoon(monthly({ endDate: "2026-12-10" }), "2026-12-13")).toBe(false);
  });
});

describe("cost per visit and break-even", () => {
  const visits: PassVisit[] = [
    { day: "2026-12-05", personIds: [1, 2] },
    { day: "2026-12-12", personIds: [1, 2] },
  ];
  const today = "2026-12-13";

  it("[AC-PAS-01.5] cost per visit is what was paid divided by visits, and null before the first visit", () => {
    const charges = chargeSchedule(yearly(), [], today);
    expect(passStats(yearly(), visits, charges, [], today).costPerVisitCents).toBe(15900);
    expect(passStats(yearly(), [], charges, [], today).costPerVisitCents).toBeNull();
  });

  it("[AC-PAS-01.5] each person's cost per visit uses their share of the price and their own visits", () => {
    const charges = chargeSchedule(yearly(), [], today);
    const stats = passStats(yearly(), [...visits, { day: "2026-12-13", personIds: [1] }], charges, [], today);
    const [adult, kid] = stats.people;
    expect(adult).toMatchObject({ visits: 3, shareCents: 18900, costPerVisitCents: 6300 });
    expect(kid).toMatchObject({ visits: 2, shareCents: 12900, costPerVisitCents: 6450 });
  });

  it("[AC-PAS-01.6] break-even is what is left after the saved walk-up prices, and how many more visits that is", () => {
    const stats = passStats(yearly(), visits, chargeSchedule(yearly(), [], today), [], today);
    expect(stats.savedCents).toBe(22800);
    expect(stats.toBreakEvenCents).toBe(9000);
    expect(stats.visitsToBreakEven).toBe(1);
    expect(stats.people[0]).toMatchObject({ savedCents: 12400, toBreakEvenCents: 6500, visitsToBreakEven: 2 });
    expect(stats.people[1]).toMatchObject({ savedCents: 10400, toBreakEvenCents: 2500, visitsToBreakEven: 1 });
  });

  it("[AC-PAS-01.6] break-even is 0 more visits once the pass has paid for itself", () => {
    const many = Array.from({ length: 4 }, (_, i): PassVisit => ({ day: `2026-12-0${i + 1}`, personIds: [1, 2] }));
    const stats = passStats(yearly(), many, chargeSchedule(yearly(), [], today), [], today);
    expect(stats.toBreakEvenCents).toBe(0);
    expect(stats.visitsToBreakEven).toBe(0);
  });

  it("[AC-PAS-01.6] with no walk-up price there is no break-even, only cost per visit", () => {
    const pass = monthly({ people: [person(1, 4500, null)] });
    const stats = passStats(pass, [{ day: "2026-12-05", personIds: [1] }], chargeSchedule(pass, [], today), [], today);
    expect(stats.toBreakEvenCents).toBeNull();
    expect(stats.visitsToBreakEven).toBeNull();
    expect(stats.costPerVisitCents).toBe(27000);
  });

  it("[AC-PAS-01.8] expenses are kept apart, and the figure with extras adds them", () => {
    const expenses: PassExpense[] = [{ id: 1, label: "Parking", amountCents: 2500, spentOn: "2026-12-12", visitDay: "2026-12-12" }, { id: 2, label: "Lunch", amountCents: 4100, spentOn: "2026-12-12", visitDay: null }];
    const stats = passStats(yearly(), visits, chargeSchedule(yearly(), [], today), expenses, today);
    expect(stats.costPerVisitCents).toBe(15900);
    expect(stats.expensesCents).toBe(6600);
    expect(stats.costPerVisitWithExtrasCents).toBe(19200);
  });

  it("[AC-PAS-01.3] a price rise counts in what was paid", () => {
    const charges = chargeSchedule(monthly(), [{ period: 5, chargedOn: "2026-12-03", amountCents: 5000 }], today);
    expect(passStats(monthly(), [{ day: "2026-12-05", personIds: [1] }], charges, [], today).paidCents).toBe(5 * 4500 + 5000);
  });
});

describe("requests and formatting", () => {
  it("[AC-PAS-01.1] an end date before the start date is refused, and names are trimmed", () => {
    const base = { name: "  Zoo ", billing: "yearly", startDate: "2026-03-01", endDate: null, renewedFromId: null, people: [{ name: " Me ", tier: "Gold", priceCents: 9900, walkUpCents: null }] };
    const ok = savePassRequestSchema.parse(base);
    expect(ok.name).toBe("Zoo");
    expect(ok.people[0]!.name).toBe("Me");
    expect(savePassRequestSchema.safeParse({ ...base, endDate: "2026-02-01" }).success).toBe(false);
    expect(savePassRequestSchema.safeParse({ ...base, people: [] }).success).toBe(false);
  });

  it("[AC-PAS-01.4] visits can be recorded from the start date up to today, or to the end date once ended", () => {
    expect(visitWindow({ startDate: "2026-12-01", endDate: null }, "2026-12-13")).toEqual({ first: "2026-12-01", last: "2026-12-13" });
    expect(visitWindow({ startDate: "2026-12-01", endDate: "2026-12-05" }, "2026-12-13")).toEqual({ first: "2026-12-01", last: "2026-12-05" });
  });

  it("[AC-PAS-01.5] formats cents as dollars", () => {
    expect(formatCents(15900)).toBe("$159.00");
    expect(formatCents(123456789)).toBe("$1,234,567.89");
    expect(formatCents(5)).toBe("$0.05");
  });
});
