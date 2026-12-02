import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./client";

afterEach(() => vi.unstubAllGlobals());

const answer = (status: number) => (async () => Response.json({ error: "unauthorized" }, { status })) as unknown as typeof fetch;

describe("a signed-out answer (SET-07)", () => {
  it("[AC-SET-07.5] a 401 tells the app the person is signed out, once per request, and the request still fails with it", async () => {
    const onSignedOut = vi.fn();
    const api = createClient(answer(401), { onSignedOut, retryDelayMs: 0 });
    await expect(api.listGifts()).rejects.toMatchObject({ status: 401 });
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it("[AC-SET-07.5] other answers (403, 404, 500) do not sign anyone out", async () => {
    const onSignedOut = vi.fn();
    for (const status of [403, 404, 500]) await createClient(answer(status), { onSignedOut, retryDelayMs: 0 }).listGifts().catch(() => undefined);
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it("[AC-SET-07.5] by default a 401 sends the browser to the login page, but never from the login, no-access, data-deleted or privacy pages", async () => {
    const assign = vi.fn();
    for (const [path, expected] of [["/health", 1], ["/login", 0], ["/no-access", 0], ["/data-deleted", 0], ["/privacy", 0]] as const) {
      assign.mockClear();
      vi.stubGlobal("window", { location: { pathname: path, assign } });
      await createClient(answer(401), { retryDelayMs: 0 }).listGifts().catch(() => undefined);
      expect(assign, path).toHaveBeenCalledTimes(expected);
      if (expected) expect(assign).toHaveBeenCalledWith("/login");
    }
  });
});

describe("signing out (SET-07)", () => {
  it("[AC-SET-07.3] sends a POST to the sign-out address with the custom header, so another site cannot do it for the person", async () => {
    const sent: { url: string; method?: string; guard: string | null }[] = [];
    const fetchSpy = (async (url: string, init?: RequestInit) => {
      sent.push({ url, method: init?.method, guard: new Headers(init?.headers).get(REQUEST_GUARD_HEADER) });
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    await createClient(fetchSpy).signOut();
    expect(sent).toEqual([{ url: "/api/auth/signout", method: "POST", guard: REQUEST_GUARD_VALUE }]);
  });
});

describe("asking whether anyone is signed in (SET-10)", () => {
  it("[AC-SET-10.4] a 401 is a plain 'no' that does not send the browser to the login page, and a 200 is a 'yes'", async () => {
    const onSignedOut = vi.fn();
    expect(await createClient(answer(401), { onSignedOut, retryDelayMs: 0 }).checkSignedIn()).toBe(false);
    expect(onSignedOut).not.toHaveBeenCalled();
    const ok = (async () => Response.json({ role: "user" })) as unknown as typeof fetch;
    expect(await createClient(ok, { onSignedOut, retryDelayMs: 0 }).checkSignedIn()).toBe(true);
  });

  it("[AC-SET-10.4] any other answer is an error, not a 'no', so a server problem is not shown as being signed out", async () => {
    await expect(createClient(answer(500), { onSignedOut: vi.fn(), retryDelayMs: 0 }).checkSignedIn()).rejects.toMatchObject({ status: 500 });
  });
});
