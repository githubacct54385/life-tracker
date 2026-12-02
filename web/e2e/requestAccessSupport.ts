import type { Page } from "@playwright/test";

/** Stands in for Cloudflare's Turnstile script on a page: it answers the one token the pretend check accepts (or none), so no real network is used. */
export async function fakeTurnstile(page: Page, token: string): Promise<void> {
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.turnstile = { render(el, o) { el.setAttribute("data-fake-turnstile", "1"); setTimeout(() => o.callback(${JSON.stringify(token)}), 0); return "fake"; }, reset() {} };`,
    }),
  );
}
