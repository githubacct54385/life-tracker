import { describe, expect, it } from "vitest";
import { createFakeGoogle } from "../../testing/fakeGoogle.js";
import { createFakeMicrosoft, TEST_MICROSOFT_SETTINGS, type FakeMicrosoftOptions } from "../../testing/fakeMicrosoft.js";
import { clearOauthCookie, finishSignIn, GOOGLE_PROFILE, OAUTH_COOKIE, startSignIn } from "../google/oidc.js";
import { signValue } from "../google/signedValue.js";
import { MICROSOFT_CALLBACK_PATH, MICROSOFT_PROFILE, microsoftEndpoints, PERSONAL_ACCOUNTS_TENANT, readMicrosoftConfig } from "./oidc.js";

// Synthetic only. The "Microsoft" here is src/testing/fakeMicrosoft.ts: a throwaway key and a token server that checks what Microsoft checks.
const SESSION_KEY = "synthetic-session-key-that-is-long-enough-0001";
const config = readMicrosoftConfig({ ...TEST_MICROSOFT_SETTINGS, SESSION_KEY })!;
const REDIRECT = `https://staging.example.test${MICROSOFT_CALLBACK_PATH}`;
const NOW = new Date("2026-12-01T12:00:00Z");
const WORK_TENANT = "11111111-2222-3333-4444-555555555555";

const cookieHeader = (setCookie: string) => `${OAUTH_COOKIE}=${setCookie.split(";")[0]!.split("=").slice(1).join("=")}`;

/** Starts a sign-in with Microsoft, has the (fake) person approve it, and finishes it. A test can change what comes back. */
async function signIn(options: FakeMicrosoftOptions, change: { state?: string; cookie?: (header: string) => string | undefined; code?: string | null; now?: Date } = {}) {
  const microsoft = await createFakeMicrosoft(() => NOW);
  const started = await startSignIn(config, REDIRECT, NOW, MICROSOFT_PROFILE);
  const callback = new URL(microsoft.approve(started.location, options), REDIRECT);
  const code = change.code === null ? undefined : (change.code ?? callback.searchParams.get("code") ?? undefined);
  const header = change.cookie ? change.cookie(cookieHeader(started.setCookie)) : cookieHeader(started.setCookie);
  const result = await finishSignIn({ code, state: change.state ?? callback.searchParams.get("state") ?? undefined }, header, config, REDIRECT, { fetch: microsoft.fetch, keys: microsoft.keys, now: () => change.now ?? NOW }, MICROSOFT_PROFILE);
  return { result, microsoft, started };
}

describe("Microsoft settings (SET-11)", () => {
  it("[AC-SET-11.6] are read only when the client id, the client secret and a long enough session key are all present (fail closed)", () => {
    expect(readMicrosoftConfig({ ...TEST_MICROSOFT_SETTINGS, SESSION_KEY })).toMatchObject({ clientId: TEST_MICROSOFT_SETTINGS.MICROSOFT_CLIENT_ID, clientSecret: TEST_MICROSOFT_SETTINGS.MICROSOFT_CLIENT_SECRET, sessionKey: SESSION_KEY });
    expect(readMicrosoftConfig({ SESSION_KEY })).toBeUndefined();
    expect(readMicrosoftConfig({ ...TEST_MICROSOFT_SETTINGS })).toBeUndefined(); // no session key
    expect(readMicrosoftConfig({ ...TEST_MICROSOFT_SETTINGS, MICROSOFT_CLIENT_ID: "  ", SESSION_KEY })).toBeUndefined();
    expect(readMicrosoftConfig({ ...TEST_MICROSOFT_SETTINGS, MICROSOFT_CLIENT_SECRET: undefined, SESSION_KEY })).toBeUndefined();
    expect(readMicrosoftConfig({ ...TEST_MICROSOFT_SETTINGS, SESSION_KEY: "too-short" })).toBeUndefined();
  });

  it("[AC-SET-11.2] point at Microsoft's personal-accounts addresses, and at a pretend Microsoft only when it is a plain-http address on this computer", () => {
    const real = microsoftEndpoints(undefined);
    expect(real.auth).toBe("https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize");
    expect(real.token).toBe("https://login.microsoftonline.com/consumers/oauth2/v2.0/token");
    expect(real.keys).toBe("https://login.microsoftonline.com/consumers/discovery/v2.0/keys");
    expect(real.issuers).toEqual([`https://login.microsoftonline.com/${PERSONAL_ACCOUNTS_TENANT}/v2.0`]);
    for (const base of ["", "  ", "https://evil.example.test", "http://evil.example.test", "https://127.0.0.1:9097", "http://127.0.0.1.evil.test:9097", "http://localhost.evil.test", "ftp://127.0.0.1"]) expect(microsoftEndpoints(base), base).toEqual(real);
    expect(microsoftEndpoints("http://127.0.0.1:9097/")).toEqual({ auth: "http://127.0.0.1:9097/ms/authorize", token: "http://127.0.0.1:9097/ms/token", keys: "http://127.0.0.1:9097/ms/keys", issuers: ["http://127.0.0.1:9097/ms"] });
    expect(readMicrosoftConfig({ ...TEST_MICROSOFT_SETTINGS, SESSION_KEY, MICROSOFT_BASE_URL: "https://evil.example.test" })!.endpoints).toEqual(real);
  });
});

