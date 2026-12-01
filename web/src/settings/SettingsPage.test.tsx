import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { ApiProvider } from "../api/ApiContext";
import type { Api } from "../api/types";
import { createDemoApi } from "../demo/demoApi";
import { SettingsPage } from "./SettingsPage";
import { loadPreferences } from "./preferences";
import { buildInfo } from "../version";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});
afterEach(cleanup);

describe("settings", () => {
  it("[AC-SET-01.1] sign out goes to the Cloudflare Access logout endpoint on the same host", () => {
    render(<SettingsPage />);
    const link = screen.getByRole("link", { name: "Sign out" });
    expect(link.getAttribute("href")).toBe("/cdn-cgi/access/logout");
  });

  it("[AC-SET-07.3] sign out ends the sign-in session first, then goes to the Cloudflare Access sign-out, and still goes there if ending the session fails", async () => {
    const order: string[] = [];
    const navigate = vi.fn((url: string) => order.push(`go ${url}`));
    const render1 = (signOut: Api["signOut"]) =>
      render(
        <MemoryRouter>
          <ApiProvider api={{ ...createDemoApi(), signOut }}>
            <SettingsPage navigate={navigate} />
          </ApiProvider>
        </MemoryRouter>,
      );
    render1(async () => void order.push("end session"));
    await userEvent.click(screen.getByRole("link", { name: "Sign out" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(order).toEqual(["end session", "go /cdn-cgi/access/logout"]);
    cleanup();
    navigate.mockClear();
    render1(async () => Promise.reject(new Error("offline")));
    await userEvent.click(screen.getByRole("link", { name: "Sign out" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/cdn-cgi/access/logout"));
  });

  it("[AC-SET-01.1] in demo mode settings never touches the network, so it works there (the Admin check goes to the demo API)", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <MemoryRouter>
        <ApiProvider api={createDemoApi()}>
          <SettingsPage />
        </ApiProvider>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    await screen.findByRole("link", { name: "Open Admin" }); // the demo is an admin, so the entry shows
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("[AC-SET-08.1] the Admin entry is shown only to an admin, and nothing is shown while that is not known or when asking fails", async () => {
    const asking = (api: Partial<Api>) => (
      <MemoryRouter>
        <ApiProvider api={{ ...createDemoApi(), ...api }}>
          <SettingsPage />
        </ApiProvider>
      </MemoryRouter>
    );
    render(asking({ getMe: async () => ({ role: "user" }) }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("link", { name: "Open Admin" })).toBeNull();
    cleanup();
    render(asking({ getMe: async () => Promise.reject(new Error("down")) }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("link", { name: "Open Admin" })).toBeNull();
    cleanup();
    render(asking({ getMe: async () => ({ role: "admin" }) }));
    expect(await screen.findByRole("link", { name: "Open Admin" })).toBeTruthy();
  });

  it("[AC-SET-01.3] the theme switch offers light, dark and system, and applies the choice", async () => {
    render(<SettingsPage />);
    const radios = screen.getAllByRole("radio").map((r) => r.textContent);
    expect(radios).toEqual(["Light", "Dark", "System"]);
    expect(screen.getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await userEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    await userEvent.click(screen.getByRole("radio", { name: "System" }));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("[AC-SET-01.3] the chosen theme is remembered on the next visit", async () => {
    render(<SettingsPage />);
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    cleanup();
    render(<SettingsPage />);
    expect(screen.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true");
  });

  it("[AC-SET-01.4] the time zone and weight unit can be set and are remembered", async () => {
    render(<SettingsPage />);
    expect((screen.getByLabelText("Weight unit") as HTMLSelectElement).value).toBe("lb");
    await userEvent.selectOptions(screen.getByLabelText("Weight unit"), "kg");
    await userEvent.selectOptions(screen.getByLabelText("Time zone"), "Europe/London");
    expect(loadPreferences()).toMatchObject({ weightUnit: "kg", timeZone: "Europe/London" });
    cleanup();
    render(<SettingsPage />);
    expect((screen.getByLabelText("Weight unit") as HTMLSelectElement).value).toBe("kg");
    expect((screen.getByLabelText("Time zone") as HTMLSelectElement).value).toBe("Europe/London");
  });

  it("[AC-OPS-11.5] About shows the release tag, the commit and the environment", () => {
    render(<SettingsPage build={buildInfo({ VITE_APP_ENV: "production", VITE_RELEASE_TAG: "v2026.11.25.1", VITE_COMMIT: "1543dbb" })} />);
    expect(screen.getByRole("heading", { name: "About" })).toBeTruthy();
    expect(screen.getByText("v2026.11.25.1 · 1543dbb")).toBeTruthy();
    expect(screen.getByText("Production")).toBeTruthy();
  });
});
