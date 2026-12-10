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

describe("Plan page: missed days, owed and the warning (HWK-02)", () => {
  // The demo plan runs Mon Nov 30 to Fri Dec 11, Monday to Friday. Dec 1 was made up on Dec 8, Nov 30 was done on time, and today (Wed Dec 9) is covered.
  const owedText = () => screen.getByText("Owed:").parentElement!.textContent;
  const warning = () => screen.queryByText(/Not enough time/);

  it("[AC-HWK-02.1][AC-HWK-02.2] flags each past day with a task not done as missed, never today or later, and shows the owed count at the top", async () => {
    open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    expect(owedText()).toBe("Owed: 5 days");
    for (const day of ["Wed, Dec 2", "Thu, Dec 3", "Fri, Dec 4", "Mon, Dec 7", "Tue, Dec 8"]) expect(within(screen.getByRole("listitem", { name: day })).getByText(/Missed, owed/)).toBeTruthy();
    for (const day of ["Mon, Nov 30", "Tue, Dec 1", "Wed, Dec 9", "Thu, Dec 10"]) expect(within(screen.getByRole("listitem", { name: day })).queryByText(/Missed, owed/)).toBeNull();
    expect(screen.getByRole("listitem", { name: "Wed, Dec 2" })).toBeTruthy(); // a flagged day stays where it is
  });

  it("[AC-HWK-02.3] a day made up later says when", async () => {
    open("/homework/1");
    const day = await screen.findByRole("listitem", { name: "Tue, Dec 1" });
    expect(within(day).getByText("Made up on Tue, Dec 8")).toBeTruthy();
    expect(within(screen.getByRole("listitem", { name: "Mon, Nov 30" })).queryByText(/Made up/)).toBeNull();
  });

  it("[AC-HWK-02.4][AC-HWK-02.6] warns in words (the demo plan shows a missed day, an owed count and the warning) and an icon with both numbers when more is owed than there are covered days left, and not when it fits", async () => {
    const a = open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    const note = warning()!;
    expect(note.textContent).toBe("Not enough time: 5 days owed, 3 covered days left.");
    expect(note.parentElement!.querySelector("svg")).toBeTruthy();
    expect(screen.getByText(/3 covered days left, counting today/)).toBeTruthy();
    cleanup();
    for (const day of ["2026-12-02", "2026-12-03", "2026-12-04"]) for (const taskId of [1, 2]) await a.setHomeworkMark(1, { taskId, day, value: taskId === 1 ? "A made-up book" : "Math" });
    open("/homework/1", a);
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    expect(owedText()).toBe("Owed: 2 days");
    expect(warning()).toBeNull();
  });

  it("[AC-HWK-02.4] after the due date what is owed is overdue, with no covered-days-left wording", async () => {
    render(
      <MemoryRouter initialEntries={["/homework/1"]}>
        <ApiProvider api={api()}>
          <Routes>
            <Route path="/homework/:id" element={<PlanPage today="2026-12-14" />} />
          </Routes>
        </ApiProvider>
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    expect(screen.getByText(/Overdue: 8 days were not made up by the due date, Dec 11, 2026/)).toBeTruthy();
    expect(warning()).toBeNull();
    expect(screen.queryByText(/covered days left/)).toBeNull();
  });

  it("[AC-HWK-02.1][AC-HWK-02.2] nothing owed: says so, with no warning", async () => {
    open("/homework/1", api({ getHomeworkPlan: async () => ({ plan: { id: 1, name: "Fresh", startDate: TODAY, dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5] }, tasks: [{ id: 1, kind: "title", title: "Log", options: null }], offDays: [], marks: [] }) }));
    await screen.findByRole("heading", { level: 1, name: "Fresh" });
    expect(owedText()).toBe("Owed: 0 days (nothing to catch up)");
    expect(warning()).toBeNull();
  });

  it("[AC-HWK-02.3][AC-HWK-02.5] a missed day is made up from a weekend, the count drops at once, and clearing a mark on it makes it owed again", async () => {
    const a = api();
    const plan = await a.createHomeworkPlan({ name: "Two weeks", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5], tasks: [{ kind: "title", title: "Book log" }] });
    if (plan.status !== "created") throw new Error("setup failed");
    render(
      <MemoryRouter initialEntries={[`/homework/${plan.detail.plan.id}`]}>
        <ApiProvider api={a}>
          <Routes>
            <Route path="/homework/:id" element={<PlanPage today="2026-12-12" />} />
          </Routes>
        </ApiProvider>
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { level: 1, name: "Two weeks" });
    expect(owedText()).toBe("Owed: 5 days"); // Saturday: Mon to Fri all missed, and today is not a covered day
    const monday = screen.getByRole("listitem", { name: "Mon, Dec 7" });
    await userEvent.type(within(monday).getByLabelText("Book log", { exact: true }), "A made-up book");
    await userEvent.click(within(monday).getByRole("button", { name: "Save Book log for Mon, Dec 7" }));
    await within(monday).findByText("Made up on Wed, Dec 9"); // the demo's clock says Wednesday
    expect(owedText()).toBe("Owed: 4 days");
    await userEvent.clear(within(monday).getByLabelText("Book log", { exact: true }));
    await userEvent.click(within(monday).getByRole("button", { name: "Save Book log for Mon, Dec 7" }));
    await within(monday).findByText(/Missed, owed/);
    expect(within(monday).queryByText(/Made up on/)).toBeNull();
    expect(owedText()).toBe("Owed: 5 days");
  });

  it("[AC-HWK-02.5] switching a missed day off takes it out of the count at once, and back on brings it back", async () => {
    open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await userEvent.click(screen.getByRole("button", { name: "Switch off (break) Wed, Dec 2" }));
    await screen.findByRole("listitem", { name: "Wed, Dec 2, break" });
    expect(owedText()).toBe("Owed: 4 days");
    await userEvent.click(screen.getByRole("button", { name: "Switch back on Wed, Dec 2" }));
    await screen.findByRole("listitem", { name: "Wed, Dec 2" });
    expect(owedText()).toBe("Owed: 5 days");
  });

  it("[AC-HWK-02.1][AC-HWK-02.5] the person's own day decides what is missed: the same plan one day later has one more missed day", async () => {
    const at = async (today: string) => {
      render(
        <MemoryRouter initialEntries={["/homework/1"]}>
          <ApiProvider api={api()}>
            <Routes>
              <Route path="/homework/:id" element={<PlanPage today={today} />} />
            </Routes>
          </ApiProvider>
        </MemoryRouter>,
      );
      await screen.findByRole("heading", { level: 1, name: "Winter packet" });
      const text = owedText();
      cleanup();
      return text;
    };
    expect(await at("2026-12-09")).toBe("Owed: 5 days");
    expect(await at("2026-12-10")).toBe("Owed: 6 days");
  });
});
