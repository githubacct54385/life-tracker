import { weekdaysFromMask, weekdaysToMask, type HomeworkMark, type HomeworkPlan, type HomeworkTask, type TaskInput } from "@life-tracker/shared";
import type pg from "pg";
import { getPool } from "../db/connection.js";
import { currentUserId } from "../db/requestUser.js";

interface PlanRow {
  id: string;
  name: string;
  start_date: string;
  due_date: string;
  weekday_mask: number;
}
interface TaskRow {
  id: string;
  kind: "title" | "choice";
  title: string;
  options: string[] | null;
  pick_one: boolean;
}
interface MarkRow {
  task_id: string;
  day: string;
  value: string;
  done_on: string;
}

// Dates are read as text ("2026-12-07") so the driver never turns a calendar date into an instant in some time zone.
const PLAN_COLUMNS = "id, name, start_date::text AS start_date, due_date::text AS due_date, weekday_mask";
const toPlan = (row: PlanRow): HomeworkPlan => ({ id: Number(row.id), name: row.name, startDate: row.start_date, dueDate: row.due_date, weekdays: weekdaysFromMask(row.weekday_mask) });
const toTask = (row: TaskRow): HomeworkTask => (row.kind === "choice" ? { id: Number(row.id), kind: "choice", title: row.title, options: row.options ?? [], pickOne: row.pick_one } : { id: Number(row.id), kind: "title", title: row.title, options: null, pickOne: row.pick_one });
const toMark = (row: MarkRow): HomeworkMark => ({ taskId: Number(row.task_id), day: row.day, value: row.value, doneOn: row.done_on });

export interface NewPlan {
  name: string;
  startDate: string;
  dueDate: string;
  weekdays: number[];
}

export interface PlanFacts {
  taskIds: { planId: number; taskId: number; pickOne: boolean }[];
  offDays: { planId: number; day: string }[];
  marks: (HomeworkMark & { planId: number })[];
}

