// Sign in with Google: OpenID Connect, authorization-code flow with PKCE (ADR-0026, SET-07, AC-SET-07.1).
// Two steps. `startSignIn` makes the Google address to send the browser to, and a short-lived signed cookie that remembers the
// random `state`, `nonce` and PKCE verifier. `finishSignIn` checks the answer: the state matches, the code is exchanged for an ID
// token, and the token's signature, issuer, audience, expiry and nonce are verified and the email is vouched for by the provider
// (a ProviderProfile says what that takes: Google's email_verified, or a personal Microsoft account).
// It reads no environment variable and has no test-only path: tests pass their own token server and keys in (hard rule 9).
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { isKeyFetchFailure } from "../ownerGuard.js";
import { cookieLine } from "./session.js";
import { readCookie, signValue, toBase64Url, verifyValue } from "./signedValue.js";

/** Worker secrets. The client secret and the session key are never in the repository, in a log or in telemetry (hard rules 2 and 6). */
export interface GoogleSettings {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Signs the session and the sign-in state cookies. */
  SESSION_KEY?: string;
  /**
   * For the browser tests only: the address of a pretend Google on this computer, for example http://127.0.0.1:9097. It is used only
   * when it is a plain-http address on this computer (the same rule Cloudflare Access's key address follows). Anything else is ignored
   * and the real Google is used, so setting it on a deployed Worker changes nothing. The pretend Google's tokens still have to verify
   * against its published keys: this is not a way around any check (hard rule 9).
   */
  GOOGLE_BASE_URL?: string;
}

export interface GoogleEndpoints {
  auth: string;
  token: string;
  keys: string;
  issuers: string[];
}

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  sessionKey: string;
  endpoints: GoogleEndpoints;
}

const REAL_ENDPOINTS: GoogleEndpoints = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  keys: "https://www.googleapis.com/oauth2/v3/certs",
  issuers: ["https://accounts.google.com", "accounts.google.com"],
};

/** The pretend Google's addresses, only for a plain-http address on this computer. Otherwise the real Google's. */
export function googleEndpoints(baseUrl: string | undefined): GoogleEndpoints {
  const base = baseUrl?.trim().replace(/\/+$/, "");
  if (!base || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(base)) return REAL_ENDPOINTS;
  return { auth: `${base}/authorize`, token: `${base}/token`, keys: `${base}/keys`, issuers: [base] };
}

/** Undefined unless all three are set and not blank, so a half-configured Worker cannot sign anyone in (fail closed). */
export function readGoogleConfig(settings: GoogleSettings): GoogleConfig | undefined {
  const clientId = settings.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = settings.GOOGLE_CLIENT_SECRET?.trim();
  const sessionKey = settings.SESSION_KEY?.trim();
  // A short key is a weak key: HMAC-SHA256 wants at least 32 characters of secret.
  if (!clientId || !clientSecret || !sessionKey || sessionKey.length < 32) return undefined;
  return { clientId, clientSecret, sessionKey, endpoints: googleEndpoints(settings.GOOGLE_BASE_URL) };
}

export const GOOGLE_AUTH_URL = REAL_ENDPOINTS.auth;
export const GOOGLE_TOKEN_URL = REAL_ENDPOINTS.token;
export const GOOGLE_KEYS_URL = REAL_ENDPOINTS.keys;

/**
 * What differs between the sign-in providers (Google, Microsoft): what to ask for, any extra parameter on the address, and what a verified
 * token has to prove before its email is believed. Everything else about the flow (code and PKCE, state, nonce, signature, issuer, audience
 * and expiry) is the same code for every provider.
 */
export interface ProviderProfile {
  /** Kept in the sign-in cookie, so a sign-in started with one provider cannot be finished with another. */
  name: "google" | "microsoft";
  scope: string;
  /** Extra parameters on the address the browser is sent to. */
  params: Record<string, string>;
  /** The email this verified token vouches for, lower-case, or undefined when it must be refused. */
  emailOf(payload: JWTPayload): string | undefined;
}

export const GOOGLE_PROFILE: ProviderProfile = {
  name: "google",
  scope: "openid email",
  params: { prompt: "select_account" },
  // Google says whether it checked the address itself. An address it did not check is not believed.
  emailOf(payload) {
    const email = payload["email"];
    if (payload["email_verified"] !== true || typeof email !== "string" || email.trim() === "") return undefined;
    return email.trim().toLowerCase();
  },
};

