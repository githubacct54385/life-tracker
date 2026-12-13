import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { signedInContext } from "../googleSignIn";
import { expect, test } from "../support/stack";

// SET-08 (AC-SET-08.9) full stack: the real Worker and a real Postgres, with a pretend Google. A person changes their time zone and menu on one
// device and finds them on a second device that has never been used. Nothing the app does is faked.
const FRIEND = "settings.person@example.test";
const guard = { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE };

test("[AC-SET-08.9][AC-SET-08.11] a person's time zone and menu follow them to a second device, the theme does not, and a bad value is refused", { tag: ["@AC-SET-08.9", "@AC-SET-08.11"] }, async ({ page, browser }) => {
  expect((await page.request.post("/api/admin/invites", { data: { email: FRIEND }, headers: guard })).status()).toBe(201);

  // Device 1: the first visit saves this device's values to the account, then the person changes the time zone and the theme.
  const one = await signedInContext(browser, FRIEND);
  await expect(one.page).toHaveURL("/");
  await one.page.goto("/settings");
  await expect(one.page.getByRole("heading", { name: "Preferences" })).toBeVisible();
  await one.page.getByRole("radio", { name: "Dark" }).click();
  const zoneSaved = one.page.waitForResponse((r) => r.url().endsWith("/api/me/settings") && r.request().method() === "PUT" && r.ok());
  await one.page.getByLabel("Time zone").selectOption("Pacific/Auckland");
  await zoneSaved;
  const menuSaved = one.page.waitForResponse((r) => r.url().endsWith("/api/me/settings") && r.request().method() === "PUT" && r.ok());
  await one.page.getByRole("checkbox", { name: /^Car/ }).uncheck(); // two are left in the menu, so nothing is saved yet
  await one.page.getByRole("checkbox", { name: /^Homework/ }).check(); // Car goes under More, Homework joins the menu
  await menuSaved;
  await expect(one.page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["Home", "Giving", "Groceries", "Homework", "More"]);
  expect(await (await one.page.request.get("/api/me/settings")).json()).toEqual({ timeZone: "Pacific/Auckland", menuItems: ["giving", "groceries", "homework"] });

  // Device 2: a new browser window that has never had any settings. Opening the app brings the saved ones; the theme is still its own.
  const two = await signedInContext(browser, FRIEND);
  await expect(two.page).toHaveURL("/");
  await expect(two.page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await two.page.goto("/settings");
  await expect(two.page.getByLabel("Time zone")).toHaveValue("Pacific/Auckland");
  await expect(two.page.getByRole("radio", { name: "System" })).toBeChecked();
  await expect(two.page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["Home", "Giving", "Groceries", "Homework", "More"]);
  await expect(two.page.getByRole("checkbox", { name: /^Car/ })).not.toBeChecked();
  await expect(two.page.getByRole("checkbox", { name: /^Homework/ })).toBeChecked();

  // Refused: a time zone that is not real, a field that is not a setting, and nothing at all. What was saved stays.
  for (const data of [{ timeZone: "Mars/Olympus" }, { weightUnit: "kg" }, { menuItems: ["giving", "car"] }, { menuItems: ["giving", "giving", "car"] }, {}]) expect((await two.page.request.put("/api/me/settings", { data, headers: guard })).status(), JSON.stringify(data)).toBe(400);
  expect(await (await two.page.request.get("/api/me/settings")).json()).toEqual({ timeZone: "Pacific/Auckland", menuItems: ["giving", "groceries", "homework"] });

  // Private: the owner's own settings are not the friend's.
  expect(await (await page.request.get("/api/me/settings")).json()).not.toEqual({ timeZone: "Pacific/Auckland", menuItems: ["giving", "groceries", "homework"] });
  await one.context.close();
  await two.context.close();
});
