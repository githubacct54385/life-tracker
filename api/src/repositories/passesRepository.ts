import type { Pass, PassExpense, PassPerson, PassPersonInput, PassVisit, SavePassRequest, StoredCharge } from "@life-tracker/shared";
import type pg from "pg";
import { getPool } from "../db/connection.js";
import { currentUserId } from "../db/requestUser.js";

interface PassRow {
  id: string;
  name: string;
  billing: "monthly" | "yearly";
  start_date: string;
  end_date: string | null;
  renewed_from_id: string | null;
}
interface PersonRow {
  id: string;
  pass_id: string;
  name: string;
  tier: string;
  price_cents: number;
  walk_up_cents: number | null;
}
interface ExpenseRow {
  id: string;
  label: string;
  amount_cents: number;
  spent_on: string;
  visit_day: string | null;
}

// Dates are read as text ("2026-12-07") so the driver never turns a calendar date into an instant in some time zone.
const PASS_COLUMNS = "id, name, billing, start_date::text AS start_date, end_date::text AS end_date, renewed_from_id";
const toPerson = (row: PersonRow): PassPerson => ({ id: Number(row.id), name: row.name, tier: row.tier, priceCents: row.price_cents, walkUpCents: row.walk_up_cents });
const toPass = (row: PassRow, people: PassPerson[]): Pass => ({
  id: Number(row.id),
  name: row.name,
  billing: row.billing,
  startDate: row.start_date,
  endDate: row.end_date,
  renewedFromId: row.renewed_from_id === null ? null : Number(row.renewed_from_id),
  people,
});
const toExpense = (row: ExpenseRow): PassExpense => ({ id: Number(row.id), label: row.label, amountCents: row.amount_cents, spentOn: row.spent_on, visitDay: row.visit_day });

export interface NewExpense {
  label: string;
  amountCents: number;
  spentOn: string;
  visitDay: string | null;
}

/** Everything about every pass of the person that the list needs, in a few queries rather than a few per pass. */
export interface PassFacts {
  visits: (PassVisit & { passId: number })[];
  charges: (StoredCharge & { passId: number })[];
  expenses: (PassExpense & { passId: number })[];
}

/** SQL for passes (PAS-01). No business rules: those live in services/passesService.ts. Every query is for the request's person. */
export interface PassesRepository {
  /** The person's passes, newest start first, each with its people. */
  listPasses(): Promise<Pass[]>;
  countPasses(): Promise<number>;
  listPassFacts(): Promise<PassFacts>;
  findPass(passId: number): Promise<Pass | undefined>;
  /** Makes the pass with its people in one step. Returns its id. */
  insertPass(pass: SavePassRequest): Promise<number>;
  /** Changes the pass. People sent with an id are kept (and changed), the rest are added, and the ones left out are removed with their visits. Undefined when it is not this person's. */
  updatePass(passId: number, pass: SavePassRequest): Promise<Pass | undefined>;
  /** Removes the pass with its people, visits, charges and expenses. A pass that was renewed from it just loses the link. */
  deletePass(passId: number): Promise<boolean>;
  listVisits(passId: number): Promise<PassVisit[]>;
  /** Stores who went on a day, replacing what was there. Two requests at once leave one visit. */
  setVisit(passId: number, day: string, personIds: number[]): Promise<void>;
  deleteVisit(passId: number, day: string): Promise<boolean>;
  listCharges(passId: number): Promise<StoredCharge[]>;
  upsertCharge(passId: number, charge: StoredCharge): Promise<void>;
  /** Back to the assumed charge. */
  deleteCharge(passId: number, period: number): Promise<boolean>;
  listExpenses(passId: number): Promise<PassExpense[]>;
  countExpenses(passId: number): Promise<number>;
  insertExpense(passId: number, expense: NewExpense): Promise<PassExpense>;
  deleteExpense(passId: number, expenseId: number): Promise<boolean>;
}

async function inTransaction<T>(run: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The connection is gone; the database has already undone the step.
    }
    throw error;
  } finally {
    client.release();
  }
}

const insertPersonSql = "INSERT INTO pass_people (pass_id, user_id, position, name, tier, price_cents, walk_up_cents) VALUES ($1, $2, $3, $4, $5, $6, $7)";

async function peopleOf(passIds: number[], userId: number): Promise<Map<number, PassPerson[]>> {
  const result = await getPool().query<PersonRow>("SELECT id, pass_id, name, tier, price_cents, walk_up_cents FROM pass_people WHERE pass_id = ANY($1::bigint[]) AND user_id = $2 ORDER BY position, id", [passIds, userId]);
  const byPass = new Map<number, PassPerson[]>();
  for (const row of result.rows) byPass.set(Number(row.pass_id), [...(byPass.get(Number(row.pass_id)) ?? []), toPerson(row)]);
  return byPass;
}