export const OAUTH_COOKIE = "lt_oauth";
const OAUTH_SECONDS = 10 * 60;

/** Where Google sends the browser back to. It must match the redirect address set in the Google console exactly. */
export const CALLBACK_PATH = "/api/auth/google/callback";

export interface GoogleDeps {
  fetch: typeof fetch;
  keys: JWTVerifyGetKey;
  now: () => Date;
}

const googleKeys = new Map<string, JWTVerifyGetKey>();
/** Google's published signing keys, cached. jose refreshes them when a token names a key it has not seen. */
export function googlePublicKeys(url: string = GOOGLE_KEYS_URL): JWTVerifyGetKey {
  let keys = googleKeys.get(url);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000 });
    googleKeys.set(url, keys);
  }
  return keys;
}

const random = (bytes: number) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));

interface PendingSignIn {
  /** The provider this attempt was started with. A cookie from before there were two providers has none, and is Google's. */
  p?: string;
  /** `state`, the nonce, the PKCE verifier, and when this attempt stops being valid. */
  s: string;
  n: string;
  v: string;
  e: number;
}

export interface StartedSignIn {
  /** Where to send the browser. */
  location: string;
  /** The Set-Cookie line that remembers this attempt. */
  setCookie: string;
}

export async function startSignIn(config: GoogleConfig, redirectUri: string, now: Date = new Date(), profile: ProviderProfile = GOOGLE_PROFILE): Promise<StartedSignIn> {
  const state = random(32);
  const nonce = random(32);
  const verifier = random(48); // 64 characters, within PKCE's 43 to 128
  const challenge = toBase64Url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const pending: PendingSignIn = { p: profile.name, s: state, n: nonce, v: verifier, e: Math.floor(now.getTime() / 1000) + OAUTH_SECONDS };
  const url = new URL(config.endpoints.auth);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: profile.scope,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...profile.params,
  }).toString();
  return { location: url.toString(), setCookie: cookieLine(OAUTH_COOKIE, await signValue(pending, config.sessionKey), OAUTH_SECONDS) };
}

/** The Set-Cookie line that removes the sign-in state once it has been used (or has failed). */
export const clearOauthCookie = cookieLine(OAUTH_COOKIE, "", 0);

/** `unavailable`: Google could not be reached, so nobody can be checked (shown as "sign-in is not available", OPS-14). Any other failure is `denied`, with no reason given. */
export type FinishResult = { ok: true; email: string } | { ok: false; reason: "denied" | "unavailable" };

const denied: FinishResult = { ok: false, reason: "denied" };

export async function finishSignIn(
  answer: { code: string | undefined; state: string | undefined },
  cookieHeader: string | null | undefined,
  config: GoogleConfig,
  redirectUri: string,
  deps: GoogleDeps,
  profile: ProviderProfile = GOOGLE_PROFILE,
): Promise<FinishResult> {
  const stored = readCookie(cookieHeader, OAUTH_COOKIE);
  if (!stored || !answer.code || !answer.state) return denied;
  const pending = (await verifyValue(stored, config.sessionKey)) as Partial<PendingSignIn> | undefined;
  if (!pending || typeof pending.s !== "string" || typeof pending.n !== "string" || typeof pending.v !== "string" || typeof pending.e !== "number") return denied;
  if (pending.e <= Math.floor(deps.now().getTime() / 1000)) return denied;
  if ((pending.p ?? "google") !== profile.name) return denied;
  if (pending.s !== answer.state) return denied;

  let idToken: unknown;
  try {
    const response = await deps.fetch(config.endpoints.token, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: answer.code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: pending.v,
      }).toString(),
    });
    if (response.status >= 500) return { ok: false, reason: "unavailable" };
    if (!response.ok) return denied;
    idToken = ((await response.json()) as { id_token?: unknown }).id_token;
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (typeof idToken !== "string" || idToken === "") return denied;

  try {
    const { payload } = await jwtVerify(idToken, deps.keys, {
      algorithms: ["RS256"],
      issuer: config.endpoints.issuers,
      audience: config.clientId,
      currentDate: deps.now(),
      requiredClaims: ["exp", "iat"],
    });
    if (payload["nonce"] !== pending.n) return denied;
    const email = profile.emailOf(payload);
    return email === undefined ? denied : { ok: true, email };
  } catch (error) {
    return isKeyFetchFailure(error) ? { ok: false, reason: "unavailable" } : denied;
  }
}
