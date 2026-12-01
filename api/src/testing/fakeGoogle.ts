// Test support only: a stand-in for Google sign-in, signing synthetic ID tokens with a throwaway key made at test time.
// Production code never imports this file (api/src/layerRules.test.ts checks it). The Worker checks these tokens through the same
// path as real ones; it is handed this key set and this token server instead of Google's (hard rule 9: no flag, no bypass).
// The fake token server checks what Google checks: the client ID and secret, the redirect address, and the PKCE verifier against the
// challenge sent at the start, so a test fails if the app skips any of them.
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type JWTVerifyGetKey } from "jose";
import { GOOGLE_TOKEN_URL } from "../auth/google/oidc.js";
import { toBase64Url } from "../auth/google/signedValue.js";

export const TEST_GOOGLE_SETTINGS = {
  GOOGLE_CLIENT_ID: "synthetic-client-0001.apps.googleusercontent.test",
  GOOGLE_CLIENT_SECRET: "synthetic-client-secret-0001",
  SESSION_KEY: "synthetic-session-key-that-is-long-enough-0001",
};

interface Authorization {
  email: string;
  emailVerified: boolean | string | undefined;
  nonce: string;
  challenge: string;
  redirectUri: string;
  clientId: string;
  issuer: string;
  audience: string | undefined;
  expiresInSeconds: number;
  signWith: "good" | "other";
}

export interface FakeSignInOptions {
  email: string;
  emailVerified?: boolean | string | undefined;
  /** Replace the nonce Google puts in the token (a replayed or swapped token). */
  nonce?: string;
  issuer?: string;
  audience?: string;
  expiresInSeconds?: number;
  /** Sign with a key that is not the one the app trusts. */
  signWith?: "good" | "other";
}

/** `now` is the clock the tokens are stamped with, so a test that fixes the app's clock can make a token that has run out. */
export async function createFakeGoogle(now: () => Date = () => new Date()) {
  const good = await generateKeyPair("RS256", { extractable: true });
  const other = await generateKeyPair("RS256", { extractable: true });
  const jwk: JWK = { ...(await exportJWK(good.publicKey)), kid: "google-test-key", alg: "RS256", use: "sig" };
  const keys: JWTVerifyGetKey = createLocalJWKSet({ keys: [jwk] });
  const codes = new Map<string, Authorization>();
  const requests: { url: string; body: URLSearchParams }[] = [];
  let counter = 0;
  const behaviour = { down: false };

  const sign = (auth: Authorization) =>
    new SignJWT({ email: auth.email, ...(auth.emailVerified === undefined ? {} : { email_verified: auth.emailVerified }), nonce: auth.nonce })
      .setProtectedHeader({ alg: "RS256", kid: "google-test-key" })
      .setIssuer(auth.issuer)
      .setAudience(auth.audience ?? auth.clientId)
      .setSubject("synthetic-subject-0001")
      .setIssuedAt(Math.floor(now().getTime() / 1000))
      .setExpirationTime(Math.floor(now().getTime() / 1000) + auth.expiresInSeconds)
      .sign((auth.signWith === "other" ? other : good).privateKey);

  /** The person approves at Google. Given the address the app sent the browser to, returns the callback path Google would send it back to. */
  function approve(startLocation: string, options: FakeSignInOptions): string {
    const url = new URL(startLocation);
    const q = url.searchParams;
    const code = `synthetic-code-${++counter}`;
    codes.set(code, {
      email: options.email,
      emailVerified: "emailVerified" in options ? options.emailVerified : true,
      nonce: options.nonce ?? q.get("nonce") ?? "",
      challenge: q.get("code_challenge") ?? "",
      redirectUri: q.get("redirect_uri") ?? "",
      clientId: q.get("client_id") ?? "",
      issuer: options.issuer ?? "https://accounts.google.com",
      audience: options.audience,
      expiresInSeconds: options.expiresInSeconds ?? 300,
      signWith: options.signWith ?? "good",
    });
    const redirect = new URL(q.get("redirect_uri") ?? "http://invalid.test/");
    redirect.search = new URLSearchParams({ code, state: q.get("state") ?? "" }).toString();
    return redirect.pathname + redirect.search;
  }

  /** The fake token server. Only Google's token address answers; any other address fails the test loudly. */
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url !== GOOGLE_TOKEN_URL) throw new Error(`Unexpected request to ${url}`);
    if (behaviour.down) throw new TypeError("fetch failed");
    const body = new URLSearchParams(String(init?.body ?? ""));
    requests.push({ url, body });
    const bad = (error: string) => new Response(JSON.stringify({ error }), { status: 400, headers: { "content-type": "application/json" } });
    const auth = codes.get(body.get("code") ?? "");
    if (!auth) return bad("invalid_grant");
    codes.delete(body.get("code") ?? ""); // a code works once
    if (body.get("grant_type") !== "authorization_code") return bad("unsupported_grant_type");
    if (body.get("client_id") !== TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_ID || body.get("client_secret") !== TEST_GOOGLE_SETTINGS.GOOGLE_CLIENT_SECRET) return bad("invalid_client");
    if (body.get("redirect_uri") !== auth.redirectUri) return bad("redirect_uri_mismatch");
    const verifier = body.get("code_verifier") ?? "";
    const challenge = toBase64Url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    if (verifier === "" || challenge !== auth.challenge) return bad("invalid_grant");
    return new Response(JSON.stringify({ id_token: await sign(auth), token_type: "Bearer", expires_in: 3599 }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  return { keys, fetch: fetchFake, approve, requests, setDown: (down: boolean) => (behaviour.down = down) };
}
