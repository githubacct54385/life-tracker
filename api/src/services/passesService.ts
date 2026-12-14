// Business rules for passes (PAS-01). A monthly pass is assumed to carry on until it is ended, and that is worked out here when it is read
// (shared/passes.ts), so nothing is written each month. Visits, charges and expenses are checked here, so the screen is never the only guard.
// Nothing here touches SQL, and nothing here can see another person's pass: the repository only ever answers for the request's person.
import {
  PASS_LIMITS,
  calendarDateIn,
  chargeSchedule,
  isActive,
  isValidTimeZone,
  passStats,
  renewsOn,
  renewsSoon,
  visitWindow,
  type AddExpenseRequest,
  type ChargeRequest,
  type Pass,
  type PassDetail,
  type PassExpense,
  type PassSummary,
  type SavePassRequest,
  type VisitRequest,
} from "@life-tracker/shared";
import { passesRepository, type PassesRepository } from "../repositories/passesRepository.js";
import { DEFAULT_OWNER_TIME_ZONE } from "./odometerService.js";

export type SavePassOutcome = { status: "saved"; detail: PassDetail } | { status: "invalid_renewal" | "visits_outside_dates" | "pass_limit" | "not_found" };
export type VisitOutcome = "ok" | "not_found" | "outside_dates" | "unknown_person";
export type ChargeOutcome = "ok" | "not_found" | "no_such_charge";
export type AddExpenseOutcome = { status: "added"; expense: PassExpense } | { status: "not_found" | "expense_limit" | "no_such_visit" };

export interface PassesService {
  /** Active passes first (soonest renewal first), then ended ones (latest end first). `timeZone` decides which day is today. */
  listPasses(timeZone?: string): Promise<PassSummary[]>;
  createPass(request: SavePassRequest, timeZone?: string): Promise<SavePassOutcome>;
  updatePass(passId: number, request: SavePassRequest, timeZone?: string): Promise<SavePassOutcome>;
  deletePass(passId: number): Promise<boolean>;
  /** The pass with its visits, its charges (assumed ones included) and its expenses. Undefined when it is not this person's. */
  getPass(passId: number, timeZone?: string): Promise<PassDetail | undefined>;
  /** Records who went on a day (the whole day is replaced), between the start date and today (or the end date). */
  setVisit(passId: number, day: string, request: VisitRequest, timeZone?: string): Promise<VisitOutcome>;
  removeVisit(passId: number, day: string): Promise<VisitOutcome>;
  /** Types in what a charge was and when the card was charged. */
  setCharge(passId: number, period: number, request: ChargeRequest, timeZone?: string): Promise<ChargeOutcome>;
  /** Goes back to the assumed charge. */
  resetCharge(passId: number, period: number): Promise<ChargeOutcome>;
  addExpense(passId: number, request: AddExpenseRequest): Promise<AddExpenseOutcome>;
  removeExpense(passId: number, expenseId: number): Promise<boolean>;
}

export interface PassesServiceOptions {
  now?: () => Date;
  timeZone?: string;
}

