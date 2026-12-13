import { Hono, type Context } from "hono";
import {
  TIME_ZONE_HEADER,
  addExpenseRequestSchema,
  chargeRequestSchema,
  expenseSchema,
  isRealDate,
  passDetailSchema,
  passListResponseSchema,
  savePassRequestSchema,
  visitRequestSchema,
} from "@life-tracker/shared";
import type { PassesService } from "../services/passesService.js";
import type { Logger } from "../telemetry/logger.js";

export interface PassesDeps {
  logger: Logger;
  passes: PassesService;
}

/** An id or a charge period: a whole number, no sign, no leading zero (a period may be 0). Anything else is a bad request, not "not found". */
const parseId = (raw: string): number | undefined => (/^[1-9]\d{0,14}$/.test(raw) ? Number(raw) : undefined);
const parsePeriod = (raw: string): number | undefined => (/^(0|[1-9]\d{0,3})$/.test(raw) ? Number(raw) : undefined);

const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
const bad = (c: Context) => c.json({ error: "invalid_request" }, 400);

/**
 * Routes under /api/passes (PAS-01). The person has already been confirmed by the app's middleware, and every query sees only their rows:
 * a pass that belongs to someone else answers "not found", exactly like one that does not exist (AC-PAS-01.10).
 */
export function passesRoutes({ logger, passes }: PassesDeps): Hono {
  const routes = new Hono();
  const zone = (c: Context) => c.req.header(TIME_ZONE_HEADER);

  routes.get("/", async (c) => {
    const list = await passes.listPasses(zone(c));
    logger.info("passes.listed", { rowCount: list.length });
    return c.json(passListResponseSchema.parse({ passes: list }));
  });

  routes.post("/", async (c) => {
    const body = savePassRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return bad(c);
    const outcome = await passes.createPass(body.data, zone(c));
    if (outcome.status === "saved") {
      logger.info("passes.created");
      return c.json(passDetailSchema.parse(outcome.detail), 201);
    }
    return outcome.status === "pass_limit" ? c.json({ error: "pass_limit" }, 409) : c.json({ error: outcome.status }, 400);
  });

  routes.get("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === undefined) return bad(c);
    const detail = await passes.getPass(id, zone(c));
    return detail ? c.json(passDetailSchema.parse(detail)) : notFound(c);
  });

  routes.put("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    const body = savePassRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !body.success) return bad(c);
    const outcome = await passes.updatePass(id, body.data, zone(c));
    if (outcome.status === "saved") return c.json(passDetailSchema.parse(outcome.detail));
    if (outcome.status === "not_found") return notFound(c);
    return c.json({ error: outcome.status }, outcome.status === "visits_outside_dates" ? 409 : 400);
  });

  routes.delete("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === undefined) return bad(c);
    if (!(await passes.deletePass(id))) return notFound(c);
    logger.info("passes.deleted");
    return c.body(null, 204);
  });

  routes.put("/:id/visits/:day", async (c) => {
    const id = parseId(c.req.param("id"));
    const day = c.req.param("day");
    const body = visitRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !isRealDate(day) || !body.success) return bad(c);
    const outcome = await passes.setVisit(id, day, body.data, zone(c));
    if (outcome === "ok") return c.body(null, 204);
    return outcome === "not_found" ? notFound(c) : c.json({ error: outcome }, 400);
  });

  routes.delete("/:id/visits/:day", async (c) => {
    const id = parseId(c.req.param("id"));
    const day = c.req.param("day");
    if (id === undefined || !isRealDate(day)) return bad(c);
    return (await passes.removeVisit(id, day)) === "ok" ? c.body(null, 204) : notFound(c);
  });

  routes.put("/:id/charges/:period", async (c) => {
    const id = parseId(c.req.param("id"));
    const period = parsePeriod(c.req.param("period"));
    const body = chargeRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || period === undefined || !body.success) return bad(c);
    const outcome = await passes.setCharge(id, period, body.data, zone(c));
    return outcome === "ok" ? c.body(null, 204) : notFound(c);
  });

  routes.delete("/:id/charges/:period", async (c) => {
    const id = parseId(c.req.param("id"));
    const period = parsePeriod(c.req.param("period"));
    if (id === undefined || period === undefined) return bad(c);
    return (await passes.resetCharge(id, period)) === "ok" ? c.body(null, 204) : notFound(c);
  });

  routes.post("/:id/expenses", async (c) => {
    const id = parseId(c.req.param("id"));
    const body = addExpenseRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !body.success) return bad(c);
    const outcome = await passes.addExpense(id, body.data);
    if (outcome.status === "added") return c.json(expenseSchema.parse(outcome.expense), 201);
    if (outcome.status === "not_found") return notFound(c);
    return c.json({ error: outcome.status }, outcome.status === "expense_limit" ? 409 : 400);
  });

  routes.delete("/:id/expenses/:expenseId", async (c) => {
    const id = parseId(c.req.param("id"));
    const expenseId = parseId(c.req.param("expenseId"));
    if (id === undefined || expenseId === undefined) return bad(c);
    return (await passes.removeExpense(id, expenseId)) ? c.body(null, 204) : notFound(c);
  });

  return routes;
}
