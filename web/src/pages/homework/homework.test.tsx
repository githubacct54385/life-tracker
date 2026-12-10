import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { ApiProvider } from "../../api/ApiContext";
import type { Api } from "../../api/types";
import { createDemoApi } from "../../demo/demoApi";
import { HomeworkPage } from "./HomeworkPage";
import { NewPlanPage } from "./NewPlanPage";
import { PlanPage } from "./PlanPage";

afterEach(cleanup);

// Synthetic only. The demo's "today" is Wednesday 2026-12-09; its plan runs 2026-11-30 to 2026-12-18, Monday to Friday.
const TODAY = "2026-12-09";
const api = (over: Partial<Api> = {}): Api => ({ ...createDemoApi({ now: () => new Date(2026, 11, 9, 12) }), ...over });

function open(path: string, a: Api = api()) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ApiProvider api={a}>
        <Routes>
          <Route path="/homework" element={<HomeworkPage />} />
          <Route path="/homework/new" element={<NewPlanPage today={TODAY} />} />
          <Route path="/homework/:id" element={<PlanPage today={TODAY} />} />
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

describe("Homework list", () => {
  it("[AC-HWK-01.1] lists the plans with their dates and links to each, and offers a new plan", async () => {
    open("/homework");
    const list = await screen.findByRole("list", { name: "Your plans" });
    expect(within(list).getByRole("link", { name: "Winter packet" }).getAttribute("href")).toBe("/homework/1");
    expect(screen.getByRole("link", { name: "New plan" }).getAttribute("href")).toBe("/homework/new");
  });

  it("[AC-HWK-01.1] says so when there are no plans, and when the list cannot be loaded", async () => {
    open("/homework", api({ listHomeworkPlans: async () => ({ plans: [] }) }));
    expect(await screen.findByText(/No plans yet/)).toBeTruthy();
    cleanup();
    open("/homework", api({ listHomeworkPlans: () => Promise.reject(new Error("down")) }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Could not load/);
  });
});

describe("New plan form", () => {
  it("[AC-HWK-01.7] tells the parent not to use a child's full name", () => {
    open("/homework/new");
    expect(screen.getByText(/do not type a child's full name/)).toBeTruthy();
  });

  it("[AC-HWK-01.2] needs a name, refuses a due date before the start, and refuses a pattern that covers no day, without saving", async () => {
    let saved = 0;
    open("/homework/new", api({ createHomeworkPlan: async () => { saved++; return { status: "plan_limit" }; } }));
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/name/);
    await typeInto("Plan name", "Spring packet");
    await typeInto("Task name", "Book log");
    await typeInto("Due date", "2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/before the start date/);
    await typeInto("Due date", "2026-12-12"); // Wed 9th to Sat 12th
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await userEvent.click(screen.getByRole("checkbox", { name: day }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Sunday" }));
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/No day is covered/);
    expect(saved).toBe(0);
  });

  it("[AC-HWK-01.4] a choice board needs two different options", async () => {
    open("/homework/new");
    await typeInto("Plan name", "Spring packet");
    await userEvent.selectOptions(screen.getByLabelText("Type"), "choice");
    await typeInto("Task name", "Choice board");
    await userEvent.type(screen.getByLabelText("Options, one on each line"), "Reading{Enter}reading");
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/options in task 1 must all be different/);
  });

  it("[AC-HWK-01.2][AC-HWK-01.4] makes the plan with two tasks and opens it", async () => {
    const a = open("/homework/new");
    await typeInto("Plan name", "Spring packet");
    await typeInto("Task name", "Book log");
    await userEvent.click(screen.getByRole("button", { name: "Add another task" }));
    await userEvent.type(screen.getAllByLabelText("Task name")[1]!, "Writing");
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    await screen.findByRole("heading", { level: 1, name: "Spring packet" });
    const plans = (await a.listHomeworkPlans()).plans;
    const made = plans.find((p) => p.name === "Spring packet")!;
    expect((await a.getHomeworkPlan(made.id)).tasks.map((t) => t.title)).toEqual(["Book log", "Writing"]);
  });

  it("[AC-HWK-01.2] says when the plan limit is reached and when saving fails", async () => {
    open("/homework/new", api({ createHomeworkPlan: async () => ({ status: "plan_limit" }) }));
    await typeInto("Plan name", "One more");
    await typeInto("Task name", "Log");
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/50 plans/);
    cleanup();
    open("/homework/new", api({ createHomeworkPlan: () => Promise.reject(new Error("down")) }));
    await typeInto("Plan name", "One more");
    await typeInto("Task name", "Log");
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Could not save/);
  });
});

describe("Plan page", () => {
  it("[AC-HWK-01.5] lists each covered day with the tasks, marks today, and shows a switched-off day as a break", async () => {
    const a = api();
    await a.setHomeworkOffDay(1, "2026-12-11", true);
    open("/homework/1", a);
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    const today = screen.getByRole("listitem", { name: "Wed, Dec 9" });
    expect(today.getAttribute("aria-current")).toBe("date");
    expect(within(today).getByText("Today")).toBeTruthy();
    expect(within(today).getByLabelText("Book log")).toBeTruthy();
    expect(within(today).getByLabelText("Choice board")).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Sat, Dec 5" })).toBeNull(); // not in the pattern
    const brk = screen.getByRole("listitem", { name: "Fri, Dec 11, break" });
    expect(within(brk).queryByLabelText("Book log")).toBeNull();
  });

  it("[AC-HWK-01.6] types a title, picks a choice, changes it, and clears it", async () => {
    const a = open("/homework/1");
    const day = await screen.findByRole("listitem", { name: "Wed, Dec 9" });
    await userEvent.type(within(day).getByLabelText("Book log"), "A made-up book");
    await userEvent.click(within(day).getByRole("button", { name: "Save Book log for Wed, Dec 9" }));
    await within(screen.getByRole("status")).findByText(/Saved Book log/);
    await userEvent.selectOptions(within(day).getByLabelText("Choice board"), "Writing");
    await waitFor(async () => expect((await a.getHomeworkPlan(1)).marks.filter((m) => m.day === TODAY).map((m) => m.value).sort()).toEqual(["A made-up book", "Writing"]));
    await userEvent.selectOptions(within(day).getByLabelText("Choice board"), "Math");
    await userEvent.clear(within(day).getByLabelText("Book log"));
    await userEvent.click(within(day).getByRole("button", { name: "Save Book log for Wed, Dec 9" }));
    await waitFor(async () => expect((await a.getHomeworkPlan(1)).marks.filter((m) => m.day === TODAY).map((m) => m.value)).toEqual(["Math"]));
  });

  it("[AC-HWK-01.6] a future day cannot be marked", async () => {
    open("/homework/1");
    const day = await screen.findByRole("listitem", { name: "Thu, Dec 10" });
    expect((within(day).getByLabelText("Book log") as HTMLInputElement).disabled).toBe(true);
    expect(within(day).getByText(/has not come yet/)).toBeTruthy();
  });

  it("[AC-HWK-01.3] switches a day off and back on, and says no for a day with marks", async () => {
    open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await userEvent.click(screen.getByRole("button", { name: "Switch off (break) Thu, Dec 10" }));
    expect(await screen.findByRole("listitem", { name: "Thu, Dec 10, break" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Switch back on Thu, Dec 10" }));
    expect(await screen.findByRole("listitem", { name: "Thu, Dec 10" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Switch off (break) Mon, Nov 30" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/has marked work/);
    expect(screen.getByRole("listitem", { name: "Mon, Nov 30" })).toBeTruthy();
  });

  it("[AC-HWK-01.4] adds, renames, reorders and removes tasks, but will not remove one with marks", async () => {
    const a = open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await userEvent.click(screen.getByRole("button", { name: "Add a task" }));
    await userEvent.type(screen.getByLabelText("Task name"), "Spelling");
    await userEvent.click(screen.getByRole("button", { name: "Add task" }));
    await within(screen.getByRole("status")).findByText("Added Spelling.");
    await userEvent.click(screen.getByRole("button", { name: "Move up Spelling" }));
    await waitFor(async () => expect((await a.getHomeworkPlan(1)).tasks.map((t) => t.title)).toEqual(["Book log", "Spelling", "Choice board"]));
    await userEvent.click(screen.getByRole("button", { name: "Rename Spelling" }));
    await userEvent.clear(screen.getByLabelText("New name for Spelling"));
    await userEvent.type(screen.getByLabelText("New name for Spelling"), "Word list");
    await userEvent.click(within(screen.getByRole("form", { name: "Rename Spelling" })).getByRole("button", { name: "Save" }));
    await within(screen.getByRole("status")).findByText("Task renamed.");
    await userEvent.click(screen.getByRole("button", { name: "Remove Word list" }));
    await within(screen.getByRole("status")).findByText("Removed Word list.");
    await userEvent.click(screen.getByRole("button", { name: "Remove Book log" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/has marked work, so it cannot be removed/);
  });

  it("[AC-HWK-01.7] a plan that is not there says not found, the same for every reason", async () => {
    open("/homework/99", api({ getHomeworkPlan: () => Promise.reject(new Error("API request failed with status 404")) }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/not found/);
  });

  it("[AC-HWK-01.6] says when a save fails", async () => {
    open("/homework/1", api({ setHomeworkMark: () => Promise.reject(new Error("down")) }));
    const day = await screen.findByRole("listitem", { name: "Wed, Dec 9" });
    await userEvent.selectOptions(within(day).getByLabelText("Choice board"), "Math");
    expect((await screen.findByRole("status")).textContent).toMatch(/did not save/);
  });

  it("[AC-HWK-01.8] renames the plan", async () => {
    open("/homework/1");
    await userEvent.click(await screen.findByRole("button", { name: "Rename plan" }));
    await typeInto("Plan name", "Holiday packet");
    await userEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Holiday packet" })).toBeTruthy();
  });
});
