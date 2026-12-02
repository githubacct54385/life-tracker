import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { LoginPage } from "./LoginPage";
import { NoAccessPage } from "./NoAccessPage";
import { DataDeletedPage } from "./DataDeletedPage";
import { PrivacyPage } from "./PrivacyPage";
import privacyNote from "../../../../docs/privacy.md?raw";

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
  it("[AC-SET-10.2][AC-SET-07.1][AC-SET-11.1] has two ways forward, Google and Microsoft, which go to their sign-in addresses, one way back, and says access is by invitation", () => {
    at("/login");
    expect(screen.getByRole("heading", { name: "Sign in to your account" })).toBeTruthy();
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Sign in with Google", "Sign in with Microsoft", "Back to the homepage"]); // two ways forward, and one way back
    expect(links[0]!.getAttribute("href")).toBe("/api/auth/google/start");
    expect(links[1]!.getAttribute("href")).toBe("/api/auth/microsoft/start");
    expect(links[2]!.getAttribute("href")).toBe("/");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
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

describe("the data-deleted page (SET-09)", () => {
  const deleted = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <DataDeletedPage />
      </MemoryRouter>,
    );

  it("[AC-SET-09.2] says when the data was deleted, that it cannot be undone and that the person is signed out, and offers the login page and the privacy note", () => {
    deleted("/data-deleted?on=2026-12-02");
    expect(screen.getByRole("heading", { name: "Data deleted" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your data was deleted on Dec 2, 2026. This cannot be undone.");
    expect(screen.getByText(/You are signed out\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to the login page" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "Read the privacy note" }).getAttribute("href")).toBe("/privacy");
    expect(document.title).toBe("Data deleted · Life Tracker");
  });

  it("[AC-SET-09.2] a missing or odd date is left out rather than shown wrong, and the page makes no call to the API", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    for (const query of ["", "?on=yesterday", "?on=2026-13-45", "?on=2026-12-02%3Cb%3E"]) {
      deleted(`/data-deleted${query}`);
      expect(screen.getByRole("status").textContent, query).toBe("Your data was deleted. This cannot be undone.");
      cleanup();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[AC-SET-09.2] /data-deleted opens outside the app, with no navigation bar", () => {
    render(
      <MemoryRouter initialEntries={["/data-deleted?on=2026-12-02"]}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Data deleted" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});

describe("the privacy page (SET-09)", () => {
  it("[AC-SET-09.7] says deleted data stays in backups until the restore window passes, and opens outside the app with no call to the API", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <MemoryRouter initialEntries={["/privacy"]}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Privacy" })).toBeTruthy();
    expect(screen.getByText("Deleted data can remain in those backups until the window passes.")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.title).toBe("Privacy · Life Tracker");
  });

  it("[AC-SET-09.7] the page and docs/privacy.md say the same thing: every key sentence is in both", () => {
    render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>,
    );
    const page = document.body.textContent!.replace(/\s+/g, " ");
    const note = privacyNote.replace(/\*\*/g, "").replace(/\s+/g, " ");
    for (const sentence of [
      "Deleted data can remain in those backups until the window passes.",
      "An admin cannot open anyone's health, mileage, giving or documents through the app.",
      "The app stores no password (Google or Microsoft handles sign-in)",
      "You see your own data and nobody else's.",
      "It holds no health data and no email",
      "Ask the person who invited you. They can delete your data from the Admin page.",
    ]) {
      expect(note, sentence).toContain(sentence);
      expect(page.replace(/[\u2018\u2019]/g, "'"), sentence).toContain(sentence);
    }
  });
});
