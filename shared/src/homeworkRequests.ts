// Homework request shapes (HWK-01), and the refusal the API answers with. Kept apart from homework.ts so the browser, which only reads
// answers, does not carry the request checks: zod schemas run when a file loads, so an unused schema in a shared file still ships.
import { z } from "zod";
import { HOMEWORK_LIMITS, isoDateSchema } from "./homework.js";

/** Weekdays 0 to 6, at least one, sorted and without repeats. */
export const weekdaysSchema = z
  .array(z.number().int().min(0).max(6))
  .min(1)
  .max(14)
  .transform((days) => [...new Set(days)].sort((a, b) => a - b));

const trimmed = (max: number) => z.string().trim().max(max);

const optionsSchema = z
  .array(trimmed(HOMEWORK_LIMITS.optionLength).min(1))
  .min(HOMEWORK_LIMITS.minOptions)
  .max(HOMEWORK_LIMITS.maxOptions)
  .refine((options) => new Set(options.map((option) => option.toLowerCase())).size === options.length, "options must all be different");

/** A task a parent defines: a title typed each day, or one pick from a choice board. `pickOne` (default false) puts it in the "pick at least one" group (HWK-04). */
export const taskInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("title"), title: trimmed(HOMEWORK_LIMITS.taskTitle).min(1), pickOne: z.boolean().optional() }),
  z.object({ kind: z.literal("choice"), title: trimmed(HOMEWORK_LIMITS.taskTitle).min(1), options: optionsSchema, pickOne: z.boolean().optional() }),
]);
export type TaskInput = z.infer<typeof taskInputSchema>;
export const addTaskRequestSchema = taskInputSchema;
export type AddTaskRequest = TaskInput;

export const planNameSchema = trimmed(HOMEWORK_LIMITS.planName).min(1);

export const createPlanRequestSchema = z.object({
  name: planNameSchema,
  startDate: isoDateSchema,
  dueDate: isoDateSchema,
  weekdays: weekdaysSchema,
  tasks: z.array(taskInputSchema).min(1).max(HOMEWORK_LIMITS.maxTasks),
});
export type CreatePlanRequest = z.infer<typeof createPlanRequestSchema>;

/** A copy of a plan (HWK-03): the new name, dates and pattern. The tasks come from the plan being copied, so none are sent. */
export const copyPlanRequestSchema = createPlanRequestSchema.omit({ tasks: true });
export type CopyPlanRequest = z.infer<typeof copyPlanRequestSchema>;

export const renamePlanRequestSchema = z.object({ name: planNameSchema });
export type RenamePlanRequest = z.infer<typeof renamePlanRequestSchema>;

export const renameTaskRequestSchema = z.object({ title: trimmed(HOMEWORK_LIMITS.taskTitle).min(1) });
export type RenameTaskRequest = z.infer<typeof renameTaskRequestSchema>;

export const reorderTasksRequestSchema = z.object({ taskIds: z.array(z.number().int().positive()).min(1).max(HOMEWORK_LIMITS.maxTasks) });
export type ReorderTasksRequest = z.infer<typeof reorderTasksRequestSchema>;

/** One mark: the value typed or picked for one task on one day. A blank value clears the mark. */
export const markRequestSchema = z.object({
  taskId: z.number().int().positive(),
  day: isoDateSchema,
  value: trimmed(HOMEWORK_LIMITS.markValue),
});
export type MarkRequest = z.infer<typeof markRequestSchema>;


/** Why a plan could not be made: its dates or pattern, or the person already has the most plans allowed. */
export const homeworkRefusalSchema = z.object({ error: z.enum(["invalid_plan", "plan_limit", "not_found", "not_a_plan_day", "day_has_marks", "task_has_marks", "last_task", "task_limit", "invalid_mark", "future_day", "bad_choice", "invalid_request"]), reason: z.string().optional() });
export type HomeworkRefusal = z.infer<typeof homeworkRefusalSchema>;
