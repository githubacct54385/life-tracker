import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { LoginPage } from "./LoginPage";
import { NoAccessPage } from "./NoAccessPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <LoginPage />
    </MemoryRouter>,
  );

describe("the login page (SET-07)", () => {
  it("[AC-SET-10.2][AC-SET-07.1] has one way forward, 'Sign in with Google', which goes to the sign-in address, and says access is by invitation", () => {
    at("/login");
    expect(screen.getByRole("heading", { name: "Sign in to your account" })).toBeTruthy();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]!.textContent).toBe("Sign in with Google");
    expect(links[0]!.getAttribute("href")).toBe("/api/auth/google/start");
    expect(screen.getByText("Access is by invitation only.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.title).toBe("Sign in · Life Tracker");
  });

  it("[AC-SET-07.1] says sign-in is not available, in plain words, when it is sent back with ?unavailable=1, and still offers the button", () => {
    at("/login?unavailable=1");
    expect(screen.getByRole("alert").textContent).toBe("Sign-in is not available right now. Try again in a few minutes.");
    expect(screen.getByRole("link", { name: "Sign in with Google" })).toBeTruthy();
  });

  it("[AC-SET-10.1] shows no data and calls no API: no navigation, no numbers, nothing about what the app holds", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    at("/login");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(document.body.textContent).not.toMatch(/miles|weight|giving|workout|odometer|maintenance/i);
  });
});

describe("the no-access page (SET-07)", () => {
  it("[AC-SET-07.2] says this Google account has no access, how to get it, and offers another account, without saying why it was refused", () => {
    render(
      <MemoryRouter initialEntries={["/no-access"]}>
        <NoAccessPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "No access" })).toBeTruthy();
    expect(screen.getByText("This Google account does not have access to Life Tracker.")).toBeTruthy();
    expect(screen.getByText(/Access is by invitation\. If you were invited/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Try another account" }).getAttribute("href")).toBe("/api/auth/google/start");
    expect(document.body.textContent).not.toMatch(/expired|removed|not invited|unknown|no account|@/i);
    expect(document.title).toBe("No access · Life Tracker");
  });

  it("[AC-SET-07.2] makes no call to the API", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <MemoryRouter>
        <NoAccessPage />
      </MemoryRouter>,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("the pages are routes of their own (SET-07)", () => {
  it("[AC-SET-07.2] /login and /no-access open outside the app, with no navigation bar and no call to the API", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    for (const [path, heading] of [["/login", "Sign in to your account"], ["/no-access", "No access"]] as const) {
      render(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      );
      expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
      expect(screen.queryByRole("navigation")).toBeNull();
      cleanup();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
