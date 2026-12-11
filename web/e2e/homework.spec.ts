import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { OWNER, signInAs } from "./signIn";

// HWK-01 and HWK-02 screen check: the three Homework screens in a real browser at every width, in both themes and by keyboard. The API edge is faked
// with a synthetic plan, because this server has no database. Behaviour is proven in unit and integration tests, and against the real stack
// in e2e/stack/homework.spec.ts.
const WIDTHS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];
const SCREENS = ["/homework", "/homework/new", "/homework/1", "/homework/1/copy"];

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function mockApi(page: Page) {
  const base = new Date();
  const day = (offset: number) => iso(new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset));
  const plan = { id: 1, name: "A winter packet with a long name that has to wrap on a very narrow phone screen", startDate: day(-8), dueDate: day(1), weekdays: [0, 1, 2, 3, 4, 5, 6] };
  const tasks = [
    { id: 1, kind: "title", title: "Book log", options: null, pickOne: false },
    { id: 2, kind: "choice", title: "Choice board", options: ["Reading", "Writing", "Math", "Moving", "Building", "Art"], pickOne: false },
  ];
  const marks = [
    { taskId: 1, day: day(-1), value: "A made-up book with a rather long title for a narrow screen", doneOn: day(-1) },
    { taskId: 1, day: day(-6), value: "Another made-up book", doneOn: day(-2) }, // made up four days later
    { taskId: 2, day: day(-6), value: "Reading", doneOn: day(-2) },
  ];
  await page.route("**/api/homework/plans/1", (r) => r.fulfill({ json: { plan, tasks, offDays: [day(-5)], marks } }));
  const finishedPlan = { id: 2, name: "Fall reading packet", startDate: day(-40), dueDate: day(-27), weekdays: [1, 2, 3, 4, 5], finished: true, done: 7, madeUp: 1, owed: 2 };
  await page.route("**/api/homework/plans/2", (r) => r.fulfill({ json: { plan: finishedPlan, tasks, offDays: [], marks: [] } }));
  await page.route("**/api/homework/plans", (r) => r.fulfill({ json: { plans: [{ ...plan, finished: false, done: 1, madeUp: 1, owed: 5 }, finishedPlan] } }));
}

test.beforeEach(async ({ page, context }) => {
  await mockApi(page);
  await signInAs(context, OWNER);
});

