import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { ApiProvider } from "../api/ApiContext";
import type { Api } from "../api/types";
import { createDemoApi } from "../demo/demoApi";
import { GroceryStoreProvider } from "../groceries/GroceryStoreContext";
import { memoryStore } from "../groceries/offlineStore";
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

  it("[AC-SET-07.10] on staging, Sign out ends the session and goes to the login page (even if ending it fails); production and local builds still go to the Access sign-out", async () => {
    const where = async (environment: "production" | "staging" | "local", signOut: Api["signOut"]) => {
      const navigate = vi.fn();
      render(
        <MemoryRouter>
          <ApiProvider api={{ ...createDemoApi(), signOut }}>
            <SettingsPage navigate={navigate} build={buildInfo({ VITE_APP_ENV: environment })} />
          </ApiProvider>
        </MemoryRouter>,
      );
      const link = screen.getByRole("link", { name: "Sign out" });
      await userEvent.click(link);
      await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
      const result = { href: link.getAttribute("href"), went: navigate.mock.calls[0]![0] as string };
      cleanup();
      return result;
    };
    const ended = vi.fn(async () => undefined);
    expect(await where("staging", ended)).toEqual({ href: "/login", went: "/login" });
    expect(ended).toHaveBeenCalledTimes(1); // the app's own session is ended first
    expect(await where("staging", async () => Promise.reject(new Error("offline")))).toEqual({ href: "/login", went: "/login" });
    expect(await where("production", async () => undefined)).toEqual({ href: "/cdn-cgi/access/logout", went: "/cdn-cgi/access/logout" });
    expect(await where("local", async () => undefined)).toEqual({ href: "/cdn-cgi/access/logout", went: "/cdn-cgi/access/logout" });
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
    render(asking({ getMe: async () => ({ role: "user", email: "friend@example.test" }) }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("link", { name: "Open Admin" })).toBeNull();
    cleanup();
    render(asking({ getMe: async () => Promise.reject(new Error("down")) }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("link", { name: "Open Admin" })).toBeNull();
    cleanup();
    render(asking({ getMe: async () => ({ role: "admin", email: "owner@example.test" }) }));
    expect(await screen.findByRole("link", { name: "Open Admin" })).toBeTruthy();
  });

  it("[AC-SET-11.9] the Account section shows the person's own address, with '(owner)' only for an admin, and just 'Signed in.' when it is not known or asking fails", async () => {
    const account = () => screen.getByRole("region", { name: "Account" });
    const asking = (api: Partial<Api>) => (
      <MemoryRouter>
        <ApiProvider api={{ ...createDemoApi(), ...api }}>
          <SettingsPage />
        </ApiProvider>
      </MemoryRouter>
    );
    render(asking({ getMe: async () => ({ role: "user", email: "friend@example.test" }) }));
    await within(account()).findByText("friend@example.test");
    expect(account().textContent).toContain("Signed in as friend@example.test");
    expect(account().textContent).not.toContain("(owner)");
    cleanup();
    render(asking({ getMe: async () => Promise.reject(new Error("down")) }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(within(account()).getByText("Signed in.")).toBeTruthy();
    expect(account().textContent).not.toContain("@");
    cleanup();
    render(asking({ getMe: async () => ({ role: "admin", email: "owner@example.test" }) }));
    await within(account()).findByText("owner@example.test");
    expect(account().textContent).toContain("Signed in as owner@example.test (owner)");
  });

  it("[AC-SET-11.9] a very long address stays in the page: it can break onto the next line instead of pushing the page wider", async () => {
    const long = `${"a".repeat(60)}@${"b".repeat(60)}.example.test`;
    render(
      <MemoryRouter>
        <ApiProvider api={{ ...createDemoApi(), getMe: async () => ({ role: "user", email: long }) }}>
          <SettingsPage />
        </ApiProvider>
      </MemoryRouter>,
    );
    const address = await screen.findByText(long);
    expect(address.className).toContain("break-all");
  });

  it("[AC-SET-11.9] the demo shows a made-up address", async () => {
    render(
      <MemoryRouter>
        <ApiProvider api={createDemoApi()}>
          <SettingsPage />
        </ApiProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("demo@example.com")).toBeTruthy();
  });

  it("[AC-SET-01.3] the theme switch offers light, dark and system, and applies the choice", async () => {
    render(<SettingsPage />);
    const radios = within(screen.getByRole("radiogroup", { name: "Theme" })).getAllByRole("radio").map((r) => r.textContent);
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

  it("[AC-SET-01.4] the time zone can be set and is remembered, and there is no weight unit any more", async () => {
    render(<SettingsPage />);
    expect(screen.queryByLabelText("Weight unit")).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText("Time zone"), "Europe/London");
    expect(loadPreferences()).toMatchObject({ timeZone: "Europe/London" });
    cleanup();
    render(<SettingsPage />);
    expect((screen.getByLabelText("Time zone") as HTMLSelectElement).value).toBe("Europe/London");
  });

  it("[AC-OPS-11.5] About shows the release tag, the commit and the environment", () => {
    render(<SettingsPage build={buildInfo({ VITE_APP_ENV: "production", VITE_RELEASE_TAG: "v2026.11.25.1", VITE_COMMIT: "1543dbb" })} />);
    expect(screen.getByRole("heading", { name: "About" })).toBeTruthy();
    expect(screen.getByText("v2026.11.25.1 · 1543dbb")).toBeTruthy();
    expect(screen.getByText("Production")).toBeTruthy();
  });

  const asUser = (api: Partial<Api> = {}, navigate: (url: string) => void = () => {}, store = memoryStore()) =>
    render(
      <MemoryRouter>
        <GroceryStoreProvider store={store}>
          <ApiProvider api={{ ...createDemoApi({ role: "user", now: () => new Date("2026-12-02T12:00:00Z") }), ...api }}>
            <SettingsPage navigate={navigate} />
          </ApiProvider>
        </GroceryStoreProvider>
      </MemoryRouter>,
    );

  it("[AC-SET-09.1] 'Delete my data' is offered to an ordinary person, and never to an admin, nor while the role is not known or when asking fails", async () => {
    asUser();
    expect(await screen.findByRole("button", { name: "Delete my data" })).toBeTruthy();
    cleanup();
    for (const getMe of [async () => ({ role: "admin" as const, email: "owner@example.test" }), async () => Promise.reject(new Error("down"))]) {
      asUser({ getMe });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.queryByRole("button", { name: "Delete my data" })).toBeNull();
      cleanup();
    }
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    ); // no API at all: nothing is offered
    expect(screen.queryByRole("button", { name: "Delete my data" })).toBeNull();
  });

  it("[AC-SET-09.2][AC-SET-09.7] the confirmation says it is permanent, that backups keep it for a while, links to the privacy note, and waits for the email to be typed", async () => {
    asUser();
    await userEvent.click(await screen.findByRole("button", { name: "Delete my data" }));
    const form = screen.getByRole("form", { name: "Confirm deleting all my data" });
    expect(within(form).getByText(/permanently deletes everything you have saved.*cannot be undone.*stays in backups until the restore window ends/)).toBeTruthy();
    expect(within(form).getByRole("link", { name: "Read the privacy note" }).getAttribute("href")).toBe("/privacy");
    expect(within(form).getByRole("button", { name: "Delete my data permanently" }).hasAttribute("disabled")).toBe(true);
    await userEvent.type(within(form).getByLabelText("Type your Google email to confirm"), "x");
    expect(within(form).getByRole("button", { name: "Delete my data permanently" }).hasAttribute("disabled")).toBe(false);
  });

  it("[AC-SET-09.2][AC-SET-09.9] deleting clears the grocery list kept on this phone, and then goes to the 'Data deleted' page with the date", async () => {
    const store = memoryStore();
    await store.write({ items: [{ id: "11111111-1111-4111-8111-111111111111", name: "Milk", quantity: "", note: "", section: "Dairy and eggs", found: false }], queue: [{ kind: "clear" }] });
    const navigate = vi.fn();
    asUser({}, navigate, store);
    await userEvent.click(await screen.findByRole("button", { name: "Delete my data" }));
    await userEvent.type(screen.getByLabelText("Type your Google email to confirm"), "sample.person@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Delete my data permanently" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/data-deleted?on=2026-12-02"));
    expect(await store.read()).toBeUndefined(); // the saved list and its waiting changes are gone
  });

  it("[AC-SET-09.2] a wrong email says so and deletes nothing; a failure says nothing is lost; the confirmation stays so the person can try again", async () => {
    const navigate = vi.fn();
    const store = memoryStore();
    await store.write({ items: [], queue: [] });
    const deleteMyData = vi.fn<Api["deleteMyData"]>().mockResolvedValueOnce({ status: "confirmation_mismatch" }).mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ status: "cannot_delete_admin" });
    asUser({ deleteMyData }, navigate, store);
    await userEvent.click(await screen.findByRole("button", { name: "Delete my data" }));
    await userEvent.type(screen.getByLabelText("Type your Google email to confirm"), "someone.else@example.test");
    const answers = ["That is not the email of this account. Nothing was deleted.", "Your data could not be deleted. Nothing is lost: try again.", "An admin's data cannot be deleted here."];
    for (const answer of answers) {
      await userEvent.click(screen.getByRole("button", { name: "Delete my data permanently" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(answer));
    }
    expect(navigate).not.toHaveBeenCalled();
    expect(await store.read()).toBeDefined(); // the list on this phone is only cleared once the data is really gone
    await userEvent.click(screen.getByRole("button", { name: "Delete my data" })); // pressing the button again closes it
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("[AC-SET-09.8] in demo mode the flow works on sample data and deletes nothing: nothing is sent anywhere", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const navigate = vi.fn();
    asUser({}, navigate);
    await userEvent.click(await screen.findByRole("button", { name: "Delete my data" }));
    await userEvent.type(screen.getByLabelText("Type your Google email to confirm"), "sample.person@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Delete my data permanently" }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("the Admin entry count (SET-05)", () => {
  it("[AC-SET-05.6] shows how many requests for access are waiting, to an admin only", async () => {
    render(
      <MemoryRouter>
        <ApiProvider api={createDemoApi()}>
          <SettingsPage />
        </ApiProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("1 request for access waiting")).toBeTruthy();
    cleanup();
    const listAccessRequests = vi.fn();
    render(
      <MemoryRouter>
        <ApiProvider api={{ ...createDemoApi(), getMe: async () => ({ role: "user", email: "friend@example.test" }), listAccessRequests }}>
          <SettingsPage />
        </ApiProvider>
      </MemoryRouter>,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(listAccessRequests).not.toHaveBeenCalled();
  });
});

describe("settings kept on the account (SET-08)", () => {
  const open = (saveSettings: Api["saveSettings"]) =>
    render(
      <MemoryRouter>
        <ApiProvider api={{ ...createDemoApi(), saveSettings }}>
          <GroceryStoreProvider store={memoryStore()}>
            <SettingsPage />
          </GroceryStoreProvider>
        </ApiProvider>
      </MemoryRouter>,
    );

  it("[AC-SET-08.9] changing the time zone saves it to the account too, and changing the theme does not", async () => {
    const saveSettings = vi.fn(async () => ({ timeZone: null, menuItems: null }));
    open(saveSettings);
    await userEvent.selectOptions(screen.getByLabelText("Time zone"), "Europe/London");
    expect(saveSettings).toHaveBeenLastCalledWith({ timeZone: "Europe/London" });
    saveSettings.mockClear();
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(saveSettings).not.toHaveBeenCalled();
    expect(loadPreferences()).toMatchObject({ theme: "dark", timeZone: "Europe/London" });
  });

  it("[AC-SET-08.11][AC-PAS-01.9] the menu starts with Giving, Groceries and Car, and swapping one for Passes saves the three in the menu to the account", async () => {
    const saveSettings = vi.fn(async () => ({ timeZone: null, menuItems: null }));
    open(saveSettings);
    const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(`^${name}`) }) as HTMLInputElement;
    expect(["Giving", "Groceries", "Car"].map((n) => box(n).checked)).toEqual([true, true, true]);
    expect(["Homework", "Passes"].map((n) => box(n).checked)).toEqual([false, false]);
    // With three ticked, the others cannot be ticked until one is unticked.
    expect(box("Passes").disabled).toBe(true);
    await userEvent.click(box("Groceries"));
    expect(saveSettings).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("Pick 1 more");
    await userEvent.click(box("Passes"));
    expect(saveSettings).toHaveBeenLastCalledWith({ menuItems: ["giving", "car", "passes"] });
    expect(loadPreferences().menuItems).toEqual(["giving", "car", "passes"]);
    expect(screen.queryByRole("status")).toBeNull();
    expect(box("Groceries").checked).toBe(false);
  });

  it("[AC-SET-08.11] says it is saved on this device only when the menu choice could not reach the account, and keeps the choice", async () => {
    open(async () => Promise.reject(new Error("down")));
    await userEvent.click(screen.getByRole("checkbox", { name: /^Car/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /^Homework/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("saved on this device");
    expect(loadPreferences().menuItems).toEqual(["giving", "groceries", "homework"]);
  });

  it("[AC-SET-08.9] says it is saved on this device only when the account could not be reached, and does not undo the choice", async () => {
    open(async () => Promise.reject(new Error("down")));
    await userEvent.selectOptions(screen.getByLabelText("Time zone"), "Europe/London");
    expect((await screen.findByRole("alert")).textContent).toContain("saved on this device, but it could not be saved to your account");
    expect(loadPreferences().timeZone).toBe("Europe/London");
  });

  it("[AC-SET-08.9] the 'saved on this device only' note goes away when the next change reaches the account", async () => {
    let calls = 0;
    const saveSettings = vi.fn(async () => {
      if (++calls === 1) throw new Error("down");
      return { timeZone: null, menuItems: null };
    });
    open(saveSettings);
    await userEvent.selectOptions(screen.getByLabelText("Time zone"), "Europe/London");
    expect(await screen.findByRole("alert")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Time zone"), "Asia/Tokyo");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(saveSettings).toHaveBeenCalledTimes(2);
  });
});
