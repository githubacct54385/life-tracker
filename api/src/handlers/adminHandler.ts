// Routes under /api/admin (SET-08, ADR-0026) and /api/me. The person has already been confirmed by the app's middleware. Here an admin
// check comes first for every admin route and every method: anyone who is not an admin gets "not found", the same answer as a path
// that does not exist, so nobody learns the page is there (AC-SET-08.1). The role is read from the person's row on every request.
import { Hono } from "hono";
import { deleteDataRequestSchema, adminPeopleResponseSchema, adminPersonSchema, inviteRequestSchema, inviteResponseSchema, meResponseSchema } from "@life-tracker/shared";
import { deleteMyDataRequestSchema, deleteMyDataResponseSchema } from "@life-tracker/shared";
import { endSessionCookie } from "../auth/google/session.js";
import { adminAccessRequestsResponseSchema } from "@life-tracker/shared";
import type { AccessRequestService } from "../services/accessRequestService.js";
import { saveSettingsRequestSchema, settingsSchema } from "@life-tracker/shared";
import type { SettingsService } from "../services/settingsService.js";
import type { AccountService } from "../services/accountService.js";
import type { AdminService } from "../services/adminService.js";
import type { PeopleService } from "../services/peopleService.js";
import type { Logger } from "../telemetry/logger.js";

export interface AdminDeps {
  logger: Logger;
  admin: AdminService;
  people: PeopleService;
  /** Requests for access (SET-05). Without it those routes answer 404. */
  requests?: AccessRequestService;
}

const parseId = (raw: string): number | undefined => (/^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : undefined);
const REFUSALS = { not_found: 404, cannot_remove_admin: 409, already_a_person: 409, cannot_delete_admin: 409, confirmation_mismatch: 409 } as const;

/** Who the signed-in person is: the role (so a screen knows whether to show the Admin entry) and their own address (SET-11). It decides nothing on its own. */
export function meRoutes({ people, account, settings, logger }: Pick<AdminDeps, "people"> & { account?: AccountService; settings?: SettingsService; logger?: Logger }): Hono {
  const routes = new Hono();
  routes.get("/", async (c) => {
    const person = await people.current();
    const email = person ? await people.currentEmail() : undefined;
    return person && email ? c.json(meResponseSchema.parse({ role: person.role, email })) : c.json({ error: "not_found" }, 404);
  });

  // The settings that follow a person between devices (SET-08, AC-SET-08.9): always the signed-in person's own, never one named in the request.
  if (settings) {
    routes.get("/settings", async (c) => c.json(settingsSchema.parse(await settings.get())));
    routes.put("/settings", async (c) => {
      const body = saveSettingsRequestSchema.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return c.json({ error: "invalid_request" }, 400);
      const saved = await settings.save(body.data);
      logger?.info("account.save_settings");
      return c.json(settingsSchema.parse(saved));
    });
  }

  // Delete all of my data (SET-09). It names no person: it is always the signed-in one. The sign-in session ends with it.
  if (account) {
    routes.post("/delete", async (c) => {
      const body = deleteMyDataRequestSchema.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return c.json({ error: "invalid_request" }, 400);
      const result = await account.deleteMyData(body.data.email);
      if (!result.ok) return c.json({ error: result.error }, result.error === "not_found" ? 404 : 409);
      logger?.info("account.delete_data");
      c.header("Set-Cookie", endSessionCookie);
      c.header("Cache-Control", "no-store");
      return c.json(deleteMyDataResponseSchema.parse({ deleted: true, on: result.value.on }));
    });
  }
  return routes;
}

export function adminRoutes({ logger, admin, people, requests }: AdminDeps): Hono {
  const routes = new Hono();

  routes.use("*", async (c, next) => {
    const person = await people.current();
    if (!person || person.role !== "admin" || person.status !== "active") return c.json({ error: "not_found" }, 404);
    await next();
  });

  routes.get("/people", async (c) => {
    const result = await admin.list();
    logger.info("admin.list", { rowCount: result.people.length });
    return c.json(adminPeopleResponseSchema.parse(result));
  });

  routes.post("/invites", async (c) => {
    const body = inviteRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json({ error: "invalid_request" }, 400);
    const result = await admin.invite(body.data.email);
    if (!result.ok) return c.json({ error: result.error }, REFUSALS[result.error]);
    logger.info("admin.invite");
    return c.json(inviteResponseSchema.parse({ invite: result.value }), 201);
  });

  routes.post("/invites/:id/cancel", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === undefined) return c.json({ error: "invalid_request" }, 400);
    const result = await admin.cancelInvite(id);
    if (!result.ok) return c.json({ error: result.error }, REFUSALS[result.error]);
    logger.info("admin.cancel_invite");
    return c.json({ cancelled: true });
  });

  for (const [action, run] of [
    ["remove", (id: number) => admin.removeAccess(id)],
    ["restore", (id: number) => admin.restoreAccess(id)],
  ] as const) {
    routes.post(`/people/:id/${action}`, async (c) => {
      const id = parseId(c.req.param("id"));
      if (id === undefined) return c.json({ error: "invalid_request" }, 400);
      const result = await run(id);
      if (!result.ok) return c.json({ error: result.error }, REFUSALS[result.error]);
      logger.info(`admin.${action}_access`);
      return c.json(adminPersonSchema.parse(result.value));
    });
  }

  routes.post("/people/:id/delete", async (c) => {
    const id = parseId(c.req.param("id"));
    const body = deleteDataRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (id === undefined || !body.success) return c.json({ error: "invalid_request" }, 400);
    const result = await admin.deleteData(id, body.data.email);
    if (!result.ok) return c.json({ error: result.error }, REFUSALS[result.error]);
    logger.info("admin.delete_data");
    return c.json({ deleted: true });
  });

  // SET-05: requests for access. Approving makes an invitation, declining deletes the request. Neither logs an email or a message.
  if (requests) {
    routes.get("/requests", async (c) => {
      const list = await requests.list();
      logger.info("admin.list_requests", { rowCount: list.length });
      return c.json(adminAccessRequestsResponseSchema.parse({ requests: list }));
    });
    for (const [action, run] of [
      ["approve", (id: number) => requests.approve(id)],
      ["decline", (id: number) => requests.decline(id)],
    ] as const) {
      routes.post(`/requests/:id/${action}`, async (c) => {
        const id = parseId(c.req.param("id"));
        if (id === undefined) return c.json({ error: "invalid_request" }, 400);
        const result = await run(id);
        if (result.status === "not_found") return c.json({ error: "not_found" }, 404);
        logger.info(`admin.${action}_request`);
        return c.json({ done: true, alreadyAPerson: result.status === "already_a_person" });
      });
    }
  }

  return routes;
}
