import { expect, test } from "../support/stack";

// HWK-01, full stack: the real Worker, the real API and a real Postgres. Nothing is faked.
test(
  "[AC-HWK-01.1][AC-HWK-01.2][AC-HWK-01.3][AC-HWK-01.4][AC-HWK-01.5][AC-HWK-01.6][AC-HWK-01.7][AC-HWK-01.9] a plan is made with two tasks, a break is switched off and on, today is marked and kept after a reload, and the server refuses a bad pick and a plan that is not there",
  { tag: ["@AC-HWK-01.9"] },
  async ({ page }) => {
    await page.goto("/homework");
    await expect(page.getByText(/No plans yet/)).toBeVisible();
    await page.getByRole("link", { name: "New plan" }).click();

    await page.getByLabel("Plan name").fill("Winter packet");
    // Every day of the week, so today is covered whatever day the test runs on.
    await page.getByRole("checkbox", { name: "Saturday" }).check();
    await page.getByRole("checkbox", { name: "Sunday" }).check();
    await page.getByLabel("Task name").fill("Book log");
    await page.getByRole("button", { name: "Add another task" }).click();
    await page.getByLabel("Task name").nth(1).fill("Choice board");
    await page.getByLabel("Type").nth(1).selectOption("choice");
    await page.getByLabel("Options, one on each line").fill("Reading\nWriting\nMath");
    await page.getByRole("button", { name: "Make plan" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Winter packet" })).toBeVisible();
    // The calendar is the way into a day: open today.
    const today = page.getByRole("region", { name: "Calendar" });
    await today.getByRole("button", { name: /, today,/ }).click();
    await expect(today.getByText("Today", { exact: true })).toBeVisible();

    // Mark today: type a title, pick a choice.
    await today.getByLabel("Book log", { exact: true }).fill("A made-up book");
    await today.getByRole("button", { name: /^Save Book log/ }).click();
    await expect(page.getByRole("status")).toContainText("Saved Book log");
    await today.getByLabel("Choice board", { exact: true }).selectOption("Writing");
    await expect(page.getByRole("status")).toContainText("Saved Choice board");

    // A day with marks cannot be switched off. Another day can, and comes back.
    await today.getByRole("button", { name: /^Switch off \(break\)/ }).click();
    await expect(page.getByRole("status")).toContainText("has marked work");
    const others = today.getByRole("group").getByRole("button", { name: /, (not yet|missed|partly done, still owed)/ });
    if ((await others.count()) === 0) await today.getByRole("button", { name: "Next month" }).click();
    const otherLabel = /, (\w{3}, \w{3} \d+),/.exec((await others.first().textContent())!)![1]!;
    await others.first().click();
    await today.getByRole("button", { name: /^Switch off \(break\)/ }).click();
    const breakDay = today.getByRole("button", { name: new RegExp(`, ${otherLabel}, break`) });
    await expect(breakDay).toBeVisible();
    await breakDay.click();
    await today.getByRole("button", { name: /^Switch back on/ }).click();
    await expect(today.getByRole("button", { name: new RegExp(`, ${otherLabel}, (not yet|missed|partly done, still owed)`) })).toBeVisible();

    // Kept after a reload.
    await page.reload();
    await today.getByRole("button", { name: /, (today|done),/ }).click(); // today is "done" now that both tasks are marked
    await expect(today.getByLabel("Book log", { exact: true })).toHaveValue("A made-up book");
    await expect(today.getByLabel("Choice board", { exact: true })).toHaveValue("Writing");

    // The Home card and the list show the plan.
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Homework" })).toContainText("Winter packet");
    await page.goto("/homework");
    await expect(page.getByRole("link", { name: "Winter packet", exact: true })).toBeVisible();

    // Refusals, straight to the API: a pick that is not on the board, and a plan that is not there.
    await page.getByRole("link", { name: "Winter packet", exact: true }).click();
    const planId = new URL(page.url()).pathname.split("/").pop();
    const detail = await (await page.request.get(`/api/homework/plans/${planId}`)).json();
    const board = detail.tasks.find((t: { kind: string }) => t.kind === "choice");
    const day = detail.marks[0].day;
    // The farthest-ahead time zone, so the day the page just marked is never "in the future" for this request.
    const guard = { "x-life-tracker": "1", "x-owner-time-zone": "Pacific/Kiritimati" };
    const bad = await page.request.put(`/api/homework/plans/${planId}/marks`, { data: { taskId: board.id, day, value: "Painting" }, headers: guard });
    expect(bad.status()).toBe(400);
    expect((await page.request.get("/api/homework/plans/999999")).status()).toBe(404);
    await page.goto("/homework/999999");
    await expect(page.getByRole("alert")).toContainText("not found");
  },
);
