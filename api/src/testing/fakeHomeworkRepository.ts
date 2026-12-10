// In-memory stand-in for the homework repository, for service and handler unit tests. It keeps each row's person, so a test can switch
// the person (`as`) and prove that one person cannot reach another's plan. Synthetic data only.
import { weekdaysFromMask, weekdaysToMask, type HomeworkMark, type HomeworkPlan, type HomeworkTask } from "@life-tracker/shared";
import type { HomeworkRepository } from "../repositories/homeworkRepository.js";

interface PlanRow {
  id: number;
  userId: number;
  name: string;
  startDate: string;
  dueDate: string;
  mask: number;
}
interface TaskRow {
  id: number;
  planId: number;
  userId: number;
  position: number;
  task: HomeworkTask;
}
interface MarkRow extends HomeworkMark {
  planId: number;
  userId: number;
}
interface OffRow {
  planId: number;
  userId: number;
  day: string;
}

export function fakeHomeworkRepo(): HomeworkRepository & { as(userId: number): void; plans: PlanRow[]; tasks: TaskRow[]; marks: MarkRow[]; off: OffRow[] } {
  let user = 1;
  let nextPlan = 1;
  let nextTask = 1;
  const plans: PlanRow[] = [];
  const tasks: TaskRow[] = [];
  const marks: MarkRow[] = [];
  const off: OffRow[] = [];
  const mine = (planId: number) => plans.find((p) => p.id === planId && p.userId === user);
  const toPlan = (p: PlanRow): HomeworkPlan => ({ id: p.id, name: p.name, startDate: p.startDate, dueDate: p.dueDate, weekdays: weekdaysFromMask(p.mask) });
  const planTasks = (planId: number) => tasks.filter((t) => t.planId === planId && t.userId === user).sort((a, b) => a.position - b.position);

  return {
    plans,
    tasks,
    marks,
    off,
    as(userId) {
      user = userId;
    },
    async listPlans() {
      return plans
        .filter((p) => p.userId === user)
        .sort((a, b) => (a.dueDate === b.dueDate ? b.id - a.id : a.dueDate < b.dueDate ? 1 : -1))
        .map(toPlan);
    },
    async countPlans() {
      return plans.filter((p) => p.userId === user).length;
    },
    async insertPlan(plan, newTasks) {
      const row: PlanRow = { id: nextPlan++, userId: user, name: plan.name, startDate: plan.startDate, dueDate: plan.dueDate, mask: weekdaysToMask(plan.weekdays) };
      plans.push(row);
      for (const [position, task] of newTasks.entries()) {
        const id = nextTask++;
        tasks.push({ id, planId: row.id, userId: user, position, task: task.kind === "choice" ? { id, kind: "choice", title: task.title, options: [...task.options], pickOne: task.pickOne ?? false } : { id, kind: "title", title: task.title, options: null, pickOne: task.pickOne ?? false } });
      }
      return row.id;
    },
    async listPlanFacts() {
      return {
        taskIds: tasks.filter((t) => t.userId === user).map((t) => ({ planId: t.planId, taskId: t.id, pickOne: t.task.pickOne })),
        offDays: off.filter((o) => o.userId === user).map((o) => ({ planId: o.planId, day: o.day })),
        marks: marks.filter((m) => m.userId === user).map(({ planId, taskId, day, value, doneOn }) => ({ planId, taskId, day, value, doneOn })),
      };
    },
    async copyPlan(sourceId, plan) {
      if (!mine(sourceId)) return undefined;
      const row: PlanRow = { id: nextPlan++, userId: user, name: plan.name, startDate: plan.startDate, dueDate: plan.dueDate, mask: weekdaysToMask(plan.weekdays) };
      plans.push(row);
      for (const source of planTasks(sourceId)) {
        const id = nextTask++;
        tasks.push({ id, planId: row.id, userId: user, position: source.position, task: { ...source.task, id } as HomeworkTask });
      }
      return row.id;
    },
    async deletePlan(planId) {
      const index = plans.findIndex((p) => p.id === planId && p.userId === user);
      if (index < 0) return false;
      plans.splice(index, 1);
      for (const list of [tasks, marks, off]) for (let i = list.length - 1; i >= 0; i--) if (list[i]!.planId === planId) list.splice(i, 1);
      return true;
    },
    async findPlan(planId) {
      const row = mine(planId);
      return row && toPlan(row);
    },
    async renamePlan(planId, name) {
      const row = mine(planId);
      if (row) row.name = name;
      return row && toPlan(row);
    },
    async listTasks(planId) {
      return planTasks(planId).map((t) => ({ ...t.task }) as HomeworkTask);
    },
    async insertTask(planId, task) {
      const id = nextTask++;
      const position = planTasks(planId).length === 0 ? 0 : Math.max(...planTasks(planId).map((t) => t.position)) + 1;
      const stored: HomeworkTask = task.kind === "choice" ? { id, kind: "choice", title: task.title, options: [...task.options], pickOne: task.pickOne ?? false } : { id, kind: "title", title: task.title, options: null, pickOne: task.pickOne ?? false };
      tasks.push({ id, planId, userId: user, position, task: stored });
      return { ...stored };
    },
    async countTasks(planId) {
      return planTasks(planId).length;
    },
    async renameTask(planId, taskId, title) {
      const row = planTasks(planId).find((t) => t.id === taskId);
      if (row) row.task = { ...row.task, title } as HomeworkTask;
      return row && ({ ...row.task } as HomeworkTask);
    },
    async deleteTask(planId, taskId) {
      const index = tasks.findIndex((t) => t.id === taskId && t.planId === planId && t.userId === user);
      if (index < 0) return false;
      tasks.splice(index, 1);
      for (const [position, row] of planTasks(planId).entries()) row.position = position;
      for (let i = marks.length - 1; i >= 0; i--) if (marks[i]!.taskId === taskId) marks.splice(i, 1);
      return true;
    },
    async reorderTasks(planId, taskIds) {
      for (const [position, id] of taskIds.entries()) {
        const row = planTasks(planId).find((t) => t.id === id);
        if (row) row.position = position;
      }
    },
    async listOffDays(planId) {
      return off
        .filter((o) => o.planId === planId && o.userId === user)
        .map((o) => o.day)
        .sort();
    },
    async addOffDay(planId, day) {
      if (!mine(planId) || off.some((o) => o.planId === planId && o.day === day)) return;
      off.push({ planId, userId: user, day });
    },
    async removeOffDay(planId, day) {
      const index = off.findIndex((o) => o.planId === planId && o.day === day && o.userId === user);
      if (index >= 0) off.splice(index, 1);
    },
    async listMarks(planId) {
      return marks
        .filter((m) => m.planId === planId && m.userId === user)
        .sort((a, b) => (a.day === b.day ? a.taskId - b.taskId : a.day < b.day ? -1 : 1))
        .map(({ taskId, day, value, doneOn }) => ({ taskId, day, value, doneOn }));
    },
    async countMarksOnTask(planId, taskId) {
      return marks.filter((m) => m.planId === planId && m.taskId === taskId && m.userId === user).length;
    },
    async countMarksOnDay(planId, day) {
      return marks.filter((m) => m.planId === planId && m.day === day && m.userId === user).length;
    },
    async upsertMark(planId, taskId, day, value, doneOn) {
      if (!planTasks(planId).some((t) => t.id === taskId)) return undefined;
      const existing = marks.find((m) => m.taskId === taskId && m.day === day);
      if (existing) existing.value = value; // keeps the date it was first recorded
      else marks.push({ taskId, day, value, doneOn, planId, userId: user });
      const mark = existing ?? { taskId, day, value, doneOn };
      return { taskId: mark.taskId, day: mark.day, value: mark.value, doneOn: mark.doneOn };
    },
    async deleteMark(planId, taskId, day) {
      const index = marks.findIndex((m) => m.planId === planId && m.taskId === taskId && m.day === day && m.userId === user);
      if (index >= 0) marks.splice(index, 1);
    },
  };
}
