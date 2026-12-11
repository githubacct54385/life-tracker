import { defineConfig } from "@playwright/test";
import { GOOGLE_BASE, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_PORT, MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, SESSION_KEY } from "./e2e/googleSignIn";
import { AUDIENCE, OWNER, TEAM_DOMAIN } from "./e2e/signIn";

// The built site is served by `wrangler dev`, the same Worker that runs in production. Cloudflare Access is
// played by a small key server (e2e/support/accessKeys.mjs) plus signed tokens the tests add as a header, so
// the owner check runs through its real code. There is no bypass setting (hard rule 9).
// With E2E_ADMIN_DATABASE_URL set, a real Postgres sits behind it (see prepareDatabase.mjs), so the full-stack specs in
// e2e/stack/ run the whole app. Specs elsewhere in e2e/ replace the API with fixed answers, for layout and accessibility.
// E2E_GROUP splits the run into two parts that CI runs as separate jobs at the same time. Unset (the default, and what runs locally), both run.
//   stack:   the specs in e2e/stack/. They share one database and reset it before each test, so they run one at a time.
//   screens: every other spec. They fake the API and never touch the database, so several run at once.
const group = process.env.E2E_GROUP;
if (group !== undefined && group !== "" && group !== "stack" && group !== "screens") {
  throw new Error(`E2E_GROUP must be "stack" or "screens", not "${group}".`);
}

export default defineConfig({
  testDir: "e2e",
  ...(group === "stack" ? { testMatch: "stack/**/*.spec.ts" } : {}),
  ...(group === "screens" ? { testIgnore: "stack/**" } : {}),
  // One at a time, except for the screen checks in CI: the full-stack specs share one database and reset it before each test.
  workers: group === "screens" ? 4 : 1,
  // "list" prints a line as each test finishes, numbered, after a "Running N tests" header, so a long run in CI shows how far
  // it is. Playwright's default in CI is "dot", which prints one character per test and nothing you can count. "github" adds
  // failure annotations on the pull request.
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  webServer: [
    {
      command: "node e2e/support/accessKeys.mjs 9099 test-results/e2e-access-key.json",
      url: "http://127.0.0.1:9099/cdn-cgi/access/certs",
      reuseExistingServer: !process.env.CI,
    },
    {
      // A pretend Google for the sign-in tests (SET-07, SET-08). The Worker may use it only because its address is on this computer.
      command: `node e2e/support/fakeGoogle.mjs ${GOOGLE_PORT} ${GOOGLE_CLIENT_ID} ${GOOGLE_CLIENT_SECRET} ${MICROSOFT_CLIENT_ID} ${MICROSOFT_CLIENT_SECRET}`,
      url: `${GOOGLE_BASE}/keys`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // The database is prepared first (e2e/support/prepareDatabase.mjs), so the Worker has the real stack behind it.
      command:
        `node e2e/support/prepareDatabase.mjs && pnpm build && pnpm --filter @life-tracker/api exec wrangler dev --port 8788 ` +
        `--var ACCESS_TEAM_DOMAIN:${TEAM_DOMAIN} --var ACCESS_AUD:${AUDIENCE} --var OWNER_EMAIL:${OWNER.email} ` +
        `--var GOOGLE_CLIENT_ID:${GOOGLE_CLIENT_ID} --var GOOGLE_CLIENT_SECRET:${GOOGLE_CLIENT_SECRET} --var SESSION_KEY:${SESSION_KEY} --var GOOGLE_BASE_URL:${GOOGLE_BASE} ` +
        `--var MICROSOFT_CLIENT_ID:${MICROSOFT_CLIENT_ID} --var MICROSOFT_CLIENT_SECRET:${MICROSOFT_CLIENT_SECRET} --var MICROSOFT_BASE_URL:${GOOGLE_BASE} ` +
        `--var TURNSTILE_SECRET:e2e-turnstile-secret --var TURNSTILE_SITE_KEY:e2e-site-key --var TURNSTILE_VERIFY_URL:${GOOGLE_BASE}/turnstile/verify`,
      url: "http://127.0.0.1:8788/",
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
  use: { baseURL: "http://127.0.0.1:8788" },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
