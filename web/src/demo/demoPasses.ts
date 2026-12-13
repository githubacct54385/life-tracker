import {
  PASS_LIMITS,
  addDays,
  addMonths,
  chargeSchedule,
  isActive,
  passStats,
  renewsOn,
  renewsSoon,
  visitWindow,
  type Pass,
  type PassDetail,
  type PassExpense,
  type PassSummary,
  type PassVisit,
  type StoredCharge,
} from "@life-tracker/shared";
import type { Api } from "../api/types";

type PassesApi = Pick<Api, "listPasses" | "createPass" | "updatePass" | "deletePass" | "getPass" | "setPassVisit" | "removePassVisit" | "setPassCharge" | "resetPassCharge" | "addPassExpense" | "removePassExpense">;

interface PassState {
  passes: Pass[];
  visits: Map<number, PassVisit[]>;
  charges: Map<number, StoredCharge[]>;
  expenses: Map<number, PassExpense[]>;
  nextPassId: number;
  nextPersonId: number;
  nextExpenseId: number;
}

/** Made-up passes with a few visits, so the screens have something to show (also in the public demo). All dated from today. */
function seedPasses(today: string): PassState {
  const state: PassState = { passes: [], visits: new Map(), charges: new Map(), expenses: new Map(), nextPassId: 4, nextPersonId: 8, nextExpenseId: 3 };
  state.passes = [
    { id: 1, name: "Indoor playground", billing: "monthly", startDate: addMonths(addDays(today, -20), -5), endDate: null, renewedFromId: null, people: [{ id: 1, name: "Kid", tier: "Kid", priceCents: 4500, walkUpCents: 1200 }] },
    { id: 2, name: "Theme park 2026", billing: "yearly", startDate: addDays(today, -12), endDate: null, renewedFromId: null, people: [{ id: 2, name: "Me", tier: "Adult Gold", priceCents: 18900, walkUpCents: 6200 }, { id: 3, name: "Kid", tier: "Kid Silver", priceCents: 12900, walkUpCents: 5200 }] },
    { id: 3, name: "Zoo 2025", billing: "yearly", startDate: addDays(today, -400), endDate: addDays(today, -40), renewedFromId: null, people: [{ id: 4, name: "Me", tier: "Adult", priceCents: 9900, walkUpCents: 2200 }, { id: 5, name: "Kid", tier: "Child", priceCents: 6900, walkUpCents: 1500 }] },
  ];
  state.visits.set(1, [-3, -10, -17, -24, -31, -45].map((d) => ({ day: addDays(today, d), personIds: [1] })).sort((a, b) => (a.day < b.day ? -1 : 1)));
  state.visits.set(2, [{ day: addDays(today, -7), personIds: [2, 3] }, { day: addDays(today, -1), personIds: [2, 3] }]);
  state.visits.set(3, [-300, -250, -200, -150, -100, -60].map((d) => ({ day: addDays(today, d), personIds: d % 100 === 0 ? [4] : [4, 5] })));
  // A price rise a few months ago, so the charges list shows an edited row and the months after it.
  state.charges.set(1, [{ period: 3, chargedOn: addDays(addMonths(state.passes[0]!.startDate, 3), 2), amountCents: 5000 }]);
  state.expenses.set(2, [
    { id: 1, label: "Parking", amountCents: 2500, spentOn: addDays(today, -1), visitDay: addDays(today, -1) },
    { id: 2, label: "Lunch", amountCents: 4100, spentOn: addDays(today, -1), visitDay: addDays(today, -1) },
  ]);
  return state;
}

