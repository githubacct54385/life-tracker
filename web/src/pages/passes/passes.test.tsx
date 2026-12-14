import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { ApiProvider } from "../../api/ApiContext";
import type { Api } from "../../api/types";
import { createDemoApi } from "../../demo/demoApi";
import { ChargesPage } from "./ChargesPage";
import { ExpensesPage } from "./ExpensesPage";
import { PassFormPage } from "./PassFormPage";
import { PassPage } from "./PassPage";
import { PassesPage } from "./PassesPage";

afterEach(cleanup);

// Synthetic only. The demo's "today" is Sunday 2026-12-13. Its passes: an indoor playground (monthly, one kid, a price rise typed in),
// a theme park pass (yearly, two people, 2 visits, $318 paid) and an ended zoo pass.
const TODAY = "2026-12-13";
const api = (over: Partial<Api> = {}): Api => ({ ...createDemoApi({ now: () => new Date(2026, 11, 13, 12) }), ...over });

function open(path: string, a: Api = api()) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ApiProvider api={a}>
        <Routes>
          <Route path="/passes" element={<PassesPage />} />
          <Route path="/passes/new" element={<PassFormPage today={TODAY} />} />
          <Route path="/passes/:id/edit" element={<PassFormPage today={TODAY} />} />
          <Route path="/passes/:id/charges" element={<ChargesPage />} />
          <Route path="/passes/:id/expenses" element={<ExpensesPage today={TODAY} />} />
          <Route path="/passes/:id" element={<PassPage today={TODAY} />} />
        </Routes>
      </ApiProvider>
    </MemoryRouter>,
  );
  return a;
}
const typeInto = async (label: string, value: string) => {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  await userEvent.clear(input);
  await userEvent.type(input, value);
};
const openDay = (label: string) => userEvent.click(screen.getByRole("button", { name: new RegExp(`, ${label}(,|$)`) }));

