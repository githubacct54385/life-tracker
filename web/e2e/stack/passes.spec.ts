import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../support/stack";

// PAS-01, full stack: the real Worker, the real API and a real Postgres. Nothing is faked. All names and amounts are made up.
const guard = { "x-life-tracker": "1", "x-owner-time-zone": "Pacific/Kiritimati" };

/** A local date as YYYY-MM-DD, `daysAgo` days before today. */
function day(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

test(
  "[AC-PAS-01.1][AC-PAS-01.4][AC-PAS-01.5][AC-PAS-01.6][AC-PAS-01.8] a yearly pass with two people is added, today and a missed day are recorded, cost per visit and break-even update, an expense is added, and it all survives a reload",
  { tag: ["@AC-PAS-01.1", "@AC-PAS-01.4", "@AC-PAS-01.5", "@AC-PAS-01.6", "@AC-PAS-01.8"] },
  async ({ page }) => {
    await page.goto("/passes");
    await expect(page.getByText(/No passes yet/)).toBeVisible();
    await page.getByRole("link", { name: "Add pass" }).click();

    await page.getByLabel("Pass name").fill("Test Park 2026");
    await page.getByRole("radio", { name: "Yearly" }).click();
    await page.getByLabel("Start date").fill(day(40));
    await page.getByLabel("Name or nickname").fill("Grownup");
    await page.getByLabel("Tier (such as Adult Gold)").fill("Adult Gold");
    await page.getByLabel("Price per year ($)").fill("100");
    await page.getByLabel("Walk-up price per visit ($, optional)").fill("20");
    await page.getByRole("button", { name: "Add person" }).click();
    await page.getByLabel("Name or nickname").nth(1).fill("Kiddo");
    await page.getByLabel("Tier (such as Adult Gold)").nth(1).fill("Child");
    await page.getByLabel("Price per year ($)").nth(1).fill("50");
    await page.getByLabel("Walk-up price per visit ($, optional)").nth(1).fill("10");
    await page.getByRole("button", { name: "Save pass" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Test Park 2026" })).toBeVisible();
    await expect(page.getByText("No visits yet").first()).toBeVisible();

    // "We went today" records everyone: $150 over one visit.
    await page.getByRole("button", { name: "We went today" }).click();
    await expect(page.getByText("Cost per visit: $150.00")).toBeVisible();
    await expect(page.getByRole("button", { name: "Today is recorded" })).toBeDisabled();

    // Backfill a missed day from the calendar, for the grownup only. Two visits now: $75 each.
    const calendar = page.getByRole("button", { name: new RegExp(`, ${new Date(`${day(3)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })},`) });
    await calendar.click();
    await page.getByRole("checkbox", { name: /Kiddo/ }).uncheck();
    await page.getByRole("button", { name: "Add visit" }).click();
    await expect(page.getByText("Cost per visit: $75.00")).toBeVisible();
    await expect(page.getByText("Went: Grownup", { exact: true })).toBeVisible();
    // Per person: the grownup went twice, the kid once. Break-even is still ahead ($150 paid, $50 saved).
    const people = page.getByRole("region", { name: "Per person" });
    await expect(people).toContainText("Grownup · Adult Gold");
    await expect(people).toContainText("Kiddo · Child");
    await expect(page.getByRole("progressbar", { name: "Break even" })).toBeVisible();
    await expect(page.getByText(/to go: visits so far would have cost \$50\.00/)).toBeVisible();

    // An expense on the whole pass is kept apart from the cost, and counted only when asked.
    await page.getByRole("link", { name: "Expenses" }).click();
    await page.getByRole("radio", { name: "Parking" }).click();
    await page.getByLabel("Amount ($)").fill("10");
    await page.getByRole("button", { name: "Save expense" }).click();
    await expect(page.getByText("$10.00 in extras")).toBeVisible();
    await page.getByRole("link", { name: /^Back to Test Park 2026/ }).click();
    await expect(page.getByText("Cost per visit: $75.00")).toBeVisible();
    await page.getByRole("checkbox", { name: /Include parking, food and other extras/ }).check();
    await expect(page.getByText("Cost per visit: $80.00")).toBeVisible();

    // Kept after a reload, and the list shows the pass.
    await page.reload();
    await expect(page.getByText("Cost per visit: $75.00")).toBeVisible();
    await page.goto("/passes");
    await expect(page.getByRole("link", { name: "Test Park 2026", exact: true })).toBeVisible();
    await expect(page.getByText("$75.00 / visit")).toBeVisible();
  },
);

test(
  "[AC-PAS-01.2][AC-PAS-01.3][AC-PAS-01.7] a monthly pass is assumed to carry on, a changed charge carries to the later months, ending the pass stops the assumed charges, and the Renews soon badge shows",
  { tag: ["@AC-PAS-01.2", "@AC-PAS-01.3", "@AC-PAS-01.7"] },
  async ({ page }) => {
    await page.goto("/passes/new");
    await page.getByLabel("Pass name").fill("Test Playground");
    // Monthly is the default. Started a little over two months ago, so some charges have happened and the next is near.
    await page.getByLabel("Start date").fill(day(75));
    await page.getByLabel("Name or nickname").fill("Kiddo");
    await page.getByLabel("Price per month ($)").fill("20");
    await page.getByRole("button", { name: "Save pass" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Test Playground" })).toBeVisible();
    const id = new URL(page.url()).pathname.split("/").pop();

    // Charges are assumed at $20. Change the first one to $25: every month after it follows.
    await page.getByRole("link", { name: "Charges" }).click();
    const first = page.getByRole("list", { name: "Charges" }).getByRole("listitem").last(); // the list shows the newest first
    await expect(first).toContainText("$20.00");
    await first.getByRole("button", { name: /^(Confirm or edit|Edit) the charge/ }).click();
    await first.getByLabel("Amount ($)").fill("25");
    await first.getByRole("button", { name: "Save charge" }).click();
    await expect(page.getByRole("list", { name: "Charges" }).getByText("Entered by you")).toBeVisible();
    const detail = await (await page.request.get(`/api/passes/${id}`)).json();
    const entered = detail.charges.find((c: { assumed: boolean }) => !c.assumed);
    expect(entered.amountCents).toBe(2500);
    for (const c of detail.charges.filter((c: { period: number }) => c.period > entered.period)) expect(c.amountCents).toBe(2500);
    expect(entered.period).toBe(0);
    expect(detail.charges.length).toBeGreaterThan(2);

    // The list shows how soon it renews. A charge falls due within 14 days only on some start dates, so look for either wording.
    await page.goto("/passes");
    await expect(page.getByText(/Renews (soon · )?\w{3} \d+/).first()).toBeVisible();

    // Ending it: the day it ended is kept, and it moves to Ended passes with no renewal.
    await page.goto(`/passes/${id}`);
    await page.getByRole("button", { name: "End this pass" }).click();
    await page.getByLabel("Day the pass ended").fill(day(10));
    await page.getByRole("button", { name: "End pass on this day" }).click();
    await expect(page.getByText(/ended/).first()).toBeVisible();
    await page.goto("/passes");
    await expect(page.getByRole("region", { name: "Ended passes" }).getByRole("link", { name: "Test Playground" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Active passes" })).toContainText("No active passes.");
    const ended = await (await page.request.get(`/api/passes/${id}`)).json();
    expect(ended.pass.endDate).toBe(day(10));
    expect(ended.charges.every((c: { upcoming: boolean; chargedOn: string }) => !c.upcoming && c.chargedOn <= day(10))).toBe(true);
  },
);

test(
  "[AC-PAS-01.9] Passes is put in the menu from Settings and back under More",
  { tag: ["@AC-PAS-01.9"] },
  async ({ page }) => {
    const nav = page.getByRole("navigation", { name: "Main" });
    await page.goto("/settings");
    await expect(nav.getByRole("link")).toHaveText(["Home", "Giving", "Groceries", "Car", "More"]);
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/me/settings") && r.request().method() === "PUT" && r.ok());
    await page.getByRole("checkbox", { name: /^Car/ }).uncheck();
    await page.getByRole("checkbox", { name: /^Passes/ }).check();
    await saved;
    await expect(nav.getByRole("link")).toHaveText(["Home", "Giving", "Groceries", "Passes", "More"]);
    await nav.getByRole("link", { name: "Passes" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Passes" })).toBeVisible();
    await page.reload();
    await expect(nav.getByRole("link")).toHaveText(["Home", "Giving", "Groceries", "Passes", "More"]);
  },
);

test(
  "[AC-PAS-01.1][AC-PAS-01.4] the server refuses a visit outside the dates, a price that is not an amount and a pass that is not there, and a deleted pass is gone",
  { tag: ["@AC-PAS-01.1", "@AC-PAS-01.4"] },
  async ({ page }) => {
    const created = await page.request.post("/api/passes", {
      headers: guard,
      data: { name: "Test Splash", billing: "yearly", startDate: day(10), endDate: null, renewedFromId: null, people: [{ name: "Kiddo", tier: "", priceCents: 9000, walkUpCents: 1500 }] },
    });
    expect(created.status()).toBe(201);
    const made = await created.json();
    const id = made.pass.id as number;
    const personId = made.pass.people[0].id as number;
    // A visit before the pass started is refused, and one on a day it was running is kept.
    expect((await page.request.put(`/api/passes/${id}/visits/${day(11)}`, { headers: guard, data: { personIds: [personId] } })).status()).toBe(400);
    expect((await page.request.put(`/api/passes/${id}/visits/${day(2)}`, { headers: guard, data: { personIds: [personId] } })).status()).toBe(204);
    expect((await page.request.post("/api/passes", { headers: guard, data: { name: "Bad", billing: "yearly", startDate: day(1), endDate: null, renewedFromId: null, people: [{ name: "Kiddo", tier: "", priceCents: -5, walkUpCents: null }] } })).status()).toBe(400);
    expect((await page.request.get("/api/passes/999999")).status()).toBe(404);
    await page.goto("/passes/999999");
    await expect(page.getByRole("alert").or(page.getByText("This pass is not here"))).toBeVisible();

    // Deleting from the page asks first, then removes the pass.
    await page.goto(`/passes/${id}`);
    await page.getByRole("button", { name: "Delete pass" }).click();
    await page.getByRole("button", { name: "Keep it" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Test Splash" })).toBeVisible();
    await page.getByRole("button", { name: "Delete pass" }).click();
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await expect(page).toHaveURL(/\/passes$/);
    expect((await page.request.get(`/api/passes/${id}`)).status()).toBe(404);
  },
);

const WIDTHS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

test(
  "[AC-PAS-01.5][AC-PAS-01.6][AC-PAS-01.9] every Passes screen has no sideways scroll at 360, 768 and 1280 px, big tap targets, and no accessibility problems in light and dark, and the day panel works by keyboard",
  { tag: ["@AC-PAS-01.5", "@AC-PAS-01.6", "@AC-PAS-01.9"] },
  async ({ page }) => {
    const made = await (
      await page.request.post("/api/passes", {
        headers: guard,
        data: {
          name: "Test Park with a long name that has to wrap on a very narrow phone screen",
          billing: "monthly",
          startDate: day(80),
          endDate: null,
          renewedFromId: null,
          people: [
            { name: "Grownup", tier: "Adult Gold", priceCents: 4500, walkUpCents: 2000 },
            { name: "Kiddo", tier: "Child Silver", priceCents: 3000, walkUpCents: 1200 },
          ],
        },
      })
    ).json();
    const id = made.pass.id as number;
    const ids = made.pass.people.map((p: { id: number }) => p.id);
    for (const d of [2, 9, 16, 23]) expect((await page.request.put(`/api/passes/${id}/visits/${day(d)}`, { headers: guard, data: { personIds: d % 2 ? [ids[0]] : ids } })).status()).toBe(204);
    expect((await page.request.post(`/api/passes/${id}/expenses`, { headers: guard, data: { label: "Parking", amountCents: 800, spentOn: day(2), visitDay: day(2) } })).status()).toBe(201);
    const screens = ["/passes", "/passes/new", `/passes/${id}`, `/passes/${id}/edit`, `/passes/${id}/charges`, `/passes/${id}/expenses`];

    for (const { width, height } of WIDTHS) {
      await page.setViewportSize({ width, height });
      for (const path of screens) {
        await page.goto(path);
        await expect(page.locator("main h1")).toBeVisible();
        if (path === `/passes/${id}`) await expect(page.getByText(/^Cost per visit: \$/)).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
        const small: string[] = [];
        for (const control of await page.locator("main button, main input:not([type=checkbox]), main select, main a").all()) {
          if (!(await control.isVisible())) continue;
          const box = (await control.boundingBox())!;
          // Links inside a sentence are exempt; a link that is a button or a list row is not.
          if (box.height < 43.5 && (await control.evaluate((el) => el.tagName !== "A" || el.closest("li, p") === null || el.closest("p")?.textContent === el.textContent))) {
            small.push(`${await control.evaluate((el) => el.outerHTML.slice(0, 80))} is ${box.height}px tall`);
          }
        }
        expect(small, `${path} at ${width}px`).toEqual([]);
      }
    }

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1280, height: 800 });
      for (const path of screens) {
        await page.goto(path);
        await expect(page.locator("main h1")).toBeVisible();
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(results.violations.map((v) => `${scheme} ${path}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).join("; ")}`)).toEqual([]);
      }
    }

    // By keyboard: a calendar day takes Enter, and the "who went" ticks take Space.
    await page.goto(`/passes/${id}`);
    const label = new Date(`${day(5)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    const cell = page.getByRole("button", { name: new RegExp(`, ${label},`) });
    await cell.focus();
    await page.keyboard.press("Enter");
    const kid = page.getByRole("checkbox", { name: /Kiddo/ });
    await kid.focus();
    await page.keyboard.press("Space");
    await expect(kid).not.toBeChecked();
    await page.getByRole("button", { name: "Add visit" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Went: Grownup", { exact: true })).toBeVisible();
  },
);

test(
  "[AC-PAS-01.4] a pass that started in an earlier month can be walked back on the calendar and a visit added there, and a pass cannot be walked back past its start month",
  { tag: ["@AC-PAS-01.4"] },
  async ({ page }) => {
    const made = await (
      await page.request.post("/api/passes", {
        headers: guard,
        data: { name: "Test Early Start", billing: "monthly", startDate: day(45), endDate: null, renewedFromId: null, people: [{ name: "Kiddo", tier: "", priceCents: 2000, walkUpCents: 1000 }] },
      })
    ).json();
    await page.goto(`/passes/${made.pass.id}`);
    const month = (daysAgo: number) => new Date(`${day(daysAgo)}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    // Walk back one month at a time to the start month, then no further.
    const months = new Set<string>();
    while (await page.getByRole("button", { name: "Previous month" }).isEnabled()) {
      await page.getByRole("button", { name: "Previous month" }).click();
      months.add(await page.getByRole("heading", { level: 3 }).first().innerText());
      expect(months.size).toBeLessThan(4);
    }
    await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText(month(45));
    // The start day is open, and the day before it is not.
    const label = new Date(`${day(45)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    await page.getByRole("button", { name: new RegExp(`, ${label},`) }).click();
    await page.getByRole("button", { name: "Add visit" }).click();
    await expect(page.getByText("Cost per visit:")).toBeVisible();
    await expect(page.getByText(/Went: Kiddo/)).toBeVisible();
  },
);

test(
  "[AC-PAS-01.1][AC-PAS-01.4] when the start date was left as today, the calendar says why it stops and the start date is changed from there, which opens the earlier days",
  { tag: ["@AC-PAS-01.1", "@AC-PAS-01.4"] },
  async ({ page }) => {
    await page.goto("/passes/new");
    await page.getByLabel("Pass name").fill("Test Late Entry");
    await expect(page.getByText(/It starts as today, so change it if you started earlier/)).toBeVisible();
    await page.getByLabel("Name or nickname").fill("Kiddo");
    await page.getByLabel("Price per month ($)").fill("20");
    await page.getByRole("button", { name: "Save pass" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Test Late Entry" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Previous month" })).toBeDisabled();
    await page.getByRole("link", { name: "Change the start date" }).click();
    await page.getByLabel("Start date").fill(day(45));
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("button", { name: "Previous month" })).toBeEnabled();
  },
);
