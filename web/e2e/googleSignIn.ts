import type { Browser, BrowserContext, Page } from "@playwright/test";

// Signs a person in with the pretend Google in support/fakeGoogle.mjs, exactly as a browser would: the start address sends the browser
// to Google, Google (the pretend one) sends it back with a code, and the Worker sets the session cookie. No bypass: the Worker checks the
// state, the PKCE verifier and the token's signature like it does in production. All identities are synthetic.
export const APP_URL = "http://127.0.0.1:8788";
export const GOOGLE_PORT = 9097;
export const GOOGLE_BASE = `http://127.0.0.1:${GOOGLE_PORT}`;
export const GOOGLE_CLIENT_ID = "e2e-client.apps.googleusercontent.test";
export const GOOGLE_CLIENT_SECRET = "e2e-client-secret";
export const MICROSOFT_CLIENT_ID = "e2e-microsoft-client";
export const MICROSOFT_CLIENT_SECRET = "e2e-microsoft-secret";
export const PERSONAL_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
export const SESSION_KEY = "e2e-session-key-that-is-long-enough-0123456789";

/** A new browser window with no Cloudflare Access token (a person who is not the owner), signed in as `email`. */
export async function signedInContext(browser: Browser, email: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: APP_URL });
  const page = await context.newPage();
  await fetch(`${GOOGLE_BASE}/__next`, { method: "POST", body: email });
  await page.goto("/api/auth/google/start");
  return { context, page };
}

export interface MicrosoftAccount {
  /** The address in the token. */
  email?: string;
  /** The tenant of the account: the personal-accounts tenant by default; any other id is a work or school account. */
  tid?: string;
  /** Leave the email out of the token altogether. */
  omitEmail?: boolean;
}

/** A new browser window with no Cloudflare Access token, signed in with the pretend Microsoft as `account`. The page ends wherever the sign-in ended. */
export async function microsoftContext(browser: Browser, account: MicrosoftAccount): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: APP_URL });
  const page = await context.newPage();
  await fetch(`${GOOGLE_BASE}/__next-ms`, { method: "POST", body: JSON.stringify(account) });
  await page.goto("/api/auth/microsoft/start");
  return { context, page };
}
