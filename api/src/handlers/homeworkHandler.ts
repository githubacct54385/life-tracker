import { Hono, type Context } from "hono";
import {
  TIME_ZONE_HEADER,
  addTaskRequestSchema,
  copyPlanRequestSchema,
  createPlanRequestSchema,
  isRealDate,
  markRequestSchema,
  markResultSchema,
  planDetailSchema,
  planListResponseSchema,
  planSchema,
  renamePlanRequestSchema,
  renameTaskRequestSchema,
  reorderTasksRequestSchema,
  taskSchema,
} from "@life-tracker/shared";
import type { HomeworkService } from "../services/homeworkService.js";
import type { Logger } from "../telemetry/logger.js";

export interface HomeworkDeps {
  logger: Logger;
  homework: HomeworkService;
}

/** A plan or task id: a whole number, no sign, no leading zero. Anything else is a bad request, not "not found". */
const parseId = (raw: string): number | undefined => (/^[1-9]\d{0,14}$/.test(raw) ? Number(raw) : undefined);

const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
const bad = (c: Context) => c.json({ error: "invalid_request" }, 400);

/**
 * Routes under /api/homework (HWK-01). The person has already been confirmed by the app's middleware, and every query sees only their rows:
 * a plan that belongs to someone else answers "not found", exactly like one that does not exist (AC-HWK-01.7).
 */
export function homeworkRoutes({ logger, homework }: HomeworkDeps): Hono {
  const routes = new Hono();

  routes.get("/plans", async (c) => {
    const plans = await homework.listPlans(c.req.header(TIME_ZONE_HEADER));
    logger.info("homework.plans_listed", { rowCount: plans.length });
    return c.json(planListResponseSchema.parse({ plans }));
  });

  routes.post("/plans", async (c) => {
    const body = createPlanRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return bad(c);
    const outcome = await homework.createPlan(body.data);
    if (outcome.status === "invalid_plan") return c.json({ error: "invalid_plan", reason: outcome.reason }, 400);
    if (outcome.status === "plan_limit") return c.json({ error: "plan_limit" }, 409);
    logger.info("homework.plan_created", { rowCount: outcome.detail.tasks.length });
    return c.json(planDetailSchema.parse(outcome.detail), 201);
  });

  routes.post("/plans/:id/copy", async (c) => {
    const id = parseId(c.req.param("id"));
    const body = copyPlanRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !body.success) return bad(c);
    const outcome = await homework.copyPlan(id, body.data);
    if (outcome.status === "not_found") return notFound(c);
    if (outcome.status === "invalid_plan") return c.json({ error: "invalid_plan", reason: outcome.reason }, 400);
    if (outcome.status === "plan_limit") return c.json({ error: "plan_limit" }, 409);
    logger.info("homework.plan_copied", { rowCount: outcome.detail.tasks.length });
    return c.json(planDetailSchema.parse(outcome.detail), 201);
  });

  routes.delete("/plans/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === undefined) return bad(c);
    if (!(await homework.deletePlan(id))) return notFound(c);
    logger.info("homework.plan_deleted");
    return c.body(null, 204);
  });

  routes.get("/plans/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === undefined) return bad(c);
    const detail = await homework.getPlan(id);
    return detail ? c.json(planDetailSchema.parse(detail)) : notFound(c);
  });

  routes.put("/plans/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    const body = renamePlanRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !body.success) return bad(c);
    const plan = await homework.renamePlan(id, body.data.name);
    return plan ? c.json(planSchema.parse(plan)) : notFound(c);
  });

  routes.post("/plans/:id/tasks", async (c) => {
    const id = parseId(c.req.param("id"));
    const body = addTaskRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !body.success) return bad(c);
    const outcome = await homework.addTask(id, body.data);
    if (outcome.status === "not_found") return notFound(c);
    if (outcome.status === "task_limit") return c.json({ error: "task_limit" }, 409);
    return c.json(taskSchema.parse(outcome.task), 201);
  });

  // Registered before the one with a task id, so "reorder" is never read as an id.
  routes.post("/plans/:id/tasks/reorder", async (c) => {
    const id = parseId(c.req.param("id"));
    const body = reorderTasksRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !body.success) return bad(c);
    const outcome = await homework.reorderTasks(id, body.data.taskIds);
    if (outcome.status === "not_found") return notFound(c);
    if (outcome.status === "mismatch") return bad(c);
    return c.json({ tasks: outcome.tasks.map((task) => taskSchema.parse(task)) });
  });

  routes.put("/plans/:id/tasks/:taskId", async (c) => {
    const id = parseId(c.req.param("id"));
    const taskId = parseId(c.req.param("taskId"));
    const body = renameTaskRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || taskId === undefined || !body.success) return bad(c);
    const task = await homework.renameTask(id, taskId, body.data.title);
    return task ? c.json(taskSchema.parse(task)) : notFound(c);
  });

  routes.delete("/plans/:id/tasks/:taskId", async (c) => {
    const id = parseId(c.req.param("id"));
    const taskId = parseId(c.req.param("taskId"));
    if (id === undefined || taskId === undefined) return bad(c);
    const outcome = await homework.removeTask(id, taskId);
    if (outcome === "removed") return c.body(null, 204);
    return outcome === "not_found" ? notFound(c) : c.json({ error: outcome }, 409);
  });

  const offDay = (off: boolean) => async (c: Context) => {
    const id = parseId(c.req.param("id") ?? "");
    const day = c.req.param("day") ?? "";
    if (id === undefined || !isRealDate(day)) return bad(c);
    const outcome = await homework.setOffDay(id, day, off);
    if (outcome === "ok") return c.body(null, 204);
    return outcome === "not_found" ? notFound(c) : c.json({ error: outcome }, 409);
  };
  routes.put("/plans/:id/off-days/:day", offDay(true));
  routes.delete("/plans/:id/off-days/:day", offDay(false));

  routes.put("/plans/:id/marks", async (c) => {
    const id = parseId(c.req.param("id"));
    const body = markRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !body.success) return bad(c);
    const outcome = await homework.setMark(id, body.data, c.req.header(TIME_ZONE_HEADER));
    if (outcome.status === "ok") return c.json(markResultSchema.parse({ mark: outcome.mark }));
    if (outcome.status === "not_found") return notFound(c);
    if (outcome.status === "bad_choice") return c.json({ error: "bad_choice" }, 400);
    return c.json({ error: outcome.status }, 409);
  });

  return routes;
}
