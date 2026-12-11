import { expect, test } from "../support/stack";

// HWK-02, full stack: the real Worker, API and Postgres. Dates are worked out from the machine's clock with wide margins, so a time zone
// that puts the app a day away from the machine does not change what the test sees.
const iso = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test(
  "[AC-HWK-02.1][AC-HWK-02.2][AC-HWK-02.3][AC-HWK-02.4][AC-HWK-02.5][AC-HWK-02.6] a plan with missed days shows the owed count and the warning, a missed day is made up and the count drops, and a day the plan does not cover is refused",
  { tag: ["@AC-HWK-02.6"] },
  async ({ page }) => {
    await page.goto("/homework/new");
    await page.getByLabel("Plan name").fill("Late packet");
    await page.getByLabel("Start date").fill(iso(-8));
    await page.getByLabel("Due date").fill(iso(1));
    await page.getByRole("checkbox", { name: "Saturday" }).check();
    await page.getByRole("checkbox", { name: "Sunday" }).check();
    await page.getByLabel("Task name").fill("Book log");
    await page.getByRole("button", { name: "Make plan" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Late packet" })).toBeVisible();

    // Eight days have passed, nothing is done: all owed, and two or three covered days are left.
    const owed = page.getByText("Owed:").locator("..");
    await expect(owed).toHaveText(/Owed: [6-9] days/);
    await expect(page.getByText(/Not enough time: [6-9] days owed, [1-3] covered days? left\./)).toBeVisible();
    const calendar = page.getByRole("region", { name: "Calendar" });
    const missedDays = calendar.getByRole("button", { name: /, (missed|partly done, still owed)/ });
    if ((await missedDays.count()) === 0) await calendar.getByRole("button", { name: "Previous month" }).click();
    await expect(missedDays.first()).toBeVisible();
    const before = Number((await owed.textContent())!.match(/Owed: (\d+)/)![1]);

    // Make up the oldest day: the count drops by one and the day says it was made up.
    await missedDays.first().click();
    const oldest = calendar;
    await expect(oldest.getByText(/Missed\./)).toBeVisible();
    await oldest.getByLabel("Book log", { exact: true }).fill("A made-up book");
    await oldest.getByRole("button", { name: /^Save Book log/ }).click();
    await expect(oldest.getByText(/Made up on/)).toBeVisible();
    await expect(owed).toHaveText(new RegExp(`Owed: ${before - 1} days`));

    // Clear it again: owed again, and after a reload it is still owed.
    await oldest.getByLabel("Book log", { exact: true }).fill("");
    await oldest.getByRole("button", { name: /^Save Book log/ }).click();
    await expect(owed).toHaveText(new RegExp(`Owed: ${before} days`));
    await page.reload();
    await expect(owed).toHaveText(new RegExp(`Owed: ${before} days`));

    // Refusal, straight to the API: a day before the plan starts is not part of it.
    const planId = new URL(page.url()).pathname.split("/").pop();
    const detail = await (await page.request.get(`/api/homework/plans/${planId}`)).json();
    const refused = await page.request.put(`/api/homework/plans/${planId}/marks`, {
      data: { taskId: detail.tasks[0].id, day: iso(-20), value: "Nope" },
      headers: { "x-life-tracker": "1", "x-owner-time-zone": "Pacific/Kiritimati" },
    });
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toEqual({ error: "not_a_plan_day" });
    await expect(owed).toHaveText(new RegExp(`Owed: ${before} days`));
  },
);
