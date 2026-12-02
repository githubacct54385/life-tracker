// Security headers for every response the Worker sends, API and static files alike (AC-MIG-03.7, supports SET-03).

/**
 * Content Security Policy for the built web app.
 * `style-src` allows inline styles because React writes style attributes and the plain HTML pages carry a <style> block.
 * Scripts stay strictly same-origin; inline styles are the only relaxation (SET-03 reviewed it and keeps it for that reason).
 */
export const CONTENT_SECURITY_POLICY = policy("'self'", "'self'", null);

const TURNSTILE = "https://challenges.cloudflare.com";
/** The request-access page (SET-05) is the one page that loads the Turnstile bot check, so only it may load scripts and a frame from Cloudflare. */
export const REQUEST_ACCESS_PATH = "/request-access";

function policy(scriptSrc: string, connectSrc: string, frameSrc: string | null): string {
  return [
  "default-src 'self'",
  `script-src ${scriptSrc}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src ${connectSrc}`,
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(frameSrc ? [`frame-src ${frameSrc}`] : []),
  ].join("; ");
}

const REQUEST_ACCESS_POLICY = policy(`'self' ${TURNSTILE}`, `'self' ${TURNSTILE}`, TURNSTILE);

const BASE_HEADERS: Record<string, string> = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};

/**
 * Returns a copy of the response with the security headers set. The input may be immutable (static assets), so it is never changed.
 * API responses also get `no-store`, because they carry private data.
 */
export function withSecurityHeaders(response: Response, options: { api: boolean; path?: string }): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(BASE_HEADERS)) headers.set(name, value);
  headers.set("content-security-policy", !options.api && options.path === REQUEST_ACCESS_PATH ? REQUEST_ACCESS_POLICY : CONTENT_SECURITY_POLICY);
  // Documents say `private, no-store` themselves (AC-MIL-07.5). Anything else from the API is forced to no-store.
  if (options.api && headers.get("cache-control") !== "private, no-store") headers.set("cache-control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
