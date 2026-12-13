// In-memory stand-in for the passes repository, for service and handler unit tests. It keeps each row's person, so a test can switch
// the person (`as`) and prove that one person cannot reach another's pass. Synthetic data only.
import type { Pass, PassExpense, PassPerson, PassVisit, StoredCharge } from "@life-tracker/shared";
import type { PassesRepository } from "../repositories/passesRepository.js";

interface PassRow extends Omit<Pass, "people"> {
  userId: number;
}
interface PersonRow extends PassPerson {
  passId: number;
  userId: number;
  position: number;
}
interface VisitRow {
  passId: number;
  userId: number;
  day: string;
  personIds: number[];
}
interface ChargeRow extends StoredCharge {
  passId: number;
  userId: number;
}
interface ExpenseRow extends PassExpense {
  passId: number;
  userId: number;
}

export function fakePassesRepo() {
  let user = 1;
  let nextPass = 1;
  let nextPerson = 1;
  let nextExpense = 1;
  const state = { passes: [] as PassRow[], people: [] as PersonRow[], visits: [] as VisitRow[], charges: [] as ChargeRow[], expenses: [] as ExpenseRow[] };
  const mine = (passId: number) => state.passes.find((p) => p.id === passId && p.userId === user);
  const peopleOf = (passId: number): PassPerson[] =>
    state.people
      .filter((p) => p.passId === passId && p.userId === user)
      .sort((a, b) => a.position - b.position)
      .map(({ id, name, tier, priceCents, walkUpCents }) => ({ id, name, tier, priceCents, walkUpCents }));
  const toPass = (row: PassRow): Pass => ({ id: row.id, name: row.name, billing: row.billing, startDate: row.startDate, endDate: row.endDate, renewedFromId: row.renewedFromId, people: peopleOf(row.id) });
  const dropPass = (passId: number) => {
    state.passes = state.passes.filter((p) => p.id !== passId);
    state.people = state.people.filter((p) => p.passId !== passId);
    state.visits = state.visits.filter((v) => v.passId !== passId);
    state.charges = state.charges.filter((c) => c.passId !== passId);
    state.expenses = state.expenses.filter((e) => e.passId !== passId);
    for (const row of state.passes) if (row.renewedFromId === passId) row.renewedFromId = null;
  };

  const repo: PassesRepository = {
    async listPasses() {
      return state.passes
        .filter((p) => p.userId === user)
        .sort((a, b) => (a.startDate === b.startDate ? b.id - a.id : a.startDate < b.startDate ? 1 : -1))
        .map(toPass);
    },
    async countPasses() {
      return state.passes.filter((p) => p.userId === user).length;
    },
    async listPassFacts() {
      return {
        visits: state.visits.filter((v) => v.userId === user).map(({ passId, day, personIds }) => ({ passId, day, personIds })),
        charges: state.charges.filter((c) => c.userId === user).map(({ passId, period, chargedOn, amountCents }) => ({ passId, period, chargedOn, amountCents })),
        expenses: state.expenses.filter((e) => e.userId === user).map((e) => ({ passId: e.passId, id: e.id, label: e.label, amountCents: e.amountCents, spentOn: e.spentOn, visitDay: e.visitDay })),
      };
    },
    async findPass(passId) {
      const row = mine(passId);
      return row && toPass(row);
    },
    async insertPass(pass) {
      const id = nextPass++;
      state.passes.push({ id, userId: user, name: pass.name, billing: pass.billing, startDate: pass.startDate, endDate: pass.endDate, renewedFromId: pass.renewedFromId });
      pass.people.forEach((p, position) => state.people.push({ id: nextPerson++, passId: id, userId: user, position, name: p.name, tier: p.tier, priceCents: p.priceCents, walkUpCents: p.walkUpCents }));
      return id;
    },
    async updatePass(passId, pass) {
      const row = mine(passId);
      if (!row) return undefined;
      Object.assign(row, { name: pass.name, billing: pass.billing, startDate: pass.startDate, endDate: pass.endDate, renewedFromId: pass.renewedFromId });
      const keep = pass.people.flatMap((p) => (p.id === undefined ? [] : [p.id]));
      const removed = state.people.filter((p) => p.passId === passId && !keep.includes(p.id)).map((p) => p.id);
      state.people = state.people.filter((p) => !removed.includes(p.id));
      pass.people.forEach((p, position) => {
        const existing = p.id === undefined ? undefined : state.people.find((x) => x.id === p.id && x.passId === passId);
        if (existing) Object.assign(existing, { position, name: p.name, tier: p.tier, priceCents: p.priceCents, walkUpCents: p.walkUpCents });
        else state.people.push({ id: nextPerson++, passId, userId: user, position, name: p.name, tier: p.tier, priceCents: p.priceCents, walkUpCents: p.walkUpCents });
      });
      for (const visit of state.visits.filter((v) => v.passId === passId)) visit.personIds = visit.personIds.filter((id) => !removed.includes(id));
      state.visits = state.visits.filter((v) => v.passId !== passId || v.personIds.length > 0);
      return toPass(row);
    },
    async deletePass(passId) {
      if (!mine(passId)) return false;
      dropPass(passId);
      return true;
    },
    async listVisits(passId): Promise<PassVisit[]> {
      return state.visits
        .filter((v) => v.passId === passId && v.userId === user)
        .sort((a, b) => (a.day < b.day ? -1 : 1))
        .map(({ day, personIds }) => ({ day, personIds: [...personIds].sort((a, b) => a - b) }));
    },
    async setVisit(passId, day, personIds) {
      const valid = personIds.filter((id) => state.people.some((p) => p.id === id && p.passId === passId && p.userId === user));
      const existing = state.visits.find((v) => v.passId === passId && v.day === day && v.userId === user);
      if (existing) existing.personIds = valid;
      else state.visits.push({ passId, userId: user, day, personIds: valid });
    },
    async deleteVisit(passId, day) {
      const before = state.visits.length;
      state.visits = state.visits.filter((v) => !(v.passId === passId && v.day === day && v.userId === user));
      return state.visits.length < before;
    },
    async listCharges(passId) {
      return state.charges.filter((c) => c.passId === passId && c.userId === user).sort((a, b) => a.period - b.period).map(({ period, chargedOn, amountCents }) => ({ period, chargedOn, amountCents }));
    },
    async upsertCharge(passId, charge) {
      const existing = state.charges.find((c) => c.passId === passId && c.userId === user && c.period === charge.period);
      if (existing) Object.assign(existing, charge);
      else state.charges.push({ passId, userId: user, ...charge });
    },
    async deleteCharge(passId, period) {
      const before = state.charges.length;
      state.charges = state.charges.filter((c) => !(c.passId === passId && c.userId === user && c.period === period));
      return state.charges.length < before;
    },
    async listExpenses(passId) {
      return state.expenses
        .filter((e) => e.passId === passId && e.userId === user)
        .sort((a, b) => (a.spentOn === b.spentOn ? a.id - b.id : a.spentOn < b.spentOn ? -1 : 1))
        .map(({ id, label, amountCents, spentOn, visitDay }) => ({ id, label, amountCents, spentOn, visitDay }));
    },
    async countExpenses(passId) {
      return state.expenses.filter((e) => e.passId === passId && e.userId === user).length;
    },
    async insertExpense(passId, expense) {
      const row: ExpenseRow = { id: nextExpense++, passId, userId: user, ...expense };
      state.expenses.push(row);
      return { id: row.id, label: row.label, amountCents: row.amountCents, spentOn: row.spentOn, visitDay: row.visitDay };
    },
    async deleteExpense(passId, expenseId) {
      const before = state.expenses.length;
      state.expenses = state.expenses.filter((e) => !(e.id === expenseId && e.passId === passId && e.userId === user));
      return state.expenses.length < before;
    },
  };
  return {
    ...repo,
    as(userId: number) {
      user = userId;
    },
    reset() {
      state.passes = [];
      state.people = [];
      state.visits = [];
      state.charges = [];
      state.expenses = [];
    },
  };
}
