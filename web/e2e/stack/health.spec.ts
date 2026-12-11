import { expect, test } from "../support/stack";

// HLT-01, full stack. Nothing is faked.
test("[AC-HLT-01.1][AC-HLT-01.3][AC-OPS-04.3] a weight is saved, a second one the same day asks before replacing, and delete removes it", { tag: "@AC-OPS-04.3" }, async ({ page }) => {
  await page.goto("/health/weight");
  await page.getByLabel(/^Weight \(/).fill("172.4");
  await page.getByRole("button", { name: "Save weight" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved 172.4 lb" })).toBeVisible();
  await page.getByLabel(/^Weight \(/).fill("171.8");
  await page.getByRole("button", { name: "Save weight" }).click();
  await expect(page.getByRole("alert")).toContainText("already saved");
  await page.getByRole("button", { name: "Replace it" }).click();
  const entries = page.getByRole("region", { name: "Entries" });
  await expect(entries.getByText("171.8 lb", { exact: true })).toBeVisible();
  await expect(entries.getByText("172.4 lb", { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("region", { name: "Entries" }).getByText("171.8 lb", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Delete/ }).first().click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByRole("region", { name: "Entries" }).getByText("171.8 lb", { exact: true })).toHaveCount(0);
});
