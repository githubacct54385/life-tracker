// The sign-in session (ADR-0026, SET-07). A signed cookie that holds only the person's id and when it ends. It is not trusted on its
// own: the app reads the person's row on every request, so removing access blocks the very next request. Sign out clears the cookie.
import { readCookie, signValue, verifyValue } from "./signedValue.js";

export const SESSION_COOKIE = "lt_session";
/** A sign-in lasts 30 days (decided by the owner), then the person signs in with Google again. */
export const SESSION_SECONDS = 30 * 24 * 60 * 60;

interface SessionPayload {
  /** The person's id. */
  u: number;
  /** When the session ends, in seconds since 1970. */
  e: number;
}

/** HttpOnly (scripts cannot read it), Secure (https only), SameSite=Lax (not sent on cross-site writes), with an end time. */
export function cookieLine(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export async function startSession(personId: number, secret: string, now: Date = new Date()): Promise<string> {
  const payload: SessionPayload = { u: personId, e: Math.floor(now.getTime() / 1000) + SESSION_SECONDS };
  return cookieLine(SESSION_COOKIE, await signValue(payload, secret), SESSION_SECONDS);
}

/** The Set-Cookie line that ends the session in the browser. */
export const endSessionCookie = cookieLine(SESSION_COOKIE, "", 0);

/** The person id in a valid, unexpired session cookie, or undefined for anything else (missing, forged, changed, expired). */
export async function readSession(cookieHeader: string | null | undefined, secret: string | undefined, now: Date = new Date()): Promise<number | undefined> {
  if (!secret) return undefined;
  const value = readCookie(cookieHeader, SESSION_COOKIE);
  if (!value) return undefined;
  const payload = (await verifyValue(value, secret)) as Partial<SessionPayload> | undefined;
  if (!payload || !Number.isInteger(payload.u) || !Number.isInteger(payload.e)) return undefined;
  if ((payload.u as number) < 1 || (payload.e as number) <= Math.floor(now.getTime() / 1000)) return undefined;
  return payload.u as number;
}
