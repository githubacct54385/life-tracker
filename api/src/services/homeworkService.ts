// Business rules for homework plans (HWK-01). A plan is made with its tasks in one step; its dates and weekday pattern are fixed once made
// (the copy in HWK-03 is how a new stretch is started). Breaks, tasks and marks are checked here, so the screen is never the only guard.
// Nothing here touches SQL, and nothing here can see another person's plan: the repository only ever answers for the request's person.
import {
  calendarDateIn,
  checkPlanShape,
  coveredDays,
  HOMEWORK_LIMITS,
  isValidTimeZone,
  type CreatePlanRequest,
  type HomeworkMark,
  type HomeworkPlan,
  type HomeworkTask,
  type MarkRequest,
  type PlanDetail,
  type PlanShapeProblem,
  type TaskInput,
} from "@life-tracker/shared";
import { homeworkRepository, type HomeworkRepository } from "../repositories/homeworkRepository.js";
import { DEFAULT_OWNER_TIME_ZONE } from "./odometerService.js";

export type CreatePlanOutcome = { status: "created"; detail: PlanDetail } | { status: "invalid_plan"; reason: PlanShapeProblem } | { status: "plan_limit" };
export type AddTaskOutcome = { status: "added"; task: HomeworkTask } | { status: "task_limit" } | { status: "not_found" };
export type RemoveTaskOutcome = "removed" | "not_found" | "task_has_marks" | "last_task";
export type ReorderOutcome = { status: "ok"; tasks: HomeworkTask[] } | { status: "not_found" } | { status: "mismatch" };
export type OffDayOutcome = "ok" | "not_found" | "not_a_plan_day" | "day_has_marks";
export type MarkOutcome = { status: "ok"; mark: HomeworkMark | null } | { status: "not_found" | "not_a_plan_day" | "future_day" | "bad_choice" };

export interface HomeworkService {
  listPlans(): Promise<HomeworkPlan[]>;
  createPlan(request: CreatePlanRequest): Promise<CreatePlanOutcome>;
  /** The plan with its tasks, breaks and marks. Undefined when it is not this person's. */
  getPlan(planId: number): Promise<PlanDetail | undefined>;
  renamePlan(planId: number, name: string): Promise<HomeworkPlan | undefined>;
  addTask(planId: number, task: TaskInput): Promise<AddTaskOutcome>;
  renameTask(planId: number, taskId: number, title: string): Promise<HomeworkTask | undefined>;
  removeTask(planId: number, taskId: number): Promise<RemoveTaskOutcome>;
  reorderTasks(planId: number, taskIds: number[]): Promise<ReorderOutcome>;
  /** Switches a date off (a break) or back on. Only a date the weekday pattern covers can be switched, and not while it has marks. */
  setOffDay(planId: number, day: string, off: boolean): Promise<OffDayOutcome>;
  /** Sets, changes or (with a blank value) clears what was done for a task on a day. `timeZone` decides which day is today. */
  setMark(planId: number, request: MarkRequest, timeZone?: string): Promise<MarkOutcome>;
}

export interface HomeworkServiceOptions {
  now?: () => Date;
  timeZone?: string;
}

export function createHomeworkService(repo: HomeworkRepository, options: HomeworkServiceOptions = {}): HomeworkService {
  const now = options.now ?? (() => new Date());
  const defaultZone = options.timeZone ?? DEFAULT_OWNER_TIME_ZONE;

  async function detailOf(plan: HomeworkPlan): Promise<PlanDetail> {
    const [tasks, offDays, marks] = await Promise.all([repo.listTasks(plan.id), repo.listOffDays(plan.id), repo.listMarks(plan.id)]);
    return { plan, tasks, offDays, marks };
  }

  return {
    listPlans: () => repo.listPlans(),

    async createPlan(request) {
      const problem = checkPlanShape(request);
      if (problem) return { status: "invalid_plan", reason: problem };
      if ((await repo.countPlans()) >= HOMEWORK_LIMITS.maxPlans) return { status: "plan_limit" };
      const planId = await repo.insertPlan({ name: request.name, startDate: request.startDate, dueDate: request.dueDate, weekdays: request.weekdays }, request.tasks);
      const plan = (await repo.findPlan(planId))!;
      return { status: "created", detail: await detailOf(plan) };
    },

    async getPlan(planId) {
      const plan = await repo.findPlan(planId);
      return plan && detailOf(plan);
    },

    renamePlan: (planId, name) => repo.renamePlan(planId, name),

    async addTask(planId, task) {
      if (!(await repo.findPlan(planId))) return { status: "not_found" };
      const added = await repo.insertTask(planId, task);
      // Checked after adding, like the grocery list, so two requests at once cannot both slip in under the limit.
      if ((await repo.countTasks(planId)) > HOMEWORK_LIMITS.maxTasks) {
        await repo.deleteTask(planId, added.id);
        return { status: "task_limit" };
      }
      return { status: "added", task: added };
    },

    async renameTask(planId, taskId, title) {
      return repo.renameTask(planId, taskId, title);
    },

    async removeTask(planId, taskId) {
      if (!(await repo.findPlan(planId))) return "not_found";
      const tasks = await repo.listTasks(planId);
      if (!tasks.some((task) => task.id === taskId)) return "not_found";
      if ((await repo.countMarksOnTask(planId, taskId)) > 0) return "task_has_marks";
      if (tasks.length === 1) return "last_task";
      return (await repo.deleteTask(planId, taskId)) ? "removed" : "not_found";
    },

    async reorderTasks(planId, taskIds) {
      if (!(await repo.findPlan(planId))) return { status: "not_found" };
      const tasks = await repo.listTasks(planId);
      const same = taskIds.length === tasks.length && new Set(taskIds).size === taskIds.length && tasks.every((task) => taskIds.includes(task.id));
      if (!same) return { status: "mismatch" };
      await repo.reorderTasks(planId, taskIds);
      return { status: "ok", tasks: await repo.listTasks(planId) };
    },

    async setOffDay(planId, day, off) {
      const plan = await repo.findPlan(planId);
      if (!plan) return "not_found";
      // A date can be switched only while the pattern covers it: not before the start, not after the due date, not a weekday the pattern leaves out.
      const inPattern = coveredDays(plan, []).includes(day);
      if (!inPattern) return "not_a_plan_day";
      if (off) {
        if ((await repo.countMarksOnDay(planId, day)) > 0) return "day_has_marks";
        await repo.addOffDay(planId, day);
      } else {
        await repo.removeOffDay(planId, day);
      }
      return "ok";
    },

    async setMark(planId, request, timeZone) {
      const plan = await repo.findPlan(planId);
      if (!plan) return { status: "not_found" };
      const task = (await repo.listTasks(planId)).find((candidate) => candidate.id === request.taskId);
      if (!task) return { status: "not_found" };
      const covered = coveredDays(plan, await repo.listOffDays(planId));
      if (!covered.includes(request.day)) return { status: "not_a_plan_day" };
      const today = calendarDateIn(isValidTimeZone(timeZone) ? timeZone : defaultZone, now());
      if (request.day > today) return { status: "future_day" };
      if (request.value === "") {
        await repo.deleteMark(planId, task.id, request.day);
        return { status: "ok", mark: null };
      }
      if (task.kind === "choice" && !task.options.includes(request.value)) return { status: "bad_choice" };
      const mark = await repo.upsertMark(planId, task.id, request.day, request.value, today);
      return mark ? { status: "ok", mark } : { status: "not_found" };
    },
  };
}

export const homeworkService = createHomeworkService(homeworkRepository);