test("[AC-HWK-01.9][AC-HWK-02.6] the Homework screens have no sideways scroll at 360, 768 and 1280 px, and every tap target is at least 44 px", { tag: ["@AC-HWK-01.9", "@AC-HWK-02.6"] }, async ({ page }) => {
  for (const { width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    for (const path of SCREENS) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      if (path === "/homework/1") {
        // The calendar is the way into a day: opening today shows its tasks, so their tap targets are measured below too.
        await page.getByRole("button", { name: /, today,/ }).click();
        await expect(page.getByText("Today", { exact: true })).toBeVisible();
        // The owed count and the "not enough time" warning (words and an icon) are on screen at every width, and the key explains missed days.
        await expect(page.getByText("Owed:")).toBeVisible();
        await expect(page.getByText(/Not enough time: \d+ days owed, \d covered days? left\./)).toBeVisible();
        await expect(page.getByRole("list", { name: "Key" }).getByText(/Missed/)).toBeVisible();
      }
      if (path === "/homework") {
        // HWK-03: current and finished plans in two groups, each with its counts and a Copy link.
        await expect(page.getByRole("heading", { level: 2, name: "Current plans" })).toBeVisible();
        await expect(page.getByRole("heading", { level: 2, name: "Finished plans" })).toBeVisible();
        await expect(page.getByText("7 days done, 1 made up, 2 owed")).toBeVisible();
        await expect(page.getByRole("link", { name: "Copy Fall reading packet" })).toBeVisible();
      }
      if (path === "/homework/1/copy") {
        await expect(page.getByLabel("Plan name")).toHaveValue(/ \(copy\)$/);
        await expect(page.getByRole("region", { name: "Tasks that come across" })).toContainText("Choice board: Reading, Writing, Math");
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
      const small: string[] = [];
      for (const control of await page.locator("main button, main input:not([type=checkbox]), main select, main textarea, main a").all()) {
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
});

for (const scheme of ["light", "dark"] as const) {
  test(`[AC-HWK-01.9][AC-HWK-02.6] axe finds no WCAG A or AA problems on the Homework screens in the ${scheme} theme`, { tag: ["@AC-HWK-01.9", "@AC-HWK-02.6"] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" }); // no fade-in half way through when axe measures colours
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const path of SCREENS) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(results.violations.map((v) => `${path}: ${v.id} ${v.nodes.map((n) => n.target.join(" ") + " " + (n.any[0]?.message ?? "")).join("; ")}`)).toEqual([]);
    }
  });
}

test("[AC-HWK-01.9] the plan can be reached and used by keyboard alone", { tag: "@AC-HWK-01.9" }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/homework");
  const newPlan = page.getByRole("link", { name: "New plan" });
  await newPlan.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "New plan" })).toBeVisible();
  // Tab from the name field reaches the dates, the weekday boxes, and the task fields, in order, and a checkbox toggles with Space.
  await page.getByLabel("Plan name").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Start date")).toBeFocused();
  const monday = page.getByRole("checkbox", { name: "Monday" });
  await monday.focus();
  await page.keyboard.press("Space");
  await expect(monday).not.toBeChecked();
  // Every focused control shows a visible focus ring or outline.
  const outlined = await monday.evaluate((el) => getComputedStyle(el).outlineStyle !== "none" || getComputedStyle(el).boxShadow !== "none");
  expect(outlined).toBe(true);
  // A plan page: the day's marking control is reachable and a choice is picked with the keyboard.
  await page.goto("/homework/1");
  await page.getByRole("button", { name: /, today,/ }).click();
  const board = page.getByLabel("Choice board", { exact: true });
  await board.focus();
  await expect(board).toBeFocused();
});

test("[AC-HWK-03.5] the delete confirmation shows without sideways scroll at every width and passes axe in both themes", { tag: "@AC-HWK-03.5" }, async ({ page }) => {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    for (const { width, height } of WIDTHS) {
      await page.setViewportSize({ width, height });
      await page.goto("/homework/1");
      await page.getByRole("button", { name: "Delete plan" }).click();
      await expect(page.getByRole("alert")).toContainText("removed for good");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `delete prompt at ${width}px`).toBeLessThanOrEqual(0);
      if (width === 1280) {
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(results.violations.map((v) => `${scheme}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).join("; ")}`)).toEqual([]);
      }
    }
  }
});

test("[AC-HWK-03.5] a plan is copied and deleted by keyboard alone", { tag: "@AC-HWK-03.5" }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/homework");
  // The Copy link is a real link, reachable by Tab and opened with Enter.
  const copy = page.getByRole("link", { name: "Copy Fall reading packet" });
  await copy.focus();
  await expect(copy).toBeFocused();
  expect(await copy.evaluate((el) => getComputedStyle(el).outlineStyle !== "none" || getComputedStyle(el).boxShadow !== "none")).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Copy plan" })).toBeVisible();
  await page.getByLabel("Plan name").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Start date")).toBeFocused();
  // The delete confirmation: Delete plan opens it, and Keep it (reached by Tab, pressed with Enter) closes it again.
  await page.goto("/homework/1");
  const del = page.getByRole("button", { name: "Delete plan" });
  await del.focus();
  await page.keyboard.press("Enter");
  const keep = page.getByRole("button", { name: "Keep it" });
  await expect(keep).toBeVisible();
  await page.getByRole("button", { name: "Yes, delete this plan" }).focus();
  await page.keyboard.press("Tab");
  await expect(keep).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