describe("starting a sign-in with Microsoft (SET-11)", () => {
  it("[AC-SET-11.2] sends the browser to Microsoft with the code flow, PKCE (S256), a state and a nonce, asking for openid, email and profile", async () => {
    const started = await startSignIn(config, REDIRECT, NOW, MICROSOFT_PROFILE);
    const url = new URL(started.location);
    expect(`${url.origin}${url.pathname}`).toBe(microsoftEndpoints(undefined).auth);
    const q = url.searchParams;
    expect(q.get("response_type")).toBe("code");
    expect(q.get("client_id")).toBe(TEST_MICROSOFT_SETTINGS.MICROSOFT_CLIENT_ID);
    expect(q.get("redirect_uri")).toBe(REDIRECT);
    expect(q.get("scope")).toBe("openid email profile");
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(q.get("state")).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(q.get("nonce")).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(started.location).not.toContain(TEST_MICROSOFT_SETTINGS.MICROSOFT_CLIENT_SECRET); // the secret never goes through the browser
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Max-Age=600"]) expect(started.setCookie).toContain(attribute);
    expect(clearOauthCookie).toContain("Max-Age=0");
  });
});

describe("finishing a sign-in with Microsoft (SET-11)", () => {
  it("[AC-SET-11.3] accepts a good answer from a personal account and gives its email, lower-case, even when Microsoft writes it in capitals", async () => {
    const { result, microsoft } = await signIn({ email: "  Invited.Person@Outlook.Test " });
    expect(result).toEqual({ ok: true, email: "invited.person@outlook.test" });
    expect(microsoft.requests).toHaveLength(1); // the app proved it holds the PKCE verifier and the client secret
    expect(microsoft.requests[0]!.body.get("redirect_uri")).toBe(REDIRECT);
  });

  it("[AC-SET-11.2][AC-SET-11.3] refuses a work or school account, even one with an email and the right audience", async () => {
    expect((await signIn({ email: "a@contoso.example.test", tid: WORK_TENANT })).result).toEqual({ ok: false, reason: "denied" });
    expect((await signIn({ email: "a@outlook.test", tid: "" })).result.ok).toBe(false);
  });

  it("[AC-SET-11.3] refuses a token that has no email at all, and one whose email has no @, and takes the sign-in name when the email claim is missing", async () => {
    expect((await signIn({})).result).toEqual({ ok: false, reason: "denied" });
    expect((await signIn({ email: "not-an-address" })).result.ok).toBe(false);
    expect((await signIn({ preferredUsername: "no-at-sign" })).result.ok).toBe(false);
    expect((await signIn({ preferredUsername: "Name@Hotmail.Test" })).result).toEqual({ ok: true, email: "name@hotmail.test" });
    expect((await signIn({ email: "", preferredUsername: "fallback@live.test" })).result).toEqual({ ok: true, email: "fallback@live.test" });
  });

  it("[AC-SET-11.3] refuses an address that the token says was not verified (Microsoft normally sends no such claim, and nothing is assumed if it does)", async () => {
    expect((await signIn({ email: "a@outlook.test", emailVerified: false })).result.ok).toBe(false);
    expect((await signIn({ email: "a@outlook.test", emailVerified: true })).result.ok).toBe(true);
  });

  it("[AC-SET-11.2] refuses when the state in the answer is not the one we sent, or is empty", async () => {
    expect((await signIn({ email: "a@outlook.test" }, { state: "somebody-elses-state" })).result).toEqual({ ok: false, reason: "denied" });
    expect((await signIn({ email: "a@outlook.test" }, { state: "" })).result).toEqual({ ok: false, reason: "denied" });
  });

  it("[AC-SET-11.2] refuses when there is no code, no cookie, a cookie signed with another key, or a cookie that has run out", async () => {
    expect((await signIn({ email: "a@outlook.test" }, { code: null })).result.ok).toBe(false);
    expect((await signIn({ email: "a@outlook.test" }, { cookie: () => undefined })).result.ok).toBe(false);
    expect((await signIn({ email: "a@outlook.test" }, { cookie: () => `${OAUTH_COOKIE}=garbage.value` })).result.ok).toBe(false);
    const forged = await signValue({ p: "microsoft", s: "x", n: "y", v: "z", e: 99_999_999_999 }, "an-attacker-key-that-is-also-quite-long-123");
    expect((await signIn({ email: "a@outlook.test" }, { cookie: () => `${OAUTH_COOKIE}=${forged}` })).result.ok).toBe(false);
    expect((await signIn({ email: "a@outlook.test" }, { now: new Date(NOW.getTime() + 11 * 60_000) })).result).toEqual({ ok: false, reason: "denied" });
  });

  it("[AC-SET-11.2] refuses a token with the wrong nonce, a token for another app, a wrong issuer, an expired token, and one signed with another key", async () => {
    expect((await signIn({ email: "a@outlook.test", nonce: "a-nonce-from-another-attempt" })).result).toEqual({ ok: false, reason: "denied" });
    expect((await signIn({ email: "a@outlook.test", audience: "somebody-elses-client-id" })).result.ok).toBe(false);
    expect((await signIn({ email: "a@outlook.test", issuer: "https://evil.example.test" })).result.ok).toBe(false);
    expect((await signIn({ email: "a@outlook.test", issuer: `https://login.microsoftonline.com/${WORK_TENANT}/v2.0` })).result.ok).toBe(false);
    expect((await signIn({ email: "a@outlook.test", expiresInSeconds: -60 })).result.ok).toBe(false);
    expect((await signIn({ email: "a@outlook.test", signWith: "other" })).result.ok).toBe(false);
  });

  it("[AC-SET-11.2] a code works once: using it again is refused", async () => {
    const microsoft = await createFakeMicrosoft(() => NOW);
    const started = await startSignIn(config, REDIRECT, NOW, MICROSOFT_PROFILE);
    const callback = new URL(microsoft.approve(started.location, { email: "a@outlook.test" }), REDIRECT);
    const answer = { code: callback.searchParams.get("code")!, state: callback.searchParams.get("state")! };
    const deps = { fetch: microsoft.fetch, keys: microsoft.keys, now: () => NOW };
    expect((await finishSignIn(answer, cookieHeader(started.setCookie), config, REDIRECT, deps, MICROSOFT_PROFILE)).ok).toBe(true);
    expect((await finishSignIn(answer, cookieHeader(started.setCookie), config, REDIRECT, deps, MICROSOFT_PROFILE)).ok).toBe(false);
  });

  it("[AC-SET-11.2] a sign-in started with Google cannot be finished as a Microsoft one, nor the other way round", async () => {
    const microsoft = await createFakeMicrosoft(() => NOW);
    const google = await createFakeGoogle(() => NOW);
    const googleStart = await startSignIn(config, REDIRECT, NOW, GOOGLE_PROFILE);
    const callback = new URL(microsoft.approve(googleStart.location, { email: "a@outlook.test" }), REDIRECT);
    const answer = { code: callback.searchParams.get("code")!, state: callback.searchParams.get("state")! };
    const asMicrosoft = await finishSignIn(answer, cookieHeader(googleStart.setCookie), config, REDIRECT, { fetch: microsoft.fetch, keys: microsoft.keys, now: () => NOW }, MICROSOFT_PROFILE);
    expect(asMicrosoft).toEqual({ ok: false, reason: "denied" });
    const microsoftStart = await startSignIn(config, REDIRECT, NOW, MICROSOFT_PROFILE);
    const back = new URL(google.approve(microsoftStart.location, { email: "a@example.test" }), REDIRECT);
    const asGoogle = await finishSignIn({ code: back.searchParams.get("code")!, state: back.searchParams.get("state")! }, cookieHeader(microsoftStart.setCookie), config, REDIRECT, { fetch: google.fetch, keys: google.keys, now: () => NOW }, GOOGLE_PROFILE);
    expect(asGoogle).toEqual({ ok: false, reason: "denied" });
  });

  it("[AC-SET-11.3] says 'unavailable', not 'denied', when Microsoft cannot be reached, so the person is told to try again", async () => {
    const microsoft = await createFakeMicrosoft(() => NOW);
    const started = await startSignIn(config, REDIRECT, NOW, MICROSOFT_PROFILE);
    const callback = new URL(microsoft.approve(started.location, { email: "a@outlook.test" }), REDIRECT);
    microsoft.setDown(true);
    const result = await finishSignIn({ code: callback.searchParams.get("code")!, state: callback.searchParams.get("state")! }, cookieHeader(started.setCookie), config, REDIRECT, { fetch: microsoft.fetch, keys: microsoft.keys, now: () => NOW }, MICROSOFT_PROFILE);
    expect(result).toEqual({ ok: false, reason: "unavailable" });
  });
});