/** SQL for homework plans (HWK-01). No business rules: those live in services/homeworkService.ts. Every query is for the request's person. */
export interface HomeworkRepository {
  /** The person's plans, latest due date first. */
  listPlans(): Promise<HomeworkPlan[]>;
  countPlans(): Promise<number>;
  /** Every task id, break and mark of every plan of the person, for the counts in the plans list (three queries, not three per plan). */
  listPlanFacts(): Promise<PlanFacts>;
  /** Makes a plan with its tasks, all in one step: either everything is stored or nothing is. Returns the new plan's id. */
  insertPlan(plan: NewPlan, tasks: TaskInput[]): Promise<number>;
  /** Makes a new plan from the tasks of `sourceId`, in their order, with their options and nothing else (no marks, no breaks). One step: all or nothing. Undefined when the source is not this person's. */
  copyPlan(sourceId: number, plan: NewPlan): Promise<number | undefined>;
  /** Removes the plan with its tasks, breaks and marks. False when there is no such plan for this person. */
  deletePlan(planId: number): Promise<boolean>;
  findPlan(planId: number): Promise<HomeworkPlan | undefined>;
  /** Undefined when there is no such plan for this person. */
  renamePlan(planId: number, name: string): Promise<HomeworkPlan | undefined>;
  listTasks(planId: number): Promise<HomeworkTask[]>;
  /** Adds a task after the plan's last one. */
  insertTask(planId: number, task: TaskInput): Promise<HomeworkTask>;
  countTasks(planId: number): Promise<number>;
  /** Undefined when there is no such task in this person's plan. */
  renameTask(planId: number, taskId: number, title: string): Promise<HomeworkTask | undefined>;
  /** True when a task was removed. The tasks after it close up, so positions stay 0, 1, 2 and so on. */
  deleteTask(planId: number, taskId: number): Promise<boolean>;
  /** Puts the tasks in this order (every id of the plan, once each). */
  reorderTasks(planId: number, taskIds: number[]): Promise<void>;
  listOffDays(planId: number): Promise<string[]>;
  /** Switching an already switched-off date off again changes nothing. */
  addOffDay(planId: number, day: string): Promise<void>;
  removeOffDay(planId: number, day: string): Promise<void>;
  listMarks(planId: number): Promise<HomeworkMark[]>;
  countMarksOnTask(planId: number, taskId: number): Promise<number>;
  countMarksOnDay(planId: number, day: string): Promise<number>;
  /** Stores the value for this task and day, replacing one that is there. Two requests at once leave one row. */
  upsertMark(planId: number, taskId: number, day: string, value: string, doneOn: string): Promise<HomeworkMark | undefined>;
  deleteMark(planId: number, taskId: number, day: string): Promise<void>;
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

const insertTaskSql = "INSERT INTO homework_tasks (plan_id, user_id, position, title, kind, options, pick_one) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, kind, title, options, pick_one";

export const homeworkRepository: HomeworkRepository = {
  async listPlans() {
    const result = await getPool().query<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM homework_plans WHERE user_id = $1 ORDER BY due_date DESC, id DESC`, [currentUserId()]);
    return result.rows.map(toPlan);
  },

  async countPlans() {
    const result = await getPool().query<{ count: string }>("SELECT count(*) AS count FROM homework_plans WHERE user_id = $1", [currentUserId()]);
    return Number(result.rows[0]!.count);
  },

  async insertPlan(plan, tasks) {
    const userId = currentUserId();
    return inTransaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO homework_plans (user_id, name, start_date, due_date, weekday_mask) VALUES ($1, $2, $3, $4, $5) RETURNING id",
        [userId, plan.name, plan.startDate, plan.dueDate, weekdaysToMask(plan.weekdays)],
      );
      const planId = Number(inserted.rows[0]!.id);
      for (const [position, task] of tasks.entries()) {
        await client.query(insertTaskSql, [planId, userId, position, task.title, task.kind, task.kind === "choice" ? task.options : null, task.pickOne ?? false]);
      }
      return planId;
    });
  },

  async listPlanFacts() {
    const userId = currentUserId();
    const pool = getPool();
    const [tasks, offDays, marks] = await Promise.all([
      pool.query<{ plan_id: string; id: string; pick_one: boolean }>("SELECT plan_id, id, pick_one FROM homework_tasks WHERE user_id = $1", [userId]),
      pool.query<{ plan_id: string; day: string }>("SELECT plan_id, day::text AS day FROM homework_off_days WHERE user_id = $1", [userId]),
      pool.query<MarkRow & { plan_id: string }>("SELECT plan_id, task_id, day::text AS day, value, done_on::text AS done_on FROM homework_marks WHERE user_id = $1", [userId]),
    ]);
    return {
      taskIds: tasks.rows.map((r) => ({ planId: Number(r.plan_id), taskId: Number(r.id), pickOne: r.pick_one })),
      offDays: offDays.rows.map((r) => ({ planId: Number(r.plan_id), day: r.day })),
      marks: marks.rows.map((r) => ({ planId: Number(r.plan_id), ...toMark(r) })),
    };
  },

  async copyPlan(sourceId, plan) {
    const userId = currentUserId();
    return inTransaction(async (client) => {
      const source = await client.query("SELECT 1 FROM homework_plans WHERE id = $1 AND user_id = $2", [sourceId, userId]);
      if ((source.rowCount ?? 0) === 0) return undefined;
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO homework_plans (user_id, name, start_date, due_date, weekday_mask) VALUES ($1, $2, $3, $4, $5) RETURNING id",
        [userId, plan.name, plan.startDate, plan.dueDate, weekdaysToMask(plan.weekdays)],
      );
      const planId = Number(inserted.rows[0]!.id);
      await client.query(
        `INSERT INTO homework_tasks (plan_id, user_id, position, title, kind, options, pick_one)
         SELECT $1, user_id, position, title, kind, options, pick_one FROM homework_tasks WHERE plan_id = $2 AND user_id = $3 ORDER BY position`,
        [planId, sourceId, userId],
      );
      return planId;
    });
  },

  async deletePlan(planId) {
    // The tasks, breaks and marks go with the plan (ON DELETE CASCADE).
    const removed = await getPool().query("DELETE FROM homework_plans WHERE id = $1 AND user_id = $2", [planId, currentUserId()]);
    return (removed.rowCount ?? 0) > 0;
  },

  async findPlan(planId) {
    const result = await getPool().query<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM homework_plans WHERE id = $1 AND user_id = $2`, [planId, currentUserId()]);
    return result.rows[0] ? toPlan(result.rows[0]) : undefined;
  },

  async renamePlan(planId, name) {
    const result = await getPool().query<PlanRow>(`UPDATE homework_plans SET name = $3 WHERE id = $1 AND user_id = $2 RETURNING ${PLAN_COLUMNS}`, [planId, currentUserId(), name]);
    return result.rows[0] ? toPlan(result.rows[0]) : undefined;
  },

  async listTasks(planId) {
    const result = await getPool().query<TaskRow>("SELECT id, kind, title, options, pick_one FROM homework_tasks WHERE plan_id = $1 AND user_id = $2 ORDER BY position", [planId, currentUserId()]);
    return result.rows.map(toTask);
  },

  async insertTask(planId, task) {
    const userId = currentUserId();
    const result = await getPool().query<TaskRow>(
      `INSERT INTO homework_tasks (plan_id, user_id, position, title, kind, options, pick_one)
       SELECT $1, $2, COALESCE(MAX(position) + 1, 0), $3, $4, $5, $6 FROM homework_tasks WHERE plan_id = $1 AND user_id = $2
       RETURNING id, kind, title, options, pick_one`,
      [planId, userId, task.title, task.kind, task.kind === "choice" ? task.options : null, task.pickOne ?? false],
    );
    return toTask(result.rows[0]!);
  },

