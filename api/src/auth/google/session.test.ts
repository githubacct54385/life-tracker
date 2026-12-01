import { describe, expect, it } from "vitest";
import { endSessionCookie, readSession, SESSION_COOKIE, SESSION_SECONDS, startSession } from "./session.js";
import { fromBase64Url, readCookie, signValue, toBase64Url, verifyValue } from "./signedValue.js";

// Synthetic keys only.
const KEY = "synthetic-session-key-that-is-long-enough-0001";
const OTHER_KEY = "another-synthetic-session-key-long-enough-02";
const NOW = new Date("2026-12-01T12:00:00Z");

/** The value part of a "name=value; Path=/; ..." line. */
const valueOf = (line: string) => line.split(";")[0]!.split("=").slice(1).join("=");
const asHeader = (line: string) => `${SESSION_COOKIE}=${valueOf(line)}`;

describe("session cookie (SET-07)", () => {
  it("[AC-SET-07.3] is HttpOnly, Secure and SameSite=Lax, for the whole site, and ends after 30 days", async () => {
    const line = await startSession(7, KEY, NOW);
    expect(line).toMatch(/^lt_session=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+; /);
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", `Max-Age=${SESSION_SECONDS}`]) expect(line).toContain(attribute);
    expect(SESSION_SECONDS).toBe(30 * 24 * 60 * 60);
  });

  it("[AC-SET-07.3] names the person and nothing else: no email, no role", async () => {
    const line = await startSession(7, KEY, NOW);
    const body = new TextDecoder().decode(fromBase64Url(valueOf(line).split(".")[0]!)!);
    expect(JSON.parse(body)).toEqual({ u: 7, e: Math.floor(NOW.getTime() / 1000) + SESSION_SECONDS });
    expect(body).not.toMatch(/@|admin|role/);
  });

  it("[AC-SET-07.3] gives the person back while it is valid, and not after it ends", async () => {
    const line = await startSession(7, KEY, NOW);
    expect(await readSession(asHeader(line), KEY, NOW)).toBe(7);
    expect(await readSession(asHeader(line), KEY, new Date(NOW.getTime() + (SESSION_SECONDS - 1) * 1000))).toBe(7);
    expect(await readSession(asHeader(line), KEY, new Date(NOW.getTime() + SESSION_SECONDS * 1000))).toBeUndefined();
    expect(await readSession(asHeader(line), KEY, new Date(NOW.getTime() + 400 * 86_400_000))).toBeUndefined();
  });

  it("[AC-SET-07.3] refuses a cookie that is missing, signed with another key, changed, cut short or not made by us", async () => {
    const line = await startSession(7, KEY, NOW);
    const [body, signature] = valueOf(line).split(".") as [string, string];
    const forgedBody = toBase64Url(new TextEncoder().encode(JSON.stringify({ u: 1, e: Math.floor(NOW.getTime() / 1000) + 99_999_999 })));
    const cases: (string | undefined)[] = [
      undefined,
      "",
      "theme=dark",
      `${SESSION_COOKIE}=`,
      `${SESSION_COOKIE}=${body}`, // no signature
      `${SESSION_COOKIE}=${body}.`,
      `${SESSION_COOKIE}=${forgedBody}.${signature}`, // another person's id, the old signature
      `${SESSION_COOKIE}=${body}.${signature.slice(0, -2)}`,
      `${SESSION_COOKIE}=${body}.${signature}.extra`,
      `${SESSION_COOKIE}=not-base64!.also-not!`,
      asHeader(await startSession(7, OTHER_KEY, NOW)), // a real session, signed by a different key
      `${SESSION_COOKIE}=${await signValue({ u: "7", e: 99_999_999_999 }, KEY)}`, // right key, wrong types
      `${SESSION_COOKIE}=${await signValue({ u: 0, e: 99_999_999_999 }, KEY)}`,
      `${SESSION_COOKIE}=${await signValue("a string", KEY)}`,
    ];
    for (const header of cases) expect(await readSession(header, KEY, NOW), String(header)).toBeUndefined();
  });

  it("[AC-SET-07.3] finds the session among other cookies, and ignores a look-alike name", async () => {
    const line = await startSession(7, KEY, NOW);
    expect(await readSession(`theme=dark; ${asHeader(line)}; other=1`, KEY, NOW)).toBe(7);
    expect(await readSession(`x_${asHeader(line)}`, KEY, NOW)).toBeUndefined();
  });

  it("[AC-SET-07.3] with no key configured nobody has a session (fail closed)", async () => {
    const line = await startSession(7, KEY, NOW);
    expect(await readSession(asHeader(line), undefined, NOW)).toBeUndefined();
  });

  it("[AC-SET-07.3] sign out removes the cookie in the browser with the same attributes", () => {
    expect(endSessionCookie).toMatch(/^lt_session=; /);
    for (const attribute of ["Max-Age=0", "HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) expect(endSessionCookie).toContain(attribute);
  });
});

describe("signed values", () => {
  it("[AC-SET-07.3] round-trip, and a changed byte anywhere is refused", async () => {
    const value = await signValue({ hello: "world" }, KEY);
    expect(await verifyValue(value, KEY)).toEqual({ hello: "world" });
    expect(await verifyValue(value, OTHER_KEY)).toBeUndefined();
    for (let i = 0; i < value.length; i += 7) {
      const changed = value.slice(0, i) + (value[i] === "A" ? "B" : "A") + value.slice(i + 1);
      if (changed !== value) expect(await verifyValue(changed, KEY), `byte ${i}`).toBeUndefined();
    }
  });

  it("[AC-SET-07.3] reads one cookie by exact name", () => {
    expect(readCookie("a=1; b=2; c=3", "b")).toBe("2");
    expect(readCookie("ab=1", "b")).toBeUndefined();
    expect(readCookie(null, "b")).toBeUndefined();
    expect(readCookie("b=x=y", "b")).toBe("x=y");
  });
});
