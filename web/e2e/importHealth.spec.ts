import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { syntheticZip } from "../src/importers/appleHealth/syntheticExport";
import { OWNER, signInAs } from "./signIn";

// HLT-03: the Apple Health import screen in a real browser at every width and in both themes, with the real Web Worker reading a made-up export built in
// code. Only the save call is faked. What saving does is proven in unit tests and in e2e/stack/importHealth.spec.ts.
const WIDTHS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const WORKOUTS = [
  { type: "HKWorkoutActivityTypeRunning", startDate: "2026-11-05 07:12:33 -0600", duration: "32.4" },
  { type: "HKWorkoutActivityTypeYoga", startDate: "2026-11-06 18:00:00 -0600", duration: "40" },
  { type: "HKWorkoutActivityTypeRowing", startDate: "2026-11-07 06:30:00 -0600", duration: "25" },
];
const zip = (records = 0) => Buffer.from(syntheticZip({ workouts: WORKOUTS, records }));
const upload = (page: Page, bytes: Buffer, name = "export.zip") => page.getByLabel("Apple Health export (ZIP)").setInputFiles({ name, mimeType: "application/zip", buffer: bytes });

test.beforeEach(async ({ page, context }) => {
  await signInAs(context, OWNER);
  await page.route("**/api/workouts/import", (r) => r.fulfill({ json: { imported: 3, duplicates: 0 } }));
});

test("[AC-HLT-03.5] the import screen fits at 360, 768 and 1280 px at every step, and its buttons are big enough to tap", { tag: "@AC-HLT-03.5" }, async ({ page }) => {
  for (const { width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    await page.goto("/health/import");
    await expect(page.getByRole("heading", { name: "Import from Apple Health" })).toBeVisible();
    expect(await overflow(page), `start at ${width}px`).toBeLessThanOrEqual(0);
    await upload(page, zip(300));
    await expect(page.getByRole("region", { name: "Found in this export" })).toContainText("3 workouts");
    expect(await overflow(page), `found at ${width}px`).toBeLessThanOrEqual(0);
    for (const name of ["Import 3 workouts", "Start over"]) expect((await page.getByRole("button", { name }).boundingBox())!.height, name).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: "Import 3 workouts" }).click();
    await expect(page.getByText("Imported 3 workouts.")).toBeVisible();
    expect(await overflow(page), `done at ${width}px`).toBeLessThanOrEqual(0);
  }
});

test("[AC-HLT-03.3] a large export is read in the background with a progress bar, and the page keeps responding (Cancel works while it reads)", { tag: "@AC-HLT-03.3" }, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/health/import");
  // About 80 MB of made-up XML when unpacked: enough that the reading takes a moment and shows its progress.
  const big = zip(180_000);
  await upload(page, big, "big-export.zip");
  const bar = page.getByRole("progressbar", { name: "Reading the export" });
  await expect(bar).toBeVisible();
  await expect(page.getByRole("status")).toContainText("big-export.zip");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeEnabled();
  await expect(page.getByRole("region", { name: "Found in this export" })).toContainText("3 workouts", { timeout: 60_000 });
  // The page answered while it worked: a page that had been frozen could not have drawn the bar before the result.
});

test("[AC-HLT-03.3] pressing Cancel while a large export is read stops it and saves nothing", { tag: "@AC-HLT-03.3" }, async ({ page }) => {
  const saved: string[] = [];
  page.on("request", (request) => request.url().includes("/api/workouts/import") && saved.push(request.url()));
  await page.goto("/health/import");
  await upload(page, zip(400_000), "huge-export.zip");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("alert")).toHaveText("Cancelled. Nothing was saved.");
  await expect(page.getByRole("button", { name: /^Import \d/ })).toHaveCount(0);
  expect(saved).toEqual([]);
});

test("[AC-HLT-03.7] a file that is not an Apple Health export is refused with a plain message and nothing is saved", { tag: "@AC-HLT-03.7" }, async ({ page }) => {
  await page.goto("/health/import");
  await upload(page, Buffer.from("not a zip at all"), "notes.zip");
  await expect(page.getByRole("alert")).toContainText("not a ZIP file");
  await expect(page.getByRole("button", { name: /^Import \d/ })).toHaveCount(0);
});

test("[AC-HLT-03.5] the whole import can be done with the keyboard alone", { tag: "@AC-HLT-03.5" }, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/health/import");
  await page.getByLabel("Apple Health export (ZIP)").focus();
  await upload(page, zip());
  const importButton = page.getByRole("button", { name: "Import 3 workouts" });
  await expect(importButton).toBeVisible();
  await importButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Imported 3 workouts.")).toBeVisible();
  await page.getByRole("link", { name: "Back to Health" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/health");
  await expect(page.getByRole("link", { name: /Import from Apple Health/ })).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`[AC-HLT-03.5] the import screen passes the contrast and accessibility scan at every step in ${scheme} mode`, { tag: "@AC-HLT-03.5" }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/health/import");
    await expect(page.getByLabel("Apple Health export (ZIP)")).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await upload(page, zip(100));
    await expect(page.getByRole("region", { name: "Found in this export" })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole("button", { name: "Import 3 workouts" }).click();
    await expect(page.getByText("Imported 3 workouts.")).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
