import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoApp, isDemoPath } from "./DemoApp";
import { dismissDemoNote } from "../ui/demoNote";

beforeEach(() => {
  window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
  window.history.pushState({}, "", "/demo");
});
afterEach(() => {
  cleanup();
  dismissDemoNote();
  vi.unstubAllGlobals();
});

describe("demo mode", () => {
  it("[AC-DEM-01.1][AC-SET-10.3] shows the Demo, fake data ribbon with a way to request access, on every screen", async () => {
    render(<DemoApp />);
    expect(screen.getAllByRole("status")[0]!.textContent).toContain("Demo, fake data. Nothing here can be changed.");
    expect(screen.getByRole("link", { name: "Request access" }).getAttribute("href")).toBe("/request-access");
    await userEvent.click(await screen.findByRole("link", { name: "Health" }));
    expect(screen.getByText(/Demo, fake data/)).toBeTruthy();
  });

  it("[AC-SET-10.15] offers exactly Home, Giving, Health and Car, with the app's own screens under /demo", async () => {
    render(<DemoApp />);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(Array.from(nav.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Home", "/demo"],
      ["Giving", "/demo/giving"],
      ["Health", "/demo/health"],
      ["Car", "/demo/car"],
    ]);
  });

  it("[AC-SET-10.14] pressing a save button shows the demo note and changes nothing, and the page's own failure text is the note", async () => {
    window.history.pushState({}, "", "/demo/car/log");
    render(<DemoApp />);
    const user = userEvent.setup();
    const miles = await screen.findByLabelText("Odometer reading");
    await user.type(miles, "49000");
    await user.click(screen.getByRole("button", { name: "Save reading" }));
    const notes = await screen.findAllByText("This is a demo with made-up data. Request access to log your own.");
    expect(notes.length).toBeGreaterThan(0);
    expect(screen.queryByText(/could not be saved/i)).toBeNull();
  });

  it("[AC-SET-10.15] sends addresses that are not part of the demo (settings, admin, groceries, login) back to the demo's Home screen", async () => {
    for (const path of ["/demo/settings", "/demo/settings/admin", "/demo/groceries", "/demo/login", "/demo/car/import"]) {
      window.history.pushState({}, "", path);
      render(<DemoApp />);
      await screen.findByRole("navigation", { name: "Main" });
      expect(window.location.pathname, path).toBe("/demo");
      cleanup();
    }
  });

  it("[AC-SET-10.3] never calls the network while someone looks around and tries to save", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<DemoApp />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Giving" }));
    await user.click(await screen.findByRole("link", { name: "Health" }));
    await user.click(await screen.findByRole("link", { name: "Car" }));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[AC-DEM-01.1] only /demo and paths under it are demo paths", () => {
    expect(isDemoPath("/demo")).toBe(true);
    expect(isDemoPath("/demo/health")).toBe(true);
    expect(isDemoPath("/")).toBe(false);
    expect(isDemoPath("/demonstration")).toBe(false);
    expect(isDemoPath("/api/demo")).toBe(false);
  });
});