describe("Passes list", () => {
  it("[AC-PAS-01.1][AC-PAS-01.7] lists active passes before ended ones, with cost per visit and a renews-soon badge, and links to each", async () => {
    open("/passes");
    const active = await screen.findByRole("list", { name: "Active passes" });
    const names = within(active).getAllByRole("link").map((a) => a.textContent);
    expect(names).toEqual(["Indoor playground", "Theme park 2026"]);
    expect(within(active).getByRole("link", { name: "Theme park 2026" }).getAttribute("href")).toBe("/passes/2");
    expect(within(active).getByText("$159.00 / visit")).toBeTruthy();
    expect(within(active).getByText("$47.50 / visit")).toBeTruthy();
    expect(within(active).getByText(/Renews soon · Dec 23/)).toBeTruthy();
    expect(within(active).queryAllByText(/Renews soon/)).toHaveLength(1);
    const ended = screen.getByRole("list", { name: "Ended passes" });
    expect(within(ended).getByText(/Ended /)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add pass" }).getAttribute("href")).toBe("/passes/new");
  });

  it("[AC-PAS-01.1] says so when there are no passes, and when the list cannot be loaded", async () => {
    open("/passes", api({ listPasses: async () => ({ passes: [] }) }));
    expect(await screen.findByText(/No passes yet/)).toBeTruthy();
    cleanup();
    open("/passes", api({ listPasses: () => Promise.reject(new Error("down")) }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Could not load/);
  });
});

describe("Add and edit a pass", () => {
  it("[AC-PAS-01.1] makes a yearly pass with a tier and price for each person, and opens it", async () => {
    const a = open("/passes/new");
    await screen.findByLabelText("Pass name");
    await typeInto("Pass name", "Sea park 2027");
    await userEvent.click(screen.getByRole("radio", { name: "Yearly" }));
    await typeInto("Name or nickname", "Me");
    await typeInto("Tier (such as Adult Gold)", "Adult Gold");
    await typeInto("Price per year ($)", "189");
    await typeInto("Walk-up price per visit ($, optional)", "62");
    await userEvent.click(screen.getByRole("button", { name: "Add person" }));
    const names = screen.getAllByLabelText("Name or nickname");
    await userEvent.type(names[1]!, "Kid");
    await userEvent.type(screen.getAllByLabelText("Tier (such as Adult Gold)")[1]!, "Kid Silver");
    await userEvent.type(screen.getAllByLabelText("Price per year ($)")[1]!, "129");
    await userEvent.click(screen.getByRole("button", { name: "Save pass" }));
    await waitFor(async () => expect((await a.listPasses()).passes.map((p) => p.name)).toContain("Sea park 2027"));
    const saved = (await a.listPasses()).passes.find((p) => p.name === "Sea park 2027")!;
    expect(saved.people.map((p) => [p.name, p.tier, p.priceCents, p.walkUpCents])).toEqual([["Me", "Adult Gold", 18900, 6200], ["Kid", "Kid Silver", 12900, null]]);
    expect(saved).toMatchObject({ billing: "yearly", startDate: TODAY, endDate: null });
  });

  it("[AC-PAS-01.1] says what is wrong instead of saving: no name, a price that is not an amount, an end date before the start", async () => {
    const a = open("/passes/new");
    await screen.findByLabelText("Pass name");
    await userEvent.click(screen.getByRole("button", { name: "Save pass" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Give the pass a name");
    await typeInto("Pass name", "Zoo");
    await typeInto("Name or nickname", "Me");
    await typeInto("Price per month ($)", "abc");
    await userEvent.click(screen.getByRole("button", { name: "Save pass" }));
    expect((await screen.findByRole("alert")).textContent).toContain("type what the pass costs");
    await typeInto("Price per month ($)", "10");
    await typeInto("End date (optional)", "2026-01-01");
    await userEvent.click(screen.getByRole("button", { name: "Save pass" }));
    expect((await screen.findByRole("alert")).textContent).toContain("end date cannot be before");
    expect((await a.listPasses()).passes.map((p) => p.name)).not.toContain("Zoo");
  });

  it("[AC-PAS-01.1] edits a pass with its people as they are, and a renewal starts from the earlier pass with the link set", async () => {
    const a = open("/passes/2/edit");
    expect(((await screen.findByLabelText("Pass name")) as HTMLInputElement).value).toBe("Theme park 2026");
    expect((screen.getAllByLabelText("Tier (such as Adult Gold)")[1] as HTMLInputElement).value).toBe("Kid Silver");
    await typeInto("Pass name", "Theme park 2026 (renamed)");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(async () => expect((await a.getPass(2)).pass.name).toBe("Theme park 2026 (renamed)"));
    expect((await a.getPass(2)).visits).toHaveLength(2); // the people kept their ids, so their visits stayed
    cleanup();
    open("/passes/new?renew=2", a);
    expect(((await screen.findByLabelText("Pass name")) as HTMLInputElement).value).toBe("Theme park 2027 (renamed)");
    expect((screen.getByLabelText("Renewed from (optional)") as HTMLSelectElement).value).toBe("2");
    await userEvent.click(screen.getByRole("button", { name: "Save pass" }));
    await waitFor(async () => expect((await a.listPasses()).passes.find((p) => p.name.startsWith("Theme park 2027"))?.renewedFromId).toBe(2));
  });
});

describe("A pass", () => {
  it("[AC-PAS-01.5][AC-PAS-01.6] shows cost per visit in big text next to break-even, and each person's cost per visit", async () => {
    open("/passes/2");
    expect(await screen.findByText("Cost per visit: $159.00")).toBeTruthy();
    expect(screen.getByText("1 more visit")).toBeTruthy();
    expect(screen.getByText(/\$90\.00 to go/)).toBeTruthy();
    const people = screen.getByRole("region", { name: "Per person" });
    expect(within(people).getByText("$94.50 / visit")).toBeTruthy();
    expect(within(people).getByText("$64.50 / visit")).toBeTruthy();
    expect(within(people).getByText(/\$65\.00 to break even \(2 more visits\)/)).toBeTruthy();
  });

  it("[AC-PAS-01.6] says it has broken even once the visits would have cost more than the pass, and asks for a walk-up price when there is none", async () => {
    const base = await api().getPass(2);
    const many = ["2026-12-02", "2026-12-05", "2026-12-07", "2026-12-12"].map((day) => ({ day, personIds: [2, 3] }));
    open("/passes/2", api({ getPass: async () => ({ ...base, visits: many }) }));
    expect(await screen.findByText("Broken even ✓")).toBeTruthy();
    expect(screen.getByText(/you are \$138\.00 ahead/)).toBeTruthy(); // 4 visits x $114 = $456, paid $318
    cleanup();
    open("/passes/2", api({ getPass: async () => ({ ...base, pass: { ...base.pass, people: base.pass.people.map((p) => ({ ...p, walkUpCents: null })) } }) }));
    expect(await screen.findByText(/Add a walk-up price/)).toBeTruthy();
    expect(screen.getByText("Cost per visit: $159.00")).toBeTruthy();
  });

  it("[AC-PAS-01.6] a pass that is far from paying for itself says how many visits are left", async () => {
    open("/passes/1");
    expect(await screen.findByText("Cost per visit: $47.50")).toBeTruthy();
    expect(screen.getByText("18 more visits")).toBeTruthy(); // $285 paid, 6 visits x $12 saved, so $213 to go
  });

  it("[AC-PAS-01.8] counts parking and food in cost per visit only when asked", async () => {
    open("/passes/2");
    await screen.findByText("Cost per visit: $159.00");
    await userEvent.click(screen.getByRole("checkbox", { name: /Include parking, food/ }));
    expect(screen.getByText("Cost per visit: $192.00")).toBeTruthy(); // ($318 + $66) / 2
  });

  it("[AC-PAS-01.4] We went today records everyone, updates cost per visit, and then reads as recorded", async () => {
    const a = open("/passes/2");
    await userEvent.click(await screen.findByRole("button", { name: "We went today" }));
    expect(await screen.findByText("Cost per visit: $106.00")).toBeTruthy(); // $318 / 3 visits
    expect((await a.getPass(2)).visits.map((v) => v.day)).toContain(TODAY);
    expect((screen.getByRole("button", { name: "Today is recorded" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("[AC-PAS-01.4] tapping a day shows who went and that day's expenses, and a missed day can be backfilled for just one person", async () => {
    const a = open("/passes/2");
    await screen.findByText("Cost per visit: $159.00");
    await openDay("Sat, Dec 12");
    const panel = screen.getByText("Went: Me, Kid").closest("div")!.parentElement!;
    expect(within(panel).getByText("Parking")).toBeTruthy();
    expect(within(panel).getByText("$25.00")).toBeTruthy();
    await openDay("Thu, Dec 3");
    expect(screen.getByText("No visit recorded this day.")).toBeTruthy();
    await userEvent.click(screen.getByRole("checkbox", { name: /^Kid/ })); // untick Kid, leaving Me
    await userEvent.click(screen.getByRole("button", { name: "Add visit" }));
    await waitFor(async () => expect((await a.getPass(2)).visits.find((v) => v.day === "2026-12-03")?.personIds).toEqual([2]));
    expect(await screen.findByText("Cost per visit: $106.00")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "Remove visit" }));
    await waitFor(async () => expect((await a.getPass(2)).visits).toHaveLength(2));
  });

  it("[AC-PAS-01.4] days before the pass started are not on offer", async () => {
    open("/passes/2");
    await screen.findByText("Cost per visit: $159.00");
    expect(screen.queryByRole("button", { name: /, Mon, Nov 30(,|$)/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /, Mon, Dec 14(,|$)/ })).toBeNull();
  });

  it("[AC-PAS-01.2] ending a pass sets its end date, and a pass that is not there says so", async () => {
    const a = open("/passes/1");
    await userEvent.click(await screen.findByRole("button", { name: "End this pass" }));
    await typeInto("Day the pass ended", "2026-12-10");
    await userEvent.click(screen.getByRole("button", { name: "End pass on this day" }));
    expect((await screen.findByRole("status")).textContent).toContain("Ended the pass on");
    expect((await a.getPass(1)).pass.endDate).toBe("2026-12-10");
    expect((await a.getPass(1)).charges.some((c) => c.upcoming)).toBe(false);
    cleanup();
    open("/passes/99");
    expect(await screen.findByText(/This pass is not here/)).toBeTruthy();
  });

  it("[AC-PAS-01.1] deleting a pass asks first, and Keep it deletes nothing", async () => {
    const a = open("/passes/3");
    await userEvent.click(await screen.findByRole("button", { name: "Delete pass" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect((await a.listPasses()).passes).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Delete pass" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    await waitFor(async () => expect((await a.listPasses()).passes).toHaveLength(2));
  });
});

describe("Charges", () => {
  it("[AC-PAS-01.2][AC-PAS-01.3] marks assumed charges, edits a month's amount and card date, and goes back to assumed", async () => {
    const a = open("/passes/1/charges");
    const list = await screen.findByRole("list", { name: "Charges" });
    expect(within(list).getAllByText(/^Assumed: same as the month before/).length).toBeGreaterThan(0);
    expect(within(list).getByText(/^Upcoming/)).toBeTruthy();
    expect(within(list).getByText("Entered by you")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Confirm or edit the charge of Nov 23, 2026" }));
    expect(screen.queryByRole("button", { name: "Go back to assumed" })).toBeNull(); // it was never typed in
    await typeInto("Amount ($)", "52");
    await typeInto("Day charged to card", "2026-11-24");
    await userEvent.click(screen.getByRole("button", { name: "Save charge" }));
    await waitFor(async () => expect((await a.getPass(1)).charges.find((c) => c.period === 5)).toMatchObject({ chargedOn: "2026-11-24", amountCents: 5200, assumed: false }));
    expect((await a.getPass(1)).charges.find((c) => c.upcoming)).toMatchObject({ chargedOn: "2026-12-23", amountCents: 5200 }); // the rise carries on
  });

  it("[AC-PAS-01.3] refuses an amount that is not money, and can put a typed charge back to assumed", async () => {
    const a = open("/passes/1/charges");
    await screen.findByRole("list", { name: "Charges" });
    await userEvent.click(screen.getByRole("button", { name: /^Edit the charge of Sep 25, 2026/ }));
    await typeInto("Amount ($)", "lots");
    await userEvent.click(screen.getByRole("button", { name: "Save charge" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Type the amount");
    await userEvent.click(screen.getByRole("button", { name: "Go back to assumed" }));
    await waitFor(async () => expect((await a.getPass(1)).charges.find((c) => c.period === 3)).toMatchObject({ chargedOn: "2026-09-23", assumed: true }));
  });
});

describe("Expenses", () => {
  it("[AC-PAS-01.8] lists expenses, adds one to a visit, and removes one", async () => {
    const a = open("/passes/2/expenses?day=2026-12-12");
    const list = await screen.findByRole("list", { name: "Expenses" });
    expect(within(list).getByText("Parking")).toBeTruthy();
    expect(screen.getByText("$66.00 in extras")).toBeTruthy();
    expect((screen.getByLabelText("Attach to") as HTMLSelectElement).value).toBe("2026-12-12");
    await userEvent.click(screen.getByRole("radio", { name: "Other" }));
    await typeInto("Describe it", "Souvenir mug");
    await typeInto("Amount ($)", "14");
    await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(async () => expect((await a.getPass(2)).expenses.map((e) => [e.label, e.amountCents, e.visitDay])).toContainEqual(["Souvenir mug", 1400, "2026-12-12"]));
    expect(await screen.findByText("$80.00 in extras")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Remove Souvenir mug of $14.00" }));
    await waitFor(async () => expect((await a.getPass(2)).expenses).toHaveLength(2));
  });

  it("[AC-PAS-01.8] says what is wrong with an expense instead of saving it", async () => {
    open("/passes/2/expenses");
    await screen.findByRole("list", { name: "Expenses" });
    await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Type the amount");
  });
});
