// Sign in with Google (SET-07, ADR-0026): the three routes a signed-out visitor may reach besides the health check.
//   GET  /api/auth/google/start     sends the browser to Google
//   GET  /api/auth/google/callback  Google sends it back here with a code
//   POST /api/auth/signout          ends the session
// They are registered before the identity check in app.ts, because nobody has a session yet. A failed or refused sign-in always
// ends at the same place with the same words, so the answer never says whether an email has an account. Nothing here logs an
// email, a code or a token: events are named for the outcome and carry no fields (hard rule 6).
import { Hono } from "hono";
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import type { AccessSettings } from "../auth/accessConfig.js";
import { CALLBACK_PATH, clearOauthCookie, finishSignIn, googlePublicKeys, readGoogleConfig, startSignIn, type GoogleDeps, type GoogleSettings } from "../auth/google/oidc.js";
import { endSessionCookie, startSession } from "../auth/google/session.js";
import type { SignInService } from "../services/signInService.js";
import type { Logger } from "../telemetry/logger.js";

export interface AuthRouteDeps {
  logger: Logger;
  signIn: SignInService;
  /** Where to reach Google, and the clock. Defaults to the real ones; tests pass their own token server and keys. */
  google?: Partial<GoogleDeps>;
}

/** Where a browser is sent after a refused sign-in (the page itself is built with the login page), and when Google cannot be reached. */
export const NO_ACCESS_PATH = "/no-access";
export const SIGN_IN_UNAVAILABLE_PATH = "/login?unavailable=1";

export function authRoutes(deps: AuthRouteDeps) {
  const routes = new Hono<{ Bindings: AccessSettings & GoogleSettings }>();
  const redirectUri = (url: string) => new URL(url).origin + CALLBACK_PATH;
  const googleDeps = (keysUrl?: string): GoogleDeps => ({ // A wrapper, not `fetch` itself: the Workers runtime refuses the global fetch when it is called as a method of another object.
    fetch: deps.google?.fetch ?? ((input, init) => fetch(input, init)), keys: deps.google?.keys ?? googlePublicKeys(keysUrl), now: deps.google?.now ?? (() => new Date()) });

  routes.get("/google/start", async (c) => {
    const config = readGoogleConfig(c.env ?? {});
    if (!config) {
      deps.logger.warn("api.dependency_unavailable", { part: "signIn" });
      return c.json({ error: "unavailable", part: "signIn" }, 503);
    }
    const started = await startSignIn(config, redirectUri(c.req.url), googleDeps().now());
    c.header("Set-Cookie", started.setCookie);
    c.header("Cache-Control", "no-store");
    return c.redirect(started.location, 302);
  });

  routes.get("/google/callback", async (c) => {
    const config = readGoogleConfig(c.env ?? {});
    c.header("Cache-Control", "no-store");
    if (!config) {
      deps.logger.warn("api.dependency_unavailable", { part: "signIn" });
      return c.redirect(SIGN_IN_UNAVAILABLE_PATH, 302);
    }
    // Google's own "the person said no" answer carries `error` and no code: it is a refusal like any other.
    const result = await finishSignIn({ code: c.req.query("code"), state: c.req.query("state") }, c.req.header("cookie"), config, redirectUri(c.req.url), googleDeps(config.endpoints.keys));
    c.header("Set-Cookie", clearOauthCookie, { append: true });
    if (!result.ok) {
      if (result.reason === "unavailable") {
        deps.logger.warn("api.dependency_unavailable", { part: "signIn" });
        return c.redirect(SIGN_IN_UNAVAILABLE_PATH, 302);
      }
      deps.logger.info("auth.sign_in_denied");
      return c.redirect(NO_ACCESS_PATH, 302);
    }
    const person = await deps.signIn.admit(result.email, c.env?.OWNER_EMAIL);
    if (!person) {
      deps.logger.info("auth.sign_in_denied");
      return c.redirect(NO_ACCESS_PATH, 302);
    }
    c.header("Set-Cookie", await startSession(person.id, config.sessionKey, googleDeps().now()), { append: true });
    deps.logger.info("auth.sign_in");
    return c.redirect("/", 302);
  });

  routes.post("/signout", (c) => {
    // A write like any other: it needs the custom header, so another site cannot sign a person out.
    if (c.req.header(REQUEST_GUARD_HEADER) !== REQUEST_GUARD_VALUE) return c.json({ error: "forbidden" }, 403);
    c.header("Set-Cookie", endSessionCookie);
    c.header("Cache-Control", "no-store");
    deps.logger.info("auth.sign_out");
    return c.body(null, 204);
  });

  return routes;
}
