// Sign in with Google or Microsoft (SET-07, SET-11, ADR-0026): the routes a signed-out visitor may reach besides the health check.
//   GET  /api/auth/google/start     sends the browser to Google           (and /microsoft/start to Microsoft)
//   GET  /api/auth/google/callback  Google sends it back here with a code  (and /microsoft/callback)
//   POST /api/auth/signout          ends the session
// They are registered before the identity check in app.ts, because nobody has a session yet. A failed or refused sign-in always
// ends at the same place with the same words, so the answer never says whether an email has an account. Nothing here logs an
// email, a code or a token: events are named for the outcome and carry no fields (hard rule 6).
import { Hono } from "hono";
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import type { AccessSettings } from "../auth/accessConfig.js";
import { CALLBACK_PATH, clearOauthCookie, finishSignIn, GOOGLE_PROFILE, googlePublicKeys, readGoogleConfig, startSignIn, type GoogleConfig, type GoogleDeps, type GoogleSettings, type ProviderProfile } from "../auth/google/oidc.js";
import { MICROSOFT_CALLBACK_PATH, MICROSOFT_PROFILE, readMicrosoftConfig, type MicrosoftSettings } from "../auth/microsoft/oidc.js";
import { endSessionCookie, startSession } from "../auth/google/session.js";
import type { SignInService } from "../services/signInService.js";
import type { Logger } from "../telemetry/logger.js";

export interface AuthRouteDeps {
  logger: Logger;
  signIn: SignInService;
  /** Where to reach Google, and the clock. Defaults to the real ones; tests pass their own token server and keys. */
  google?: Partial<GoogleDeps>;
  /** The same for Microsoft (SET-11). */
  microsoft?: Partial<GoogleDeps>;
}

/** Where a browser is sent after a refused sign-in (the page itself is built with the login page), and when Google cannot be reached. */
export const NO_ACCESS_PATH = "/no-access";
export const SIGN_IN_UNAVAILABLE_PATH = "/login?unavailable=1";

/** What differs between the providers: the name in the address, how the Worker's settings become a config, the callback address, the provider's checks, and its test doubles. */
interface Provider {
  name: "google" | "microsoft";
  read: (env: AccessSettings & GoogleSettings & MicrosoftSettings) => GoogleConfig | undefined;
  callbackPath: string;
  profile: ProviderProfile;
  testDeps: Partial<GoogleDeps> | undefined;
  /** What the start address does when the provider is not set up. Google answers 503 as it always has; Microsoft sends the browser to the login page's "not available" note. */
  whenNotSet: "503" | "login";
}

export function authRoutes(deps: AuthRouteDeps) {
  const routes = new Hono<{ Bindings: AccessSettings & GoogleSettings & MicrosoftSettings }>();
  const providers: Provider[] = [
    { name: "google", read: readGoogleConfig, callbackPath: CALLBACK_PATH, profile: GOOGLE_PROFILE, testDeps: deps.google, whenNotSet: "503" },
    { name: "microsoft", read: readMicrosoftConfig, callbackPath: MICROSOFT_CALLBACK_PATH, profile: MICROSOFT_PROFILE, testDeps: deps.microsoft, whenNotSet: "login" },
  ];

  for (const provider of providers) {
    const redirectUri = (url: string) => new URL(url).origin + provider.callbackPath;
    const providerDeps = (keysUrl?: string): GoogleDeps => ({ // A wrapper, not `fetch` itself: the Workers runtime refuses the global fetch when it is called as a method of another object.
      fetch: provider.testDeps?.fetch ?? ((input, init) => fetch(input, init)), keys: provider.testDeps?.keys ?? googlePublicKeys(keysUrl), now: provider.testDeps?.now ?? (() => new Date()) });

    routes.get(`/${provider.name}/start`, async (c) => {
      const config = provider.read(c.env ?? {});
      if (!config) {
        deps.logger.warn("api.dependency_unavailable", { part: "signIn" });
        c.header("Cache-Control", "no-store");
        return provider.whenNotSet === "login" ? c.redirect(SIGN_IN_UNAVAILABLE_PATH, 302) : c.json({ error: "unavailable", part: "signIn" }, 503);
      }
      const started = await startSignIn(config, redirectUri(c.req.url), providerDeps().now(), provider.profile);
      c.header("Set-Cookie", started.setCookie);
      c.header("Cache-Control", "no-store");
      return c.redirect(started.location, 302);
    });

    routes.get(`/${provider.name}/callback`, async (c) => {
      const config = provider.read(c.env ?? {});
      c.header("Cache-Control", "no-store");
      if (!config) {
        deps.logger.warn("api.dependency_unavailable", { part: "signIn" });
        return c.redirect(SIGN_IN_UNAVAILABLE_PATH, 302);
      }
      // The provider's own "the person said no" answer carries `error` and no code: it is a refusal like any other.
      const result = await finishSignIn({ code: c.req.query("code"), state: c.req.query("state") }, c.req.header("cookie"), config, redirectUri(c.req.url), providerDeps(config.endpoints.keys), provider.profile);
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
      c.header("Set-Cookie", await startSession(person.id, config.sessionKey, providerDeps().now()), { append: true });
      deps.logger.info("auth.sign_in");
      return c.redirect("/", 302);
    });
  }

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
