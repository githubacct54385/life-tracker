// The two outside services the request-access route uses (SET-05): Cloudflare Turnstile (is this a person?) and Resend (tell the owner).
// Both are optional edges: without their secrets the route says "not available" or skips the email. Nothing here logs an address,
// a message or a token. Each takes `fetch` so tests use their own.
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AccessRequestSettings {
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  RESEND_API_KEY?: string;
  OWNER_EMAIL?: string;
  /** Only for tests: a plain-http address on this computer that stands in for Turnstile's check. Anything else is ignored. */
  TURNSTILE_VERIFY_URL?: string;
}

const REAL_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const verifyUrl = (settings: AccessRequestSettings) => (settings.TURNSTILE_VERIFY_URL && /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\//.test(settings.TURNSTILE_VERIFY_URL) ? settings.TURNSTILE_VERIFY_URL : REAL_VERIFY);

/** The door is open only when both the secret and the public site key are set (fail closed). */
export function turnstileConfig(settings: AccessRequestSettings): { secret: string; siteKey: string } | undefined {
  const secret = settings.TURNSTILE_SECRET?.trim();
  const siteKey = settings.TURNSTILE_SITE_KEY?.trim();
  return secret && siteKey ? { secret, siteKey } : undefined;
}

/** True only when Turnstile says the token is good. A failed call is "no" (and nothing is stored), never "yes". */
export async function verifyTurnstile(fetchImpl: FetchLike, settings: AccessRequestSettings, token: string): Promise<boolean> {
  const config = turnstileConfig(settings);
  if (!config || token === "") return false;
  try {
    const response = await fetchImpl(verifyUrl(settings), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ secret: config.secret, response: token }).toString() });
    if (!response.ok) return false;
    return ((await response.json()) as { success?: boolean }).success === true;
  } catch {
    return false;
  }
}

/** Emails only the owner, with no request text in it. Returns whether it was sent. A failure is not an error: the request is already stored. */
export async function notifyOwner(fetchImpl: FetchLike, settings: AccessRequestSettings): Promise<boolean> {
  const key = settings.RESEND_API_KEY?.trim();
  const owner = settings.OWNER_EMAIL?.trim();
  if (!key || !owner) return false;
  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from: "Life Tracker <onboarding@resend.dev>", to: [owner], subject: "New access request", text: "Someone asked for access to Life Tracker. Open the Admin page to approve or decline." }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
