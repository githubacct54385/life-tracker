// Cloudflare Worker entry point (ADR-0021). One Worker serves the built web app and the API.
// `/api/*` goes to the Hono app. Everything else is a static file from the ASSETS binding (single-page-app fallback).
import { createApp, type AppDeps } from "./app.js";
import type { AccessSettings } from "./auth/accessConfig.js";
import type { GoogleSettings } from "./auth/google/oidc.js";
import type { MicrosoftSettings } from "./auth/microsoft/oidc.js";
import { signInService } from "./services/signInService.js";
import { settingsService } from "./services/settingsService.js";
import { accountService } from "./services/accountService.js";
import { accessRequestService } from "./services/accessRequestService.js";
import type { AccessRequestSettings } from "./http/accessRequestEdges.js";
import { adminService } from "./services/adminService.js";
import { httpsRedirect } from "./http/httpsOnly.js";
import { withSecurityHeaders } from "./http/securityHeaders.js";
import { databaseReachable } from "./services/healthService.js";
import { giftService } from "./services/giftService.js";
import { maintenanceService } from "./services/maintenanceService.js";
import { weightService } from "./services/weightService.js";
import { odometerService } from "./services/odometerService.js";
import { workoutService } from "./services/workoutService.js";
import { groceryService } from "./services/groceryService.js";
import { homeworkService } from "./services/homeworkService.js";
import { documentService } from "./services/documentService.js";
import { peopleService } from "./services/peopleService.js";
import { runWithDatabase, runWithDocuments, type DocumentBucket } from "./services/requestScope.js";
import { logger } from "./telemetry/logger.js";

export interface Env extends AccessSettings, GoogleSettings, MicrosoftSettings, AccessRequestSettings {
  /** Neon connection string for the app role. A Worker secret (never in the repo, never logged). */
  DATABASE_URL?: string;
  /** The private R2 bucket for maintenance documents (ADR-0024), bound by wrangler.jsonc. Never public. */
  DOCUMENTS?: DocumentBucket;
  /** Static files from web/dist, bound by wrangler.jsonc. */
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export function createWorker(deps: AppDeps) {
  const app = createApp(deps);
  return {
    async fetch(request: Request, env: Env, ctx?: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
      const redirect = httpsRedirect(request);
      if (redirect) return withSecurityHeaders(redirect, { api: false });
      const api = isApiPath(new URL(request.url).pathname);
      const response = api
        ? await runWithDatabase(env.DATABASE_URL, () => runWithDocuments(env.DOCUMENTS, async () => app.fetch(request, env)), (done) => ctx?.waitUntil(done))
        : await env.ASSETS.fetch(request);
      return withSecurityHeaders(response, { api, path: new URL(request.url).pathname });
    },
  };
}

export default createWorker({ logger, checkDatabase: databaseReachable, odometer: odometerService, gifts: giftService, workouts: workoutService, weight: weightService, maintenance: maintenanceService, documents: documentService, groceries: groceryService, homework: homeworkService, people: peopleService, signIn: signInService, admin: adminService, account: accountService, accessRequests: accessRequestService, settings: settingsService });
