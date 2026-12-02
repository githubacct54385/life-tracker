// The one public write route (SET-05): POST /api/access-requests, plus GET /api/access-requests/form for the page to learn whether the door is
// open. Both are registered before the identity check in app.ts, because the visitor has no session. The write needs the custom header like any
// other write. Events carry no fields: no email, message or token is ever logged (hard rule 6).
import { Hono } from "hono";
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE, accessFormSchema } from "@life-tracker/shared";
import type { AccessRequestSettings } from "../http/accessRequestEdges.js";
import type { AccessRequestService } from "../services/accessRequestService.js";
import type { Logger } from "../telemetry/logger.js";

export function accessRequestRoutes({ logger, requests }: { logger: Logger; requests: AccessRequestService }) {
  const routes = new Hono<{ Bindings: AccessRequestSettings }>();

  routes.get("/form", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(accessFormSchema.parse(requests.form(c.env ?? {})));
  });

  routes.post("/", async (c) => {
    c.header("Cache-Control", "no-store");
    if (c.req.header(REQUEST_GUARD_HEADER) !== REQUEST_GUARD_VALUE) return c.json({ error: "forbidden" }, 403);
    const body: unknown = await c.req.json().catch(() => undefined);
    if (body === undefined || typeof body !== "object" || body === null) return c.json({ error: "invalid_request" }, 400);
    const result = await requests.submit(body, c.env ?? {});
    logger.info(`access_request.${result.status}`);
    if (result.status === "invalid") return c.json({ error: "invalid_request" }, 400);
    if (result.status === "bot_check_failed") return c.json({ error: "bot_check_failed" }, 400);
    if (result.status === "unavailable") return c.json({ error: "unavailable" }, 503);
    if (result.status === "full") return c.json({ error: "full" }, 429);
    return c.json({ received: true }, 202);
  });

  return routes;
}
