import { describe, expect, it } from "vitest";
import { createFakeGoogle, TEST_GOOGLE_SETTINGS, type FakeSignInOptions } from "../../testing/fakeGoogle.js";
import { signValue } from "./signedValue.js";
import { CALLBACK_PATH, clearOauthCookie, finishSignIn, GOOGLE_AUTH_URL, googleEndpoints, OAUTH_COOKIE, readGoogleConfig, startSignIn } from "./oidc.js";

// Synthetic only. The "Google" here is src/testing/fakeGoogle.ts: a throwaway key and a token server that checks what Google checks.
const config = readGoogleConfig(TEST_GOOGLE_SETTINGS)!;
const REDIRECT = `https://staging.example.test${CALLBACK_PATH}`;
const NOW = new Date("2026-12-01T12:00:00Z");

const cookieHeader = (setCookie: string) => `${OAUTH_COOKIE}=${setCookie.split(";")[0]!.split("=").slice(1).join("=")}`;

/** Starts a sign-in, has the (fake) person approve it, and finishes it. Returns the result, and lets a test change what comes back. */
async function signIn(options: FakeSignInOptions, change: { state?: string; cookie?: (header: string) => string | undefined; code?: string | null; now?: Date } = {}) {
  const google = await createFakeGoogle(() => NOW);
  const started = await startSignIn(config, REDIRECT, NOW);
  const callback = new URL(google.approve(started.location, options), REDIRECT);
  const code = change.code === null ? undefined : (change.code ?? callback.searchParams.get("code") ?? undefined);
  const header = change.cookie ? change.cookie(cookieHeader(started.setCookie)) : cookieHeader(started.setCookie);
  const result = await finishSignIn({ code, state: change.state ?? callback.searchParams.get("state") ?? undefined }, header, config, REDIRECT, { fetch: google.fetch, keys: google.keys, now: () => change.now ?? NOW });
  return { result, google, started };
}

describe("Google settings (SET-07)", () => {
  it("[AC-SET-07.6] are read only when all three are present, and a short session key counts as missing (fail closed)", () => {
    expect(readGoogleConfig(TEST_GOOGLE_SETTINGS)).toMatchObject({ clientId: TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_ID, clientSecret: TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_SECRET, sessionKey: TEST_GOOGLE_SETTINGS.SESSION_KEY });
    expect(readGoogleConfig({})).toBeUndefined();
    expect(readGoogleConfig({ ...TEST_GOOGLE_SETTINGS, GOOGLE_CLIENT_ID: "  " })).toBeUndefined();
    expect(readGoogleConfig({ ...TEST_GOOGLE_SETTINGS, GOOGLE_CLIENT_SECRET: undefined })).toBeUndefined();
    expect(readGoogleConfig({ ...TEST_GOOGLE_SETTINGS, SESSION_KEY: "too-short" })).toBeUndefined();
  });
});

