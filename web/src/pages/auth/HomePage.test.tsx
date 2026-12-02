import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiProvider } from "../../api/ApiContext";
import type { Api } from "../../api/types";
import { createDemoApi } from "../../demo/demoApi";
import { App } from "../../App";
import { HomePage } from "./HomePage";

// jsdom has no layout, so a fake matchMedia stands in for a wide screen (the app frame reads it while the sign-in check is under way).
beforeEach(() => {
  window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function atRoot(overrides: Partial<Api>, path = "/") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ApiProvider api={{ ...createDemoApi(), ...overrides }}>
        <App />
      </ApiProvider>
    </MemoryRouter>,
  );
}

describe("the public homepage (SET-10)", () => {
  it("[AC-SET-10.1] says what the app is and offers the demo, sign-in and a request for access, and shows no data", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Life Tracker" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Try the demo" }).getAttribute("href")).toBe("/demo");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "Request access" }).getAttribute("href")).toBe("/request-access");
    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(document.title).toBe("Life Tracker");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[AC-SET-10.4] shows the homepage at the main address to someone who is not signed in, without the app's navigation", async () => {
    atRoot({ checkSignedIn: async () => false });
    expect(await screen.findByRole("link", { name: "Try the demo" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("[AC-SET-10.4] sends a visitor who opens an app page, even one with no data of its own, to the login page", async () => {
    atRoot({ checkSignedIn: async () => false }, "/car");
    expect(await screen.findByRole("heading", { name: "Sign in to your account" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("[AC-SET-10.4] shows the app's home screen at the main address to a signed-in person", async () => {
    atRoot({ checkSignedIn: async () => true });
    expect(await screen.findAllByRole("navigation")).not.toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Try the demo" })).toBeNull();
  });

  it("[AC-SET-08.9] a signed-in person's saved settings are fetched once and replace this device's, and a visitor's are never fetched", async () => {
    localStorage.clear();
    const getSettings = vi.fn(async () => ({ timeZone: "Europe/London", weightUnit: "kg" as const }));
    atRoot({ checkSignedIn: async () => true, getSettings });
    await screen.findAllByRole("navigation");
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem("life-tracker.preferences") ?? "{}")).toMatchObject({ timeZone: "Europe/London", weightUnit: "kg" }));
    expect(getSettings).toHaveBeenCalledTimes(1);
    cleanup();
    const visitorSettings = vi.fn();
    atRoot({ checkSignedIn: async () => false, getSettings: visitorSettings });
    await screen.findByRole("link", { name: "Try the demo" });
    expect(visitorSettings).not.toHaveBeenCalled();
    localStorage.clear();
  });

  it("[AC-SET-08.9] when the saved-settings request fails, the app still opens with this device's own values and shows no error", async () => {
    localStorage.setItem("life-tracker.preferences", JSON.stringify({ theme: "system", timeZone: "America/Chicago", weightUnit: "kg" }));
    const getSettings = vi.fn(async () => Promise.reject(new Error("down")));
    atRoot({ checkSignedIn: async () => true, getSettings });
    await screen.findAllByRole("navigation");
    await vi.waitFor(() => expect(getSettings).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(JSON.parse(localStorage.getItem("life-tracker.preferences") ?? "{}")).toMatchObject({ timeZone: "America/Chicago", weightUnit: "kg" });
    expect(screen.queryByRole("alert")).toBeNull();
    localStorage.clear();
  });

  it("[AC-SET-10.4] shows the app, not the homepage, when the check itself fails, so a server problem is not mistaken for being signed out", async () => {
    atRoot({ checkSignedIn: async () => Promise.reject(new Error("down")) });
    expect(await screen.findAllByRole("navigation")).not.toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Try the demo" })).toBeNull();
  });
});
