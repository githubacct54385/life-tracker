// Test support only: a stand-in for Microsoft sign-in, signing synthetic ID tokens with a throwaway key made at test time (SET-11).
// Production code never imports this file. The Worker checks these tokens through the same path as real ones; it is handed this key set and this
// token server instead of Microsoft's (hard rule 9: no flag, no bypass). Like the pretend Google it checks what the real one checks: the client ID
// and secret, the redirect address, and the PKCE verifier against the challenge sent at the start, so a test fails if the app skips any of them.
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type JWTVerifyGetKey } from "jose";
import { toBase64Url } from "../auth/google/signedValue.js";
import { microsoftEndpoints, PERSONAL_ACCOUNTS_TENANT } from "../auth/microsoft/oidc.js";

export const TEST_MICROSOFT_SETTINGS = {
  MICROSOFT_CLIENT_ID: "synthetic-microsoft-client-0001",
  MICROSOFT_CLIENT_SECRET: "synthetic-microsoft-secret-0001",
};

const REAL = microsoftEndpoints(undefined);

interface Authorization {
  claims: Record<string, unknown>;
  nonce: string;
  challenge: string;
  redirectUri: string;
  issuer: string;
  audience: string | undefined;
  expiresInSeconds: number;
  signWith: "good" | "other";
}

export interface FakeMicrosoftOptions {
  /** The `email` claim. Leave it out (undefined) for a token that has none. */
  email?: string | undefined;
  /** The account's sign-in name, used when there is no `email` claim. */
  preferredUsername?: string;
  /** The tenant the account belongs to. The default is the personal-accounts tenant; any other id is a work or school account. */
  tid?: string;
  /** Add an `email_verified` claim (Microsoft normally sends none). */
  emailVerified?: boolean;
  nonce?: string;
  issuer?: string;
  audience?: string;
  expiresInSeconds?: number;
  signWith?: "good" | "other";
}

export async function createFakeMicrosoft(now: () => Date = () => new Date()) {
  const good = await generateKeyPair("RS256", { extractable: true });
  const other = await generateKeyPair("RS256", { extractable: true });
  const jwk: JWK = { ...(await exportJWK(good.publicKey)), kid: "microsoft-test-key", alg: "RS256", use: "sig" };
  const keys: JWTVerifyGetKey = createLocalJWKSet({ keys: [jwk] });
  const codes = new Map<string, Authorization>();
  const requests: { url: string; body: URLSearchParams }[] = [];
  let counter = 0;
  const behaviour = { down: false };

  const sign = (auth: Authorization) =>
    new SignJWT({ ...auth.claims, nonce: auth.nonce })
      .setProtectedHeader({ alg: "RS256", kid: "microsoft-test-key" })
      .setIssuer(auth.issuer)
      .setAudience(auth.audience ?? "")
      .setSubject("synthetic-microsoft-subject-0001")
      .setIssuedAt(Math.floor(now().getTime() / 1000))
      .setExpirationTime(Math.floor(now().getTime() / 1000) + auth.expiresInSeconds)
      .sign((auth.signWith === "other" ? other : good).privateKey);

  /** The person approves at Microsoft. Given the address the app sent the browser to, returns the callback path Microsoft would send it back to. */
  function approve(startLocation: string, options: FakeMicrosoftOptions): string {
    const q = new URL(startLocation).searchParams;
    const code = `synthetic-ms-code-${++counter}`;
    const claims: Record<string, unknown> = { tid: options.tid ?? PERSONAL_ACCOUNTS_TENANT };
    if (options.email !== undefined) claims["email"] = options.email;
    if (options.preferredUsername !== undefined) claims["preferred_username"] = options.preferredUsername;
    if (options.emailVerified !== undefined) claims["email_verified"] = options.emailVerified;
    codes.set(code, {
      claims,
      nonce: options.nonce ?? q.get("nonce") ?? "",
      challenge: q.get("code_challenge") ?? "",
      redirectUri: q.get("redirect_uri") ?? "",
      issuer: options.issuer ?? REAL.issuers[0]!,
      audience: options.audience ?? q.get("client_id") ?? undefined,
      expiresInSeconds: options.expiresInSeconds ?? 300,
      signWith: options.signWith ?? "good",
    });
    const redirect = new URL(q.get("redirect_uri") ?? "http://invalid.test/");
    redirect.search = new URLSearchParams({ code, state: q.get("state") ?? "" }).toString();
    return redirect.pathname + redirect.search;
  }

  /** The fake token server. Only Microsoft's token address answers; any other address fails the test loudly. */
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url !== REAL.token) throw new Error(`Unexpected request to ${url}`);
    if (behaviour.down) throw new TypeError("fetch failed");
    const body = new URLSearchParams(String(init?.body ?? ""));
    requests.push({ url, body });
    const bad = (error: string) => new Response(JSON.stringify({ error }), { status: 400, headers: { "content-type": "application/json" } });
    const auth = codes.get(body.get("code") ?? "");
    if (!auth) return bad("invalid_grant");
    codes.delete(body.get("code") ?? ""); // a code works once
    if (body.get("grant_type") !== "authorization_code") return bad("unsupported_grant_type");
    if (body.get("client_id") !== TEST_MICROSOFT_SETTINGS.MICROSOFT_CLIENT_ID || body.get("client_secret") !== TEST_MICROSOFT_SETTINGS.MICROSOFT_CLIENT_SECRET) return bad("invalid_client");
    if (body.get("redirect_uri") !== auth.redirectUri) return bad("redirect_uri_mismatch");
    const verifier = body.get("code_verifier") ?? "";
    const challenge = toBase64Url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    if (verifier === "" || challenge !== auth.challenge) return bad("invalid_grant");
    return new Response(JSON.stringify({ id_token: await sign(auth), token_type: "Bearer", expires_in: 3599 }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  return { keys, fetch: fetchFake, approve, requests, setDown: (down: boolean) => (behaviour.down = down) };
}
