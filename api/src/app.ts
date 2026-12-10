// The API as a Hono app. Pure Request in, Response out: no Cloudflare imports, so it runs under plain Node in tests.
// Order of work for every /api request: log it, check the custom header, then route to a handler (ARCHITECTURE.md).
import { Hono } from "hono";
import { authenticate, remoteKeys, type KeySource } from "./auth/accessGuard.js";
import type { AccessSettings } from "./auth/accessConfig.js";
import { requestGuard } from "./auth/requestGuard.js";
import { readGoogleConfig, type GoogleDeps, type GoogleSettings } from "./auth/google/oidc.js";
import type { MicrosoftSettings } from "./auth/microsoft/oidc.js";
import { readSession } from "./auth/google/session.js";
import { authRoutes } from "./handlers/authHandler.js";
import { adminRoutes, meRoutes } from "./handlers/adminHandler.js";
import { accessRequestRoutes } from "./handlers/accessRequestHandler.js";
import type { AccessRequestSettings } from "./http/accessRequestEdges.js";
import type { AccessRequestService } from "./services/accessRequestService.js";
import type { AccountService } from "./services/accountService.js";
import type { SettingsService } from "./services/settingsService.js";
import type { AdminService } from "./services/adminService.js";
import type { SignInService } from "./services/signInService.js";
import type { PeopleService } from "./services/peopleService.js";
import { healthRoutes } from "./handlers/healthHandler.js";
import { giftRoutes } from "./handlers/giftHandler.js";
import { odometerRoutes } from "./handlers/odometerHandler.js";
import type { GiftService } from "./services/giftService.js";
import { maintenanceRoutes } from "./handlers/maintenanceHandler.js";
import { groceryRoutes } from "./handlers/groceryHandler.js";
import { homeworkRoutes } from "./handlers/homeworkHandler.js";
import { weightRoutes } from "./handlers/weightHandler.js";
import { workoutRoutes } from "./handlers/workoutHandler.js";
import type { OdometerService } from "./services/odometerService.js";
import type { DocumentService } from "./services/documentService.js";
import type { MaintenanceService } from "./services/maintenanceService.js";
import type { GroceryService } from "./services/groceryService.js";
import type { HomeworkService } from "./services/homeworkService.js";
import type { WeightService } from "./services/weightService.js";
import type { WorkoutService } from "./services/workoutService.js";
import { unavailablePartOf } from "./http/unavailable.js";
import { errorCodeOf, errorTypeOf, type Logger } from "./telemetry/logger.js";

export interface AppDeps {
  logger: Logger;
  checkDatabase: () => Promise<boolean>;
  odometer: OdometerService;
  gifts: GiftService;
  workouts: WorkoutService;
  weight: WeightService;
  maintenance: MaintenanceService;
  /** Documents attached to car services (MIL-07). Without it the document routes answer 404. */
  documents?: DocumentService;
  /** The grocery list (GRO-01). Without it the grocery routes answer 404. */
  groceries?: GroceryService;
  /** Homework plans (HWK-01). Without it the homework routes answer 404. */
  homework?: HomeworkService;
  /** Who is making the request, and the scope that limits every query to that person (SET-04). */
  people: PeopleService;
  /** Where to get Access's public keys. Defaults to the published ones; tests pass their own. */
  keys?: KeySource;
  /** Who may sign in with Google (SET-07). Without it the sign-in routes do not exist and only the Access path is open. */
  signIn?: SignInService;
  /** The Admin page's people, invitations and access changes (SET-08). Without it the admin routes answer 404. */
  admin?: AdminService;
  /** A person's own account actions: delete all of my data (SET-09). Without it that route does not exist. */
  account?: AccountService;
  /** The settings that follow a person between devices (SET-08). Without it those routes do not exist. */
  settings?: SettingsService;
  /** Asking for access (SET-05): the one public write route, and the admin's answers to requests. Without it neither exists. */
  accessRequests?: AccessRequestService;
  /** Where to reach Google, and the clock, for the sign-in routes. Defaults to the real ones; tests pass their own token server and keys. */
  google?: Partial<GoogleDeps>;
  /** The same for Microsoft sign-in (SET-11). */
  microsoft?: Partial<GoogleDeps>;
}

/** The settings the app reads from the Worker: Cloudflare Access (the gate until the cutover) and Google sign-in (SET-07). */
export type AppBindings = AccessSettings & GoogleSettings & MicrosoftSettings & AccessRequestSettings;