export const passesRepository: PassesRepository = {
  async listPasses() {
    const userId = currentUserId();
    const passes = await getPool().query<PassRow>(`SELECT ${PASS_COLUMNS} FROM passes WHERE user_id = $1 ORDER BY start_date DESC, id DESC`, [userId]);
    const people = await peopleOf(passes.rows.map((r) => Number(r.id)), userId);
    return passes.rows.map((row) => toPass(row, people.get(Number(row.id)) ?? []));
  },

  async countPasses() {
    const result = await getPool().query<{ count: string }>("SELECT count(*) AS count FROM passes WHERE user_id = $1", [currentUserId()]);
    return Number(result.rows[0]!.count);
  },

  async listPassFacts() {
    const userId = currentUserId();
    const pool = getPool();
    const [visits, charges, expenses] = await Promise.all([
      pool.query<{ pass_id: string; day: string; person_ids: string[] }>(
        "SELECT pass_id, day::text AS day, array_agg(person_id ORDER BY person_id)::text[] AS person_ids FROM pass_visit_people WHERE user_id = $1 GROUP BY pass_id, day",
        [userId],
      ),
      pool.query<{ pass_id: string; period: number; charged_on: string; amount_cents: number }>("SELECT pass_id, period, charged_on::text AS charged_on, amount_cents FROM pass_charges WHERE user_id = $1", [userId]),
      pool.query<ExpenseRow & { pass_id: string }>("SELECT id, pass_id, label, amount_cents, spent_on::text AS spent_on, visit_day::text AS visit_day FROM pass_expenses WHERE user_id = $1", [userId]),
    ]);
    return {
      visits: visits.rows.map((r) => ({ passId: Number(r.pass_id), day: r.day, personIds: r.person_ids.map(Number) })),
      charges: charges.rows.map((r) => ({ passId: Number(r.pass_id), period: r.period, chargedOn: r.charged_on, amountCents: r.amount_cents })),
      expenses: expenses.rows.map((r) => ({ passId: Number(r.pass_id), ...toExpense(r) })),
    };
  },

  async findPass(passId) {
    const userId = currentUserId();
    const result = await getPool().query<PassRow>(`SELECT ${PASS_COLUMNS} FROM passes WHERE id = $1 AND user_id = $2`, [passId, userId]);
    const row = result.rows[0];
    if (!row) return undefined;
    return toPass(row, (await peopleOf([passId], userId)).get(passId) ?? []);
  },

  async insertPass(pass) {
    const userId = currentUserId();
    return inTransaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO passes (user_id, name, billing, start_date, end_date, renewed_from_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        [userId, pass.name, pass.billing, pass.startDate, pass.endDate, pass.renewedFromId],
      );
      const passId = Number(inserted.rows[0]!.id);
      for (const [position, person] of pass.people.entries()) await client.query(insertPersonSql, [passId, userId, position, person.name, person.tier, person.priceCents, person.walkUpCents]);
      return passId;
    });
  },

  async updatePass(passId, pass) {
    const userId = currentUserId();
    const changed = await inTransaction(async (client) => {
      const updated = await client.query(
        "UPDATE passes SET name = $3, billing = $4, start_date = $5, end_date = $6, renewed_from_id = $7 WHERE id = $1 AND user_id = $2",
        [passId, userId, pass.name, pass.billing, pass.startDate, pass.endDate, pass.renewedFromId],
      );
      if ((updated.rowCount ?? 0) === 0) return false;
      const keep = pass.people.flatMap((p: PassPersonInput) => (p.id === undefined ? [] : [p.id]));
      // People left out go, and their visits with them (the visit rows cascade); a visit nobody is left on goes too.
      await client.query("DELETE FROM pass_people WHERE pass_id = $1 AND user_id = $2 AND NOT (id = ANY($3::bigint[]))", [passId, userId, keep]);
      for (const [position, person] of pass.people.entries()) {
        if (person.id !== undefined) {
          const result = await client.query("UPDATE pass_people SET position = $4, name = $5, tier = $6, price_cents = $7, walk_up_cents = $8 WHERE id = $1 AND pass_id = $2 AND user_id = $3", [person.id, passId, userId, position, person.name, person.tier, person.priceCents, person.walkUpCents]);
          if ((result.rowCount ?? 0) === 0) await client.query(insertPersonSql, [passId, userId, position, person.name, person.tier, person.priceCents, person.walkUpCents]);
        } else {
          await client.query(insertPersonSql, [passId, userId, position, person.name, person.tier, person.priceCents, person.walkUpCents]);
        }
      }
      await client.query("DELETE FROM pass_visits v WHERE v.pass_id = $1 AND v.user_id = $2 AND NOT EXISTS (SELECT 1 FROM pass_visit_people p WHERE p.pass_id = v.pass_id AND p.day = v.day)", [passId, userId]);
      return true;
    });
    return changed ? this.findPass(passId) : undefined;
  },

  async deletePass(passId) {
    // The people, visits, charges and expenses go with the pass (ON DELETE CASCADE).
    const removed = await getPool().query("DELETE FROM passes WHERE id = $1 AND user_id = $2", [passId, currentUserId()]);
    return (removed.rowCount ?? 0) > 0;
  },

  async listVisits(passId) {
    const result = await getPool().query<{ day: string; person_ids: string[] }>(
      "SELECT day::text AS day, array_agg(person_id ORDER BY person_id)::text[] AS person_ids FROM pass_visit_people WHERE pass_id = $1 AND user_id = $2 GROUP BY day ORDER BY day",
      [passId, currentUserId()],
    );
    return result.rows.map((r) => ({ day: r.day, personIds: r.person_ids.map(Number) }));
  },

  async setVisit(passId, day, personIds) {
    const userId = currentUserId();
    await inTransaction(async (client) => {
      await client.query("INSERT INTO pass_visits (pass_id, user_id, day) VALUES ($1, $2, $3) ON CONFLICT (pass_id, day) DO NOTHING", [passId, userId, day]);
      await client.query("DELETE FROM pass_visit_people WHERE pass_id = $1 AND user_id = $2 AND day = $3", [passId, userId, day]);
      await client.query(
        "INSERT INTO pass_visit_people (pass_id, user_id, day, person_id) SELECT $1, $2, $3, id FROM pass_people WHERE pass_id = $1 AND user_id = $2 AND id = ANY($4::bigint[])",
        [passId, userId, day, personIds],
      );
    });
  },

  async deleteVisit(passId, day) {
    const removed = await getPool().query("DELETE FROM pass_visits WHERE pass_id = $1 AND user_id = $2 AND day = $3", [passId, currentUserId(), day]);
    return (removed.rowCount ?? 0) > 0;
  },

  async listCharges(passId) {
    const result = await getPool().query<{ period: number; charged_on: string; amount_cents: number }>("SELECT period, charged_on::text AS charged_on, amount_cents FROM pass_charges WHERE pass_id = $1 AND user_id = $2 ORDER BY period", [passId, currentUserId()]);
    return result.rows.map((r) => ({ period: r.period, chargedOn: r.charged_on, amountCents: r.amount_cents }));
  },

  async upsertCharge(passId, charge) {
    await getPool().query(
      `INSERT INTO pass_charges (pass_id, user_id, period, charged_on, amount_cents) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (pass_id, period) DO UPDATE SET charged_on = $4, amount_cents = $5, updated_at = now()`,
      [passId, currentUserId(), charge.period, charge.chargedOn, charge.amountCents],
    );
  },

  async deleteCharge(passId, period) {
    const removed = await getPool().query("DELETE FROM pass_charges WHERE pass_id = $1 AND user_id = $2 AND period = $3", [passId, currentUserId(), period]);
    return (removed.rowCount ?? 0) > 0;
  },

  async listExpenses(passId) {
    const result = await getPool().query<ExpenseRow>("SELECT id, label, amount_cents, spent_on::text AS spent_on, visit_day::text AS visit_day FROM pass_expenses WHERE pass_id = $1 AND user_id = $2 ORDER BY spent_on, id", [passId, currentUserId()]);
    return result.rows.map(toExpense);
  },

  async countExpenses(passId) {
    const result = await getPool().query<{ count: string }>("SELECT count(*) AS count FROM pass_expenses WHERE pass_id = $1 AND user_id = $2", [passId, currentUserId()]);
    return Number(result.rows[0]!.count);
  },

  async insertExpense(passId, expense) {
    const result = await getPool().query<ExpenseRow>(
      "INSERT INTO pass_expenses (pass_id, user_id, label, amount_cents, spent_on, visit_day) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, label, amount_cents, spent_on::text AS spent_on, visit_day::text AS visit_day",
      [passId, currentUserId(), expense.label, expense.amountCents, expense.spentOn, expense.visitDay],
    );
    return toExpense(result.rows[0]!);
  },

  async deleteExpense(passId, expenseId) {
    const removed = await getPool().query("DELETE FROM pass_expenses WHERE id = $1 AND pass_id = $2 AND user_id = $3", [expenseId, passId, currentUserId()]);
    return (removed.rowCount ?? 0) > 0;
  },
};