export function createPassesService(repo: PassesRepository, options: PassesServiceOptions = {}): PassesService {
  const now = options.now ?? (() => new Date());
  const defaultZone = options.timeZone ?? DEFAULT_OWNER_TIME_ZONE;
  const todayIn = (timeZone?: string) => calendarDateIn(isValidTimeZone(timeZone) ? timeZone : defaultZone, now());

  async function detailOf(pass: Pass, today: string): Promise<PassDetail> {
    const [visits, stored, expenses] = await Promise.all([repo.listVisits(pass.id), repo.listCharges(pass.id), repo.listExpenses(pass.id)]);
    return { pass, visits, charges: chargeSchedule(pass, stored, today), expenses };
  }

  /** A renewal link must point at another pass of this person. */
  async function renewalOk(request: SavePassRequest, selfId?: number): Promise<boolean> {
    if (request.renewedFromId === null) return true;
    if (request.renewedFromId === selfId) return false;
    return (await repo.findPass(request.renewedFromId)) !== undefined;
  }

  return {
    async listPasses(timeZone) {
      const today = todayIn(timeZone);
      const [passes, facts] = await Promise.all([repo.listPasses(), repo.listPassFacts()]);
      const summaries = passes.map((pass): PassSummary => {
        const visits = facts.visits.filter((v) => v.passId === pass.id);
        const charges = chargeSchedule(pass, facts.charges.filter((c) => c.passId === pass.id), today);
        const stats = passStats(pass, visits, charges, facts.expenses.filter((e) => e.passId === pass.id), today);
        return { ...pass, active: isActive(pass, today), renewsOn: renewsOn(pass, today), renewsSoon: renewsSoon(pass, today), visits: stats.visits, paidCents: stats.paidCents, costPerVisitCents: stats.costPerVisitCents };
      });
      const active = summaries.filter((p) => p.active).sort((a, b) => (a.renewsOn ?? "9999") < (b.renewsOn ?? "9999") ? -1 : a.renewsOn === b.renewsOn ? b.id - a.id : 1);
      const ended = summaries.filter((p) => !p.active).sort((a, b) => ((a.endDate ?? "") < (b.endDate ?? "") ? 1 : -1));
      return [...active, ...ended];
    },

    async createPass(request, timeZone) {
      if (!(await renewalOk(request))) return { status: "invalid_renewal" };
      if ((await repo.countPasses()) >= PASS_LIMITS.maxPasses) return { status: "pass_limit" };
      const passId = await repo.insertPass(request);
      return { status: "saved", detail: await detailOf((await repo.findPass(passId))!, todayIn(timeZone)) };
    },

    async updatePass(passId, request, timeZone) {
      const existing = await repo.findPass(passId);
      if (!existing) return { status: "not_found" };
      if (!(await renewalOk(request, passId))) return { status: "invalid_renewal" };
      // The dates can move, but not past a day someone already went.
      const visits = await repo.listVisits(passId);
      if (visits.some((v) => v.day < request.startDate || (request.endDate !== null && v.day > request.endDate))) return { status: "visits_outside_dates" };
      const pass = await repo.updatePass(passId, request);
      if (!pass) return { status: "not_found" };
      return { status: "saved", detail: await detailOf(pass, todayIn(timeZone)) };
    },

    deletePass: (passId) => repo.deletePass(passId),

    async getPass(passId, timeZone) {
      const pass = await repo.findPass(passId);
      return pass && detailOf(pass, todayIn(timeZone));
    },

    async setVisit(passId, day, request, timeZone) {
      const pass = await repo.findPass(passId);
      if (!pass) return "not_found";
      const window = visitWindow(pass, todayIn(timeZone));
      if (day < window.first || day > window.last) return "outside_dates";
      const ids = [...new Set(request.personIds)];
      if (!ids.every((id) => pass.people.some((p) => p.id === id))) return "unknown_person";
      await repo.setVisit(passId, day, ids);
      return "ok";
    },

    async removeVisit(passId, day) {
      if (!(await repo.findPass(passId))) return "not_found";
      return (await repo.deleteVisit(passId, day)) ? "ok" : "not_found";
    },

    async setCharge(passId, period, request, timeZone) {
      const pass = await repo.findPass(passId);
      if (!pass) return "not_found";
      const rows = chargeSchedule(pass, await repo.listCharges(passId), todayIn(timeZone));
      if (!rows.some((row) => row.period === period)) return "no_such_charge";
      await repo.upsertCharge(passId, { period, chargedOn: request.chargedOn, amountCents: request.amountCents });
      return "ok";
    },

    async resetCharge(passId, period) {
      if (!(await repo.findPass(passId))) return "not_found";
      return (await repo.deleteCharge(passId, period)) ? "ok" : "no_such_charge";
    },

    async addExpense(passId, request) {
      if (!(await repo.findPass(passId))) return { status: "not_found" };
      if (request.visitDay !== null && !(await repo.listVisits(passId)).some((v) => v.day === request.visitDay)) return { status: "no_such_visit" };
      const expense = await repo.insertExpense(passId, request);
      // Checked after adding, like the grocery list, so two requests at once cannot both slip in under the limit.
      if ((await repo.countExpenses(passId)) > PASS_LIMITS.maxExpenses) {
        await repo.deleteExpense(passId, expense.id);
        return { status: "expense_limit" };
      }
      return { status: "added", expense };
    },

    async removeExpense(passId, expenseId) {
      return repo.deleteExpense(passId, expenseId);
    },
  };
}

export const passesService = createPassesService(passesRepository);
