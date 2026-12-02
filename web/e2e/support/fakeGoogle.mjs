// Starts a tiny pretend Google for the browser tests (SET-07, SET-08): the page a person approves on, the token address and the
// published keys. It makes a throwaway key pair at start-up, signs ID tokens with it, and checks what Google checks: the client ID
// and secret, the redirect address, and the PKCE verifier against the challenge sent at the start. Nothing here is a real credential.
// The Worker is told to use it only through a plain-http address on this computer (GOOGLE_BASE_URL, api/src/auth/google/oidc.ts) and
// still verifies every token against these keys. A test chooses who signs in next with POST /__next (a test control, not Google).
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { SignJWT, exportJWK, generateKeyPair } from "jose";

const port = Number(process.argv[2] ?? 9097);
const clientId = process.argv[3] ?? "e2e-client.apps.googleusercontent.test";
const clientSecret = process.argv[4] ?? "e2e-client-secret";
const base = `http://127.0.0.1:${port}`;

const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
const kid = "e2e-google-key";
const publicJwk = { ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" };

let nextEmail = "nobody@example.test";
// The pretend Microsoft (SET-11) is served by the same process under /ms. Its test control is POST /__next-ms with a JSON body: { email, tid?, omitEmail? }.
const msClientId = process.argv[5] ?? "e2e-microsoft-client";
const msClientSecret = process.argv[6] ?? "e2e-microsoft-secret";
const PERSONAL_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
let nextMs = { email: "nobody@example.test", tid: PERSONAL_TENANT, omitEmail: false };
const msCodes = new Map();
let counter = 0;
const codes = new Map();
const b64url = (buffer) => buffer.toString("base64url");

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((resolve) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => resolve(text));
  });

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", base);
  if (req.method === "POST" && url.pathname === "/__next") {
    nextEmail = (await readBody(req)).trim();
    return send(res, 204, "");
  }
  if (req.method === "POST" && url.pathname === "/__next-ms") {
    nextMs = { email: "nobody@example.test", tid: PERSONAL_TENANT, omitEmail: false, ...JSON.parse(await readBody(req)) };
    return send(res, 204, "");
  }
  if (url.pathname === "/ms/keys") return send(res, 200, { keys: [publicJwk] });
  if (url.pathname === "/ms/authorize") {
    const q = url.searchParams;
    if (q.get("client_id") !== msClientId || q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256") return send(res, 400, { error: "invalid_request" });
    const code = `e2e-ms-code-${++counter}`;
    msCodes.set(code, { ...nextMs, nonce: q.get("nonce"), challenge: q.get("code_challenge"), redirectUri: q.get("redirect_uri") });
    const back = new URL(q.get("redirect_uri") ?? "");
    back.search = new URLSearchParams({ code, state: q.get("state") ?? "" }).toString();
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  if (req.method === "POST" && url.pathname === "/ms/token") {
    const form = new URLSearchParams(await readBody(req));
    const grant = msCodes.get(form.get("code") ?? "");
    msCodes.delete(form.get("code") ?? "");
    const bad = (error) => send(res, 400, { error });
    if (!grant) return bad("invalid_grant");
    if (form.get("client_id") !== msClientId || form.get("client_secret") !== msClientSecret) return bad("invalid_client");
    if (form.get("redirect_uri") !== grant.redirectUri) return bad("redirect_uri_mismatch");
    const verifier = form.get("code_verifier") ?? "";
    if (verifier === "" || b64url(createHash("sha256").update(verifier).digest()) !== grant.challenge) return bad("invalid_grant");
    const idToken = await new SignJWT({ ...(grant.omitEmail ? {} : { email: grant.email }), tid: grant.tid, nonce: grant.nonce })
      .setProtectedHeader({ alg: "RS256", kid })
      .setIssuer(`${base}/ms`)
      .setAudience(msClientId)
      .setSubject("e2e-ms-subject")
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + 300)
      .sign(privateKey);
    return send(res, 200, { id_token: idToken, token_type: "Bearer", expires_in: 3599 });
  }
  // A pretend Turnstile check (SET-05): it says yes only to the token "e2e-human" and nothing else, as the real one says no to a bad token.
  if (req.method === "POST" && url.pathname === "/turnstile/verify") {
    const form = new URLSearchParams(await readBody(req));
    return send(res, 200, { success: form.get("response") === "e2e-human" && form.get("secret") === "e2e-turnstile-secret" });
  }
  if (url.pathname === "/keys") return send(res, 200, { keys: [publicJwk] });
  if (url.pathname === "/authorize") {
    // The person approves at once, as whoever the test chose. The code remembers what the app asked for.
    const q = url.searchParams;
    if (q.get("client_id") !== clientId || q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256") return send(res, 400, { error: "invalid_request" });
    const code = `e2e-code-${++counter}`;
    codes.set(code, { email: nextEmail, nonce: q.get("nonce"), challenge: q.get("code_challenge"), redirectUri: q.get("redirect_uri") });
    const back = new URL(q.get("redirect_uri") ?? "");
    back.search = new URLSearchParams({ code, state: q.get("state") ?? "" }).toString();
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  if (req.method === "POST" && url.pathname === "/token") {
    const form = new URLSearchParams(await readBody(req));
    const grant = codes.get(form.get("code") ?? "");
    codes.delete(form.get("code") ?? "");
    const bad = (error) => send(res, 400, { error });
    if (!grant) return bad("invalid_grant");
    if (form.get("client_id") !== clientId || form.get("client_secret") !== clientSecret) return bad("invalid_client");
    if (form.get("redirect_uri") !== grant.redirectUri) return bad("redirect_uri_mismatch");
    const verifier = form.get("code_verifier") ?? "";
    if (verifier === "" || b64url(createHash("sha256").update(verifier).digest()) !== grant.challenge) return bad("invalid_grant");
    const idToken = await new SignJWT({ email: grant.email, email_verified: true, nonce: grant.nonce })
      .setProtectedHeader({ alg: "RS256", kid })
      .setIssuer(base)
      .setAudience(clientId)
      .setSubject("e2e-subject")
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + 300)
      .sign(privateKey);
    return send(res, 200, { id_token: idToken, token_type: "Bearer", expires_in: 3599 });
  }
  return send(res, 404, { error: "not_found" });
}).listen(port, "127.0.0.1", () => console.log(`fake google on ${port}`));
