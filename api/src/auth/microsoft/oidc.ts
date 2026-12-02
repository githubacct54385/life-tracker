// Sign in with Microsoft, personal accounts only (ADR-0026, SET-11). It is the same OpenID Connect flow as Google's (authorization code with PKCE,
// state and nonce, signature, issuer, audience and expiry checked), run by the same code in ../google/oidc.ts. This file holds only what is
// Microsoft's: where it is, how its settings are read, and what a token must prove. It reads no environment variable and has no test-only path (hard rule 9).
import type { JWTPayload } from "jose";
import { type GoogleConfig, type GoogleEndpoints, type GoogleSettings, type ProviderProfile } from "../google/oidc.js";

/** Worker secrets. The client secret is never in the repository, in a log or in telemetry (hard rules 2 and 6). The session key is the one Google sign-in uses. */
export interface MicrosoftSettings {
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  /**
   * For the browser tests only: the address of a pretend Microsoft on this computer, for example http://127.0.0.1:9097. Used only when it is a
   * plain-http address on this computer; anything else is ignored and the real Microsoft is used. Its tokens still have to verify against its
   * published keys and still carry the personal-accounts tenant: this is not a way around any check (hard rule 9).
   */
  MICROSOFT_BASE_URL?: string;
}

/** Microsoft's id for the tenant that holds every personal account (Outlook, Hotmail, Live and addresses registered as a Microsoft account). */
export const PERSONAL_ACCOUNTS_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

const REAL_ENDPOINTS: GoogleEndpoints = {
  auth: "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize",
  token: "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
  keys: "https://login.microsoftonline.com/consumers/discovery/v2.0/keys",
  issuers: [`https://login.microsoftonline.com/${PERSONAL_ACCOUNTS_TENANT}/v2.0`],
};

/** The pretend Microsoft's addresses, only for a plain-http address on this computer. Otherwise the real Microsoft's (the "consumers" address takes personal accounts only). */
export function microsoftEndpoints(baseUrl: string | undefined): GoogleEndpoints {
  const base = baseUrl?.trim().replace(/\/+$/, "");
  if (!base || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(base)) return REAL_ENDPOINTS;
  return { auth: `${base}/ms/authorize`, token: `${base}/ms/token`, keys: `${base}/ms/keys`, issuers: [`${base}/ms`] };
}

/** Undefined unless the client id, the client secret and a long enough session key are all set, so a half-configured Worker cannot sign anyone in (fail closed). */
export function readMicrosoftConfig(settings: MicrosoftSettings & Pick<GoogleSettings, "SESSION_KEY">): GoogleConfig | undefined {
  const clientId = settings.MICROSOFT_CLIENT_ID?.trim();
  const clientSecret = settings.MICROSOFT_CLIENT_SECRET?.trim();
  const sessionKey = settings.SESSION_KEY?.trim();
  if (!clientId || !clientSecret || !sessionKey || sessionKey.length < 32) return undefined;
  return { clientId, clientSecret, sessionKey, endpoints: microsoftEndpoints(settings.MICROSOFT_BASE_URL) };
}

/** Where Microsoft sends the browser back to. It must match the redirect address registered with Microsoft exactly. */
export const MICROSOFT_CALLBACK_PATH = "/api/auth/microsoft/callback";

/**
 * A token is believed only if it comes from the personal-accounts tenant. A work or school account belongs to an organisation whose admin can
 * change the email on it, so it is never matched to an invitation. The address is the token's email, or the account's sign-in name (which for a
 * personal account is its verified address). A token with neither, or one that says the address was not verified, is refused.
 */
export const MICROSOFT_PROFILE: ProviderProfile = {
  name: "microsoft",
  scope: "openid email profile",
  params: { prompt: "select_account" },
  emailOf(payload: JWTPayload) {
    if (payload["tid"] !== PERSONAL_ACCOUNTS_TENANT) return undefined;
    if (payload["email_verified"] === false) return undefined;
    const address = typeof payload["email"] === "string" && payload["email"].trim() !== "" ? payload["email"] : payload["preferred_username"];
    if (typeof address !== "string" || !address.includes("@")) return undefined;
    return address.trim().toLowerCase();
  },
};