/** Route pattern as a log label: "/api/health" -> "api/health". Never the real URL, which could carry data. */
function routeLabel(routePath: string, matched: boolean): string {
  if (!matched) return "unmatched";
  return routePath.replace(/^\//, "").replace(/:/g, "_").toLowerCase() || "unmatched";
}

export function createApp(deps: AppDeps): Hono<{ Bindings: AppBindings }> {
  const app = new Hono<{ Bindings: AppBindings }>().basePath("/api");

  app.use("*", async (c, next) => {
    const started = Date.now();
    const requestId = crypto.randomUUID();
    await next();
    const matched = c.req.routePath !== "/api/*" && c.req.routePath !== "*";
    deps.logger.info("api.request", {
      requestId,
      route: routeLabel(c.req.routePath, matched),
      statusCode: c.res.status,
      durationMs: Math.max(0, Date.now() - started),
    });
  });

  // SET-07: the routes a signed-out visitor needs to sign in. They are registered before the identity check on purpose: nobody has a
  // session yet. They read and write nothing but the sign-in cookies, and a test lists them as the only public routes besides health.
  if (deps.signIn) app.route("/auth", authRoutes({ logger: deps.logger, signIn: deps.signIn, ...(deps.google ? { google: deps.google } : {}), ...(deps.microsoft ? { microsoft: deps.microsoft } : {}) }));

  // SET-05: the one public write route (and the read that tells the page whether the door is open). Like the sign-in routes it comes before
  // the identity check on purpose, and a test lists it as the only public write.
  if (deps.accessRequests) app.route("/access-requests", accessRequestRoutes({ logger: deps.logger, requests: deps.accessRequests }));

  // AC-MIG-04.2/04.3: identity first, for every route and every method, before anything else can answer.
  // An unknown path gets the same 401 as a known one, so a caller who is not the owner learns nothing.
  app.use("*", async (c, next) => {
    // SET-07: a valid sign-in session names the person. The person's row is read fresh on every request, so removing access blocks the
    // very next request (AC-SET-07.5). A session that does not check out (forged, changed, expired) is simply not a session: the request
    // goes on to the Access check below and is refused there like any other. The role comes only from the row, never from the cookie.
    const sessionPerson = await readSession(c.req.header("cookie"), readGoogleConfig(c.env ?? {})?.sessionKey);
    if (sessionPerson !== undefined) {
      if (c.req.path.startsWith("/api/health")) return next();
      const person = await deps.people.byId(sessionPerson);
      if (!person || person.status !== "active") return c.json({ error: "unauthorized" }, 401);
      return deps.people.runAs(person.id, next);
    }
    const result = await authenticate(c.req.raw.headers, c.env ?? {}, deps.keys ?? remoteKeys);
    if (!result.ok) {
      // Access's public keys could not be fetched, so nobody can be checked. Nobody is let in, and the person is told why (OPS-14).
      if (result.status === 503) {
        deps.logger.warn("api.dependency_unavailable", { part: "signIn" });
        return c.json({ error: "unavailable", part: "signIn" }, 503);
      }
      return c.json({ error: result.status === 401 ? "unauthorized" : "forbidden" }, result.status);
    }
    // The smoke-test identity (ADR-0023) can look but never change anything.
    if (result.readOnly && c.req.method !== "GET" && c.req.method !== "HEAD") return c.json({ error: "forbidden" }, 403);
    // SET-04: from here on the request is for one person, and every query sees only that person's rows. A person who is
    // not active gets nothing. Health checks read no person's data, so they skip this step (and keep answering when the database is down).
    if (c.req.path.startsWith("/api/health")) return next();
    const person = await deps.people.ensureOwner(result.email);
    if (person.status !== "active") return c.json({ error: "forbidden" }, 403);
    await deps.people.runAs(person.id, next);
  });

  // AC-MIG-03.3: the same check as before, on every method. Safe methods pass; anything else needs the custom header.
  app.use("*", async (c, next) => {
    const headers = Object.fromEntries(c.req.raw.headers.entries());
    const result = requestGuard(c.req.method, headers);
    if (!result.ok) return c.json({ error: "forbidden" }, result.status);
    await next();
  });

  app.route("/me", meRoutes({ people: deps.people, account: deps.account, settings: deps.settings, logger: deps.logger }));
  if (deps.admin) app.route("/admin", adminRoutes({ logger: deps.logger, admin: deps.admin, people: deps.people, ...(deps.accessRequests ? { requests: deps.accessRequests } : {}) }));
  app.route("/health", healthRoutes(deps));
  app.route("/odometer", odometerRoutes(deps));
  app.route("/gifts", giftRoutes(deps));
  app.route("/workouts", workoutRoutes(deps));
  app.route("/weight", weightRoutes(deps));
  app.route("/maintenance", maintenanceRoutes(deps));
  if (deps.groceries) app.route("/groceries", groceryRoutes({ logger: deps.logger, groceries: deps.groceries }));
  if (deps.homework) app.route("/homework", homeworkRoutes({ logger: deps.logger, homework: deps.homework }));

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((error, c) => {
    // A part the Worker depends on is down: say which, in the one fixed shape, and log only which (OPS-14).
    const part = unavailablePartOf(error);
    if (part) {
      deps.logger.warn("api.dependency_unavailable", { part, errorType: errorTypeOf(error), errorCode: errorCodeOf(error) });
      return c.json({ error: "unavailable", part }, 503);
    }
    deps.logger.error("api.unhandled_error", { errorType: errorTypeOf(error), errorCode: errorCodeOf(error) });
    return c.json({ error: "internal" }, 500);
  });

  return app;
}
