import type { Page } from "@playwright/test";

/**
 * Stands in for Cloudflare's Turnstile script on a page: it answers the one token the pretend check accepts, so no real network is used.
 * The script text is fixed; the token is handed to the page separately, so no code is built from a value.
 */
export async function fakeTurnstile(page: Page, token: string): Promise<void> {
  await page.addInitScript((value: string) => {
    (window as unknown as { __fakeTurnstileToken: string }).__fakeTurnstileToken = value;
  }, token);
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: 'window.turnstile = { render(el, o) { el.setAttribute("data-fake-turnstile", "1"); setTimeout(() => o.callback(window.__fakeTurnstileToken), 0); return "fake"; }, reset() {} };',
    }),
  );
}