/** The passes half of the demo data layer (PAS-01): the same answers as the server, from made-up data held in the page. */
export function createDemoPasses(todayOf: () => string): PassesApi {
  const state = seedPasses(todayOf());
  const find = (id: number) => {
    const pass = state.passes.find((p) => p.id === id);
    if (!pass) throw new Error("Not found");
    return pass;
  };
  const detail = (pass: Pass): PassDetail => ({
    pass,
    visits: [...(state.visits.get(pass.id) ?? [])].sort((a, b) => (a.day < b.day ? -1 : 1)),
    charges: chargeSchedule(pass, state.charges.get(pass.id) ?? [], todayOf()),
    expenses: [...(state.expenses.get(pass.id) ?? [])],
  });
  const validRenewal = (renewedFromId: number | null, selfId?: number) => renewedFromId === null || (renewedFromId !== selfId && state.passes.some((p) => p.id === renewedFromId));

  return {
    async listPasses() {
      const today = todayOf();
      const summaries = state.passes.map((pass): PassSummary => {
        const d = detail(pass);
        const stats = passStats(pass, d.visits, d.charges, d.expenses, today);
        return { ...pass, active: isActive(pass, today), renewsOn: renewsOn(pass, today), renewsSoon: renewsSoon(pass, today), visits: stats.visits, paidCents: stats.paidCents, costPerVisitCents: stats.costPerVisitCents };
      });
      const active = summaries.filter((p) => p.active).sort((a, b) => ((a.renewsOn ?? "9999") < (b.renewsOn ?? "9999") ? -1 : 1));
      const ended = summaries.filter((p) => !p.active).sort((a, b) => ((a.endDate ?? "") < (b.endDate ?? "") ? 1 : -1));
      return { passes: [...active, ...ended] };
    },
    async createPass(request) {
      if (!validRenewal(request.renewedFromId)) return { status: "invalid_renewal" };
      if (state.passes.length >= PASS_LIMITS.maxPasses) return { status: "pass_limit" };
      const pass: Pass = { id: state.nextPassId++, name: request.name, billing: request.billing, startDate: request.startDate, endDate: request.endDate, renewedFromId: request.renewedFromId, people: request.people.map((p) => ({ id: state.nextPersonId++, name: p.name, tier: p.tier, priceCents: p.priceCents, walkUpCents: p.walkUpCents })) };
      state.passes = [...state.passes, pass];
      return { status: "saved", detail: detail(pass) };
    },
    async updatePass(id, request) {
      const existing = find(id);
      if (!validRenewal(request.renewedFromId, id)) return { status: "invalid_renewal" };
      if ((state.visits.get(id) ?? []).some((v) => v.day < request.startDate || (request.endDate !== null && v.day > request.endDate))) return { status: "visits_outside_dates" };
      const people = request.people.map((p) => {
        const kept = p.id === undefined ? undefined : existing.people.find((x) => x.id === p.id);
        return { id: kept ? kept.id : state.nextPersonId++, name: p.name, tier: p.tier, priceCents: p.priceCents, walkUpCents: p.walkUpCents };
      });
      const ids = people.map((p) => p.id);
      state.visits.set(id, (state.visits.get(id) ?? []).map((v) => ({ ...v, personIds: v.personIds.filter((pid) => ids.includes(pid)) })).filter((v) => v.personIds.length > 0));
      const pass: Pass = { id, name: request.name, billing: request.billing, startDate: request.startDate, endDate: request.endDate, renewedFromId: request.renewedFromId, people };
      state.passes = state.passes.map((p) => (p.id === id ? pass : p));
      return { status: "saved", detail: detail(pass) };
    },
    async deletePass(id) {
      find(id);
      state.passes = state.passes.filter((p) => p.id !== id).map((p) => (p.renewedFromId === id ? { ...p, renewedFromId: null } : p));
      for (const map of [state.visits, state.charges, state.expenses]) map.delete(id);
    },
    async getPass(id) {
      return detail(find(id));
    },
    async setPassVisit(id, day, personIds) {
      const pass = find(id);
      const window = visitWindow(pass, todayOf());
      if (day < window.first || day > window.last) return "outside_dates";
      const ids = [...new Set(personIds)];
      if (ids.length === 0 || !ids.every((pid) => pass.people.some((p) => p.id === pid))) return "unknown_person";
      state.visits.set(id, [...(state.visits.get(id) ?? []).filter((v) => v.day !== day), { day, personIds: ids }]);
      return "ok";
    },
    async removePassVisit(id, day) {
      find(id);
      state.visits.set(id, (state.visits.get(id) ?? []).filter((v) => v.day !== day));
    },
    async setPassCharge(id, period, charge) {
      const pass = find(id);
      if (!chargeSchedule(pass, state.charges.get(id) ?? [], todayOf()).some((c) => c.period === period)) throw new Error("Not found");
      state.charges.set(id, [...(state.charges.get(id) ?? []).filter((c) => c.period !== period), { period, chargedOn: charge.chargedOn, amountCents: charge.amountCents }]);
    },
    async resetPassCharge(id, period) {
      find(id);
      state.charges.set(id, (state.charges.get(id) ?? []).filter((c) => c.period !== period));
    },
    async addPassExpense(id, request) {
      find(id);
      if (request.visitDay !== null && !(state.visits.get(id) ?? []).some((v) => v.day === request.visitDay)) return { status: "no_such_visit" };
      if ((state.expenses.get(id) ?? []).length >= PASS_LIMITS.maxExpenses) return { status: "expense_limit" };
      const expense: PassExpense = { id: state.nextExpenseId++, label: request.label, amountCents: request.amountCents, spentOn: request.spentOn, visitDay: request.visitDay };
      state.expenses.set(id, [...(state.expenses.get(id) ?? []), expense]);
      return { status: "added", expense };
    },
    async removePassExpense(id, expenseId) {
      find(id);
      state.expenses.set(id, (state.expenses.get(id) ?? []).filter((e) => e.id !== expenseId));
    },
  };
}
