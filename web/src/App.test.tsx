import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { ApiProvider } from "./api/ApiContext";
import { createDemoApi } from "./demo/demoApi";

// jsdom has no layout, so a fake matchMedia stands in for the browser width.
function setWidth(width: number) {
  window.matchMedia = ((query: string) => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
    return {
      matches: width >= min,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}

// The main address asks whether anyone is signed in before it shows the app (SET-10), so the demo API answers "yes" and the page is waited for.
async function open(width: number, path = "/") {
  setWidth(width);
  render(
    <ApiProvider api={createDemoApi()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ApiProvider>,
  );
  return screen.findByRole("navigation", { name: "Main" });
}

const labels = (nav: HTMLElement) => within(nav).getAllByRole("link").map((l) => l.textContent);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("app shell navigation", () => {
  it("[AC-FND-01.2] the home page shows the app name", async () => {
    await open(1280);
    expect(screen.getByRole("heading", { name: "Life Tracker" })).toBeTruthy();
  });

  it("[AC-FND-04.1] below 640 px navigation is a bottom tab bar with Settings inside More", async () => {
    const nav = await open(360);
    expect(nav.dataset.nav).toBe("tabs");
    expect(labels(nav)).toEqual(["Home", "Giving", "Groceries", "Car", "More"]);
    await userEvent.click(within(nav).getByRole("link", { name: "More" }));
    expect(screen.getByRole("heading", { name: "More" })).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "More" }).getAttribute("aria-current")).toBe("page");
  });

  it("[AC-HWK-01.1] Homework is reached from More on a phone, and keeps More highlighted", async () => {
    const nav = await open(360);
    await userEvent.click(within(nav).getByRole("link", { name: "More" }));
    await userEvent.click(screen.getByRole("link", { name: "Homework" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Homework" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "More" }).getAttribute("aria-current")).toBe("page");
  });

  it("[AC-FND-04.2] from 640 to 1023 px navigation is a left icon rail", async () => {
    for (const width of [640, 768, 1023]) {
      const nav = await open(width);
      expect(nav.dataset.nav).toBe("rail");
      expect(labels(nav)).toEqual(["Home", "Giving", "Groceries", "Car", "More"]);
      cleanup();
    }
  });

  it("[AC-FND-04.3] at 1024 px and wider navigation is a left sidebar with More", async () => {
    for (const width of [1024, 1280]) {
      const nav = await open(width);
      expect(nav.dataset.nav).toBe("sidebar");
      expect(labels(nav)).toEqual(["Home", "Giving", "Groceries", "Car", "More"]);
      cleanup();
    }
    const nav = await open(1280);
    await userEvent.click(within(nav).getByRole("link", { name: "Groceries" }));
    expect(screen.getByRole("heading", { name: "Groceries" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Groceries" }).getAttribute("aria-current")).toBe("page");
  });

  it("[AC-FND-04.3] there is no Money destination at any width", async () => {
    for (const width of [360, 768, 1280]) {
      const nav = await open(width);
      expect(labels(nav)).not.toContain("Money");
      cleanup();
    }
  });

  it("[AC-GRO-01.9] Groceries has its own tab that opens the list, and More stays unhighlighted there", async () => {
    const nav = await open(360);
    await userEvent.click(within(nav).getByRole("link", { name: "Groceries" }));
    expect(screen.getByRole("heading", { name: "Groceries" })).toBeTruthy();
    expect(labels(nav)).toEqual(["Home", "Giving", "Groceries", "Car", "More"]);
    expect(within(nav).getByRole("link", { name: "Groceries" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "More" }).getAttribute("aria-current")).toBeNull();
  });

  it("[AC-FND-04.1][AC-FND-04.3] the menu has the same five entries at every width, and More opens its page with Homework and Settings", async () => {
    for (const width of [360, 768, 1280]) {
      const nav = await open(width);
      expect(labels(nav), `${width}px`).toEqual(["Home", "Giving", "Groceries", "Car", "More"]);
      await userEvent.click(within(nav).getByRole("link", { name: "More" }));
      expect(screen.getByRole("heading", { name: "More" })).toBeTruthy();
      for (const entry of ["Homework", "Settings"]) expect(screen.getByRole("link", { name: new RegExp(`^${entry}`) }), `${width}px ${entry}`).toBeTruthy();
      cleanup();
    }
  });

  it("[AC-FND-04.1] on desktop the More address opens the More page, not Settings", async () => {
    await open(1280, "/more");
    expect(screen.getByRole("heading", { name: "More" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Settings" })).toBeNull();
  });

  it("[AC-OPS-11.9] a local test build shows the environment strip above the navigation on every page", async () => {
    await open(1280);
    expect(screen.getByRole("complementary", { name: "Environment" }).getAttribute("data-environment")).toBe("local");
  });

  it("[AC-OPS-13.2] the pages that draw a chart load their code when opened and then show the page", async () => {
    setWidth(1280);
    for (const [path, heading] of [["/car/stats", "Mileage stats"]] as const) {
      const { unmount } = render(
        <ApiProvider api={createDemoApi()}>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </ApiProvider>,
      );
      expect(await screen.findByRole("heading", { name: heading })).toBeTruthy();
      unmount();
    }
  });

  it("[AC-SET-08.11] a person's own menu shows at every width, with the item they left out on the More page", async () => {
    localStorage.setItem("life-tracker.preferences", JSON.stringify({ theme: "system", timeZone: "UTC", menuItems: ["giving", "car", "homework"] }));
    for (const width of [360, 768, 1280]) {
      const nav = await open(width);
      expect(labels(nav), `${width}px`).toEqual(["Home", "Giving", "Car", "Homework", "More"]);
      await userEvent.click(within(nav).getByRole("link", { name: "More" }));
      expect(screen.getByRole("link", { name: /^Groceries/ }), `${width}px`).toBeTruthy();
      expect(within(screen.getByRole("main")).queryByRole("link", { name: /^Homework/ }), `${width}px`).toBeNull(); // Homework is in the menu now, so the More page does not repeat it
      await userEvent.click(screen.getByRole("link", { name: /^Groceries/ }));
      expect(within(nav).getByRole("link", { name: "More" }).getAttribute("aria-current")).toBe("page");
      cleanup();
    }
  });

  it("[AC-SET-08.11] changing the menu in Settings changes it at once, without reloading", async () => {
    const nav = await open(360, "/settings");
    expect(labels(nav)).toEqual(["Home", "Giving", "Groceries", "Car", "More"]);
    await userEvent.click(screen.getByRole("checkbox", { name: /^Giving/ }));
    expect(labels(nav)).toEqual(["Home", "Giving", "Groceries", "Car", "More"]); // two are left, so the menu stays as it was until a third is picked
    await userEvent.click(screen.getByRole("checkbox", { name: /^Passes/ }));
    expect(labels(nav)).toEqual(["Home", "Groceries", "Car", "Passes", "More"]);
  });
});
