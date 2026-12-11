import { expect, test } from "../support/stack";

// HWK-03, full stack: the real Worker, API and Postgres. Dates come from the machine's clock with wide margins, so a time zone that puts the
// app a day away from the machine does not change what the test sees.
const iso = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test(
  "[AC-HWK-03.1][AC-HWK-03.2][AC-HWK-03.3][AC-HWK-03.4][AC-HWK-03.5] a plan is copied with new dates (the tasks come across, the marks do not), finished plans are listed below current ones and can be opened, a copy of a plan that is not there is refused, and a delete asks first",
  { tag: ["@AC-HWK-03.5"] },
  async ({ page }) => {
    // A finished plan with a choice board and one mark.
    await page.goto("/homework/new");
    await page.getByLabel("Plan name").fill("Autumn packet");
    await page.getByLabel("Start date").fill(iso(-40));
    await page.getByLabel("Due date").fill(iso(-30));
    await page.getByRole("checkbox", { name: "Saturday" }).check();
    await page.getByRole("checkbox", { name: "Sunday" }).check();
    await page.getByLabel("Task name").fill("Book log");
    await page.getByRole("button", { name: "Add another task" }).click();
    await page.getByLabel("Type").nth(1).selectOption("choice");
    await page.getByLabel("Task name").nth(1).fill("Choice board");
    await page.getByLabel("Options, one on each line").fill("Reading\nWriting\nMath");
    await page.getByRole("button", { name: "Make plan" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Autumn packet" })).toBeVisible();
    const oldId = new URL(page.url()).pathname.split("/").pop();
    const day = page.getByRole("region", { name: "Calendar" });
    const missedDays = day.getByRole("button", { name: /, (missed|partly done, still owed)/ });
    if ((await missedDays.count()) === 0) await day.getByRole("button", { name: "Previous month" }).click();
    await missedDays.first().click();
    await day.getByLabel("Book log", { exact: true }).fill("A made-up book");
    await day.getByRole("button", { name: /^Save Book log/ }).click();
    await expect(page.getByRole("status")).toContainText("Saved Book log");

    // The list: it is finished, so it sits under "Finished plans" with its counts, and it still opens with its mark.
    await page.goto("/homework");
    const finished = page.getByRole("list", { name: "Finished plans" });
    await expect(finished.getByRole("link", { name: "Autumn packet", exact: true })).toBeVisible();
    await expect(finished.getByText(/\d+ days done, \d+ made up, \d+ owed/)).toBeVisible();
    await expect(page.getByRole("list", { name: "Current plans" })).toHaveCount(0);

    // Copy it with new dates: the tasks (and the board's options) come across, the mark does not.
    await finished.getByRole("link", { name: "Copy Autumn packet" }).click();
    await expect(page.getByLabel("Plan name")).toHaveValue("Autumn packet (copy)");
    await page.getByLabel("Plan name").fill("Winter copy");
    await page.getByLabel("Start date").fill(iso(0));
    await page.getByLabel("Due date").fill(iso(10));
    await page.getByRole("button", { name: "Make plan" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Winter copy" })).toBeVisible();
    await page.getByText("Edit tasks", { exact: true }).click();
    await expect(page.getByText("Book log").first()).toBeVisible();
    await expect(page.getByText("Choice board").first()).toBeVisible();
    await expect(page.getByText("Made up on")).toHaveCount(0);
    const copyId = new URL(page.url()).pathname.split("/").pop();
    const copy = await (await page.request.get(`/api/homework/plans/${copyId}`)).json();
    expect(copy.tasks.map((t: { title: string; options: string[] | null }) => [t.title, t.options])).toEqual([["Book log", null], ["Choice board", ["Reading", "Writing", "Math"]]]);
    expect([copy.marks, copy.offDays]).toEqual([[], []]);
    const original = await (await page.request.get(`/api/homework/plans/${oldId}`)).json();
    expect(original.marks).toHaveLength(1);

    // The list now shows the new plan as current, above the finished one.
    await page.goto("/homework");
    await expect(page.getByRole("list", { name: "Current plans" }).getByRole("link", { name: "Winter copy", exact: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "Finished plans" }).getByRole("link", { name: "Autumn packet", exact: true })).toBeVisible();

    // Refusal: a copy of a plan that does not exist is "not found", and nothing is created.
    const before = (await (await page.request.get("/api/homework/plans")).json()).plans.length;
    const refused = await page.request.post("/api/homework/plans/999999/copy", {
      data: { name: "Ghost", startDate: iso(0), dueDate: iso(5), weekdays: [1] },
      headers: { "x-life-tracker": "1" },
    });
    expect([refused.status(), await refused.json()]).toEqual([404, { error: "not_found" }]);
    expect((await (await page.request.get("/api/homework/plans")).json()).plans).toHaveLength(before);

    // Delete asks first: Keep it deletes nothing, Yes removes the plan and its marks, and the other plan stays.
    await page.goto(`/homework/${oldId}`);
    await page.getByRole("button", { name: "Delete plan" }).click();
    await page.getByRole("button", { name: "Keep it" }).click();
    expect((await page.request.get(`/api/homework/plans/${oldId}`)).status()).toBe(200);
    await page.getByRole("button", { name: "Delete plan" }).click();
    await page.getByRole("button", { name: "Yes, delete this plan" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Homework" })).toBeVisible();
    expect((await page.request.get(`/api/homework/plans/${oldId}`)).status()).toBe(404);
    expect((await page.request.get(`/api/homework/plans/${copyId}`)).status()).toBe(200);
  },
);