  async countTasks(planId) {
    const result = await getPool().query<{ count: string }>("SELECT count(*) AS count FROM homework_tasks WHERE plan_id = $1 AND user_id = $2", [planId, currentUserId()]);
    return Number(result.rows[0]!.count);
  },

  async renameTask(planId, taskId, title) {
    const result = await getPool().query<TaskRow>("UPDATE homework_tasks SET title = $4 WHERE id = $1 AND plan_id = $2 AND user_id = $3 RETURNING id, kind, title, options, pick_one", [taskId, planId, currentUserId(), title]);
    return result.rows[0] ? toTask(result.rows[0]) : undefined;
  },

  async deleteTask(planId, taskId) {
    const userId = currentUserId();
    return inTransaction(async (client) => {
      const removed = await client.query("DELETE FROM homework_tasks WHERE id = $1 AND plan_id = $2 AND user_id = $3", [taskId, planId, userId]);
      if ((removed.rowCount ?? 0) === 0) return false;
      // Close the gap: the tasks keep their order, numbered from 0 again.
      await client.query(
        `UPDATE homework_tasks t SET position = ranked.position
         FROM (SELECT id, row_number() OVER (ORDER BY position) - 1 AS position FROM homework_tasks WHERE plan_id = $1 AND user_id = $2) ranked
         WHERE t.id = ranked.id`,
        [planId, userId],
      );
      return true;
    });
  },

  async reorderTasks(planId, taskIds) {
    const userId = currentUserId();
    await inTransaction(async (client) => {
      for (const [position, taskId] of taskIds.entries()) {
        await client.query("UPDATE homework_tasks SET position = $4 WHERE id = $1 AND plan_id = $2 AND user_id = $3", [taskId, planId, userId, position]);
      }
    });
  },

  async listOffDays(planId) {
    const result = await getPool().query<{ day: string }>("SELECT day::text AS day FROM homework_off_days WHERE plan_id = $1 AND user_id = $2 ORDER BY day", [planId, currentUserId()]);
    return result.rows.map((row) => row.day);
  },

  async addOffDay(planId, day) {
    await getPool().query(
      "INSERT INTO homework_off_days (plan_id, user_id, day) SELECT id, user_id, $3::date FROM homework_plans WHERE id = $1 AND user_id = $2 ON CONFLICT (plan_id, day) DO NOTHING",
      [planId, currentUserId(), day],
    );
  },

  async removeOffDay(planId, day) {
    await getPool().query("DELETE FROM homework_off_days WHERE plan_id = $1 AND user_id = $2 AND day = $3::date", [planId, currentUserId(), day]);
  },

  async listMarks(planId) {
    const result = await getPool().query<MarkRow>("SELECT task_id, day::text AS day, value, done_on::text AS done_on FROM homework_marks WHERE plan_id = $1 AND user_id = $2 ORDER BY day, task_id", [planId, currentUserId()]);
    return result.rows.map(toMark);
  },

  async countMarksOnTask(planId, taskId) {
    const result = await getPool().query<{ count: string }>("SELECT count(*) AS count FROM homework_marks WHERE plan_id = $1 AND task_id = $2 AND user_id = $3", [planId, taskId, currentUserId()]);
    return Number(result.rows[0]!.count);
  },

  async countMarksOnDay(planId, day) {
    const result = await getPool().query<{ count: string }>("SELECT count(*) AS count FROM homework_marks WHERE plan_id = $1 AND day = $2::date AND user_id = $3", [planId, day, currentUserId()]);
    return Number(result.rows[0]!.count);
  },

  // A change to a mark keeps the date it was first recorded (a fixed typo is not a make-up); clearing and marking again records a new date.
  async upsertMark(planId, taskId, day, value, doneOn) {
    const result = await getPool().query<MarkRow>(
      `INSERT INTO homework_marks (task_id, plan_id, user_id, day, value, done_on)
       SELECT t.id, t.plan_id, t.user_id, $3::date, $4, $6::date FROM homework_tasks t WHERE t.id = $1 AND t.plan_id = $2 AND t.user_id = $5
       ON CONFLICT (task_id, day) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
       RETURNING task_id, day::text AS day, value, done_on::text AS done_on`,
      [taskId, planId, day, value, currentUserId(), doneOn],
    );
    return result.rows[0] ? toMark(result.rows[0]) : undefined;
  },

  async deleteMark(planId, taskId, day) {
    await getPool().query("DELETE FROM homework_marks WHERE plan_id = $1 AND task_id = $2 AND day = $3::date AND user_id = $4", [planId, taskId, day, currentUserId()]);
  },
};
