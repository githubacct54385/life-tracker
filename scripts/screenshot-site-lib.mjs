// The synthetic Cloudflare Access and the Worker, for tools that photograph the app (pr-screenshots, readme-screenshots).
// A throwaway key pair signs an owner token; a tiny server publishes the public half where the Worker looks for Access's keys.
// There is no bypass setting in the app (hard rule 9): the real owner check runs on this synthetic token.

import { spawn } from "node:child_process";
import { createServer } from "node:http";

export const KEY_PORT = 9098;
export const AUDIENCE = "screenshots-synthetic-aud";
export const OWNER_EMAIL = "owner@example.test";
export const ACCESS_HEADER = "cf-access-jwt-assertion";

/** A throwaway key pair and a tiny server that publishes the public half where the Worker looks for Access's keys. */
export async function startKeyServer(jose) {
  const { publicKey, privateKey } = await jose.generateKeyPair("RS256");
  const kid = "screenshots-key";
  const publicJwk = { ...(await jose.exportJWK(publicKey)), kid, alg: "RS256", use: "sig" };
  const server = createServer((req, res) => {
    if (req.url === "/cdn-cgi/access/certs") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: [publicJwk] }));
    } else res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(KEY_PORT, "127.0.0.1", resolve));
  const sign = () =>
    new jose.SignJWT({ email: OWNER_EMAIL })
      .setProtectedHeader({ alg: "RS256", kid })
      .setIssuer(`http://localhost:${KEY_PORT}`)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + 900)
      .sign(privateKey);
  return { sign, close: () => server.close() };
}

export async function waitFor(url, ms = 60_000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    try {
      if ((await fetch(url, { redirect: "manual" })).status > 0) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server did not start: ${url}`);
}

/** Serves a checked-out copy of the app with `wrangler dev`, runs `fn(baseUrl)`, then stops the server. */
export async function withSite(treeRoot, port, fn) {
  const args = [
    "--filter", "@life-tracker/api", "exec", "wrangler", "dev", "--port", String(port),
    "--var", `ACCESS_TEAM_DOMAIN:localhost:${KEY_PORT}`, "--var", `ACCESS_AUD:${AUDIENCE}`, "--var", `OWNER_EMAIL:${OWNER_EMAIL}`,
  ];
  const child = spawn("pnpm", args, { cwd: treeRoot, detached: true, stdio: "ignore" });
  try {
    await waitFor(`http://127.0.0.1:${port}/`);
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    try {
      process.kill(-child.pid);
    } catch {
      /* already gone */
    }
  }
}