describe("where Google is (SET-07)", () => {
  it("[AC-SET-07.6] is the real Google unless a plain-http address on this computer is given, so a deployed Worker can never be pointed elsewhere", () => {
    const real = googleEndpoints(undefined);
    expect(real).toEqual({ auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", keys: "https://www.googleapis.com/oauth2/v3/certs", issuers: ["https://accounts.google.com", "accounts.google.com"] });
    for (const base of ["", "  ", "https://evil.example.test", "http://evil.example.test", "https://127.0.0.1:9097", "http://127.0.0.1.evil.test:9097", "http://localhost.evil.test", "ftp://127.0.0.1", "http://user@127.0.0.1:9097", "127.0.0.1:9097"]) {
      expect(googleEndpoints(base), base).toEqual(real);
    }
    expect(readGoogleConfig({ ...TEST_GOOGLE_SETTINGS, GOOGLE_BASE_URL: "https://evil.example.test" })!.endpoints).toEqual(real);
  });

  it("[AC-SET-07.6] a pretend Google on this computer is used for the address, the token exchange, the keys and the issuer", () => {
    expect(googleEndpoints("http://127.0.0.1:9097/")).toEqual({ auth: "http://127.0.0.1:9097/authorize", token: "http://127.0.0.1:9097/token", keys: "http://127.0.0.1:9097/keys", issuers: ["http://127.0.0.1:9097"] });
    expect(googleEndpoints("http://localhost:9097").auth).toBe("http://localhost:9097/authorize");
    expect(googleEndpoints("http://localhost").token).toBe("http://localhost/token");
  });
});

describe("starting a sign-in (SET-07)", () => {
  it("[AC-SET-07.1] sends the browser to Google with the code flow, PKCE (S256), a state and a nonce, asking only for openid and email", async () => {
    const started = await startSignIn(config, REDIRECT, NOW);
    const url = new URL(started.location);
    expect(`${url.origin}${url.pathname}`).toBe(GOOGLE_AUTH_URL);
    const q = url.searchParams;
    expect(q.get("response_type")).toBe("code");
    expect(q.get("client_id")).toBe(TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_ID);
    expect(q.get("redirect_uri")).toBe(REDIRECT);
    expect(q.get("scope")).toBe("openid email");
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(q.get("state")).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(q.get("nonce")).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(started.location).not.toContain(TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_SECRET); // the secret never goes through the browser
  });

  it("[AC-SET-07.1] every attempt has its own state, nonce and challenge", async () => {
    const [a, b] = await Promise.all([startSignIn(config, REDIRECT, NOW), startSignIn(config, REDIRECT, NOW)]);
    for (const name of ["state", "nonce", "code_challenge"]) expect(new URL(a.location).searchParams.get(name)).not.toBe(new URL(b.location).searchParams.get(name));
  });

  it("[AC-SET-07.1] remembers the attempt in a signed, HttpOnly, Secure, SameSite=Lax cookie that lasts ten minutes, and holds no secret", async () => {
    const { setCookie } = await startSignIn(config, REDIRECT, NOW);
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Max-Age=600", "Path=/"]) expect(setCookie).toContain(attribute);
    expect(setCookie).not.toContain(TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_SECRET);
    expect(clearOauthCookie).toContain("Max-Age=0");
  });
});

describe("finishing a sign-in (SET-07)", () => {
  it("[AC-SET-07.1] accepts a good answer and gives the verified email, lower-case", async () => {
    const { result, google } = await signIn({ email: "  Invited.Person@Example.Test " });
    expect(result).toEqual({ ok: true, email: "invited.person@example.test" });
    // The app proved it holds the PKCE verifier and the client secret, and used the same redirect address.
    expect(google.requests).toHaveLength(1);
    expect(google.requests[0]!.body.get("redirect_uri")).toBe(REDIRECT);
  });

  it("[AC-SET-07.1] refuses when the state in the answer is not the one we sent", async () => {
    expect((await signIn({ email: "a@example.test" }, { state: "somebody-elses-state" })).result).toEqual({ ok: false, reason: "denied" });
    expect((await signIn({ email: "a@example.test" }, { state: "" })).result).toEqual({ ok: false, reason: "denied" });
  });

  it("[AC-SET-07.1] refuses when there is no code, no cookie, a cookie signed with another key, or a cookie that has run out", async () => {
    expect((await signIn({ email: "a@example.test" }, { code: null })).result.ok).toBe(false);
    expect((await signIn({ email: "a@example.test" }, { cookie: () => undefined })).result.ok).toBe(false);
    expect((await signIn({ email: "a@example.test" }, { cookie: () => `${OAUTH_COOKIE}=garbage.value` })).result.ok).toBe(false);
    const forged = await signValue({ s: "x", n: "y", v: "z", e: 99_999_999_999 }, "an-attacker-key-that-is-also-quite-long-123");
    expect((await signIn({ email: "a@example.test" }, { cookie: () => `${OAUTH_COOKIE}=${forged}` })).result.ok).toBe(false);
    expect((await signIn({ email: "a@example.test" }, { now: new Date(NOW.getTime() + 11 * 60_000) })).result).toEqual({ ok: false, reason: "denied" });
  });

  it("[AC-SET-07.1] refuses a token with the wrong nonce, so a token from another sign-in cannot be replayed", async () => {
    expect((await signIn({ email: "a@example.test", nonce: "a-nonce-from-another-attempt" })).result).toEqual({ ok: false, reason: "denied" });
  });

  it("[AC-SET-07.1] requires Google to say the email is verified: false, missing and the string 'true' are all refused", async () => {
    expect((await signIn({ email: "a@example.test", emailVerified: false })).result.ok).toBe(false);
    expect((await signIn({ email: "a@example.test", emailVerified: undefined })).result.ok).toBe(false);
    expect((await signIn({ email: "a@example.test", emailVerified: "true" })).result.ok).toBe(false);
  });

  it("[AC-SET-07.1] checks the token's issuer, audience, expiry and signature", async () => {
    expect((await signIn({ email: "a@example.test", issuer: "https://evil.example.test" })).result.ok).toBe(false);
    expect((await signIn({ email: "a@example.test", audience: "somebody-elses-client-id" })).result.ok).toBe(false);
    expect((await signIn({ email: "a@example.test", expiresInSeconds: -60 })).result.ok).toBe(false);
    expect((await signIn({ email: "a@example.test", signWith: "other" })).result.ok).toBe(false);
  });

  it("[AC-SET-07.1] also accepts Google's other spelling of its issuer", async () => {
    expect((await signIn({ email: "a@example.test", issuer: "accounts.google.com" })).result.ok).toBe(true);
  });

  it("[AC-SET-07.1] a code works once: using it again is refused", async () => {
    const google = await createFakeGoogle(() => NOW);
    const started = await startSignIn(config, REDIRECT, NOW);
    const callback = new URL(google.approve(started.location, { email: "a@example.test" }), REDIRECT);
    const answer = { code: callback.searchParams.get("code")!, state: callback.searchParams.get("state")! };
    const deps = { fetch: google.fetch, keys: google.keys, now: () => NOW };
    expect((await finishSignIn(answer, cookieHeader(started.setCookie), config, REDIRECT, deps)).ok).toBe(true);
    expect((await finishSignIn(answer, cookieHeader(started.setCookie), config, REDIRECT, deps)).ok).toBe(false);
  });

  it("[AC-SET-07.1] says 'unavailable', not 'denied', when Google cannot be reached, so the person is told to try again", async () => {
    const google = await createFakeGoogle(() => NOW);
    const started = await startSignIn(config, REDIRECT, NOW);
    const callback = new URL(google.approve(started.location, { email: "a@example.test" }), REDIRECT);
    google.setDown(true);
    const result = await finishSignIn({ code: callback.searchParams.get("code")!, state: callback.searchParams.get("state")! }, cookieHeader(started.setCookie), config, REDIRECT, { fetch: google.fetch, keys: google.keys, now: () => NOW });
    expect(result).toEqual({ ok: false, reason: "unavailable" });
  });
});
