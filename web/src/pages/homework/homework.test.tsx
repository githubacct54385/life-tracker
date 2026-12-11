import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { ApiProvider } from "../../api/ApiContext";
import type { Api } from "../../api/types";
import { createDemoApi } from "../../demo/demoApi";
import { CopyPlanPage } from "./CopyPlanPage";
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
          <Route path="/homework/:id/copy" element={<CopyPlanPage today={TODAY} />} />
          <Route path="/homework/:id" element={<PlanPage today={TODAY} />} />
        </Routes>
      </ApiProvider>
    </MemoryRouter>,
  );
  return a;
}
// The calendar is the way into a day: a day's button reads, for example, "9, Wed, Dec 9, today, 0 of 2".
const openDay = (label: string) => userEvent.click(screen.getByRole("button", { name: new RegExp(`, ${label}(,|$)`) }));
const openNov30 = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
  await openDay("Mon, Nov 30");
};
const typeInto = async (label: string, value: string) => {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  await userEvent.clear(input);
  await userEvent.type(input, value);
};

describe("Homework list", () => {
  it("[AC-HWK-01.1] lists the plans with their dates and links to each, and offers a new plan", async () => {
    open("/homework");
    const list = await screen.findByRole("list", { name: "Current plans" });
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

describe("Homework list: current and finished plans (HWK-03)", () => {
  it("[AC-HWK-03.3] shows current plans first and finished plans below, each with its done, made up and owed counts", async () => {
    open("/homework");
    const current = await screen.findByRole("list", { name: "Current plans" });
    const finished = screen.getByRole("list", { name: "Finished plans" });
    expect(within(current).getByText("Winter packet")).toBeTruthy();
    expect(within(current).queryByText("Fall reading packet")).toBeNull();
    expect(within(finished).getByText("Fall reading packet")).toBeTruthy();
    expect(within(finished).getByText("7 days done, 1 made up, 2 owed")).toBeTruthy();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Current plans", "Finished plans"]);
  });

  it("[AC-HWK-03.3] a finished plan opens and shows all its marks, and can still be changed", async () => {
    open("/homework/2");
    expect(await screen.findByRole("heading", { name: "Fall reading packet" })).toBeTruthy();
    await userEvent.click(screen.getAllByRole("button", { name: /, done$|, done,/ })[0]!);
    expect(screen.getAllByDisplayValue("20 minutes").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Copy this plan" })).toBeTruthy();
  });

  it("[AC-HWK-03.3] says so when there is no finished plan yet, or no current plan", async () => {
    const base = api();
    const only = (finished: boolean) => async () => ({ plans: (await base.listHomeworkPlans()).plans.filter((p) => p.finished === finished) });
    open("/homework", api({ listHomeworkPlans: only(false) }));
    expect(await screen.findByText("No finished plans yet.")).toBeTruthy();
    cleanup();
    open("/homework", api({ listHomeworkPlans: only(true) }));
    expect(await screen.findByText(/No current plans/)).toBeTruthy();
  });

  it("[AC-HWK-03.1] each plan in the list has a Copy link to the copy form", async () => {
    open("/homework");
    const link = await screen.findByRole("link", { name: "Copy Fall reading packet" });
    expect(link.getAttribute("href")).toBe("/homework/2/copy");
  });
});

describe("Copy plan form (HWK-03)", () => {
  it("[AC-HWK-03.1] starts with the old plan's name, length and weekdays counted from today, lists the tasks that come across, and saves nothing yet", async () => {
    const a = open("/homework/1/copy");
    expect(await screen.findByRole("heading", { name: "Copy plan" })).toBeTruthy();
    expect((screen.getByLabelText("Plan name") as HTMLInputElement).value).toBe("Winter packet (copy)");
    expect((screen.getByLabelText("Start date") as HTMLInputElement).value).toBe(TODAY);
    expect((screen.getByLabelText("Due date") as HTMLInputElement).value).toBe("2026-12-20"); // the old plan lasted 11 days after its start
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) expect((screen.getByLabelText(day) as HTMLInputElement).checked).toBe(true);
    for (const day of ["Saturday", "Sunday"]) expect((screen.getByLabelText(day) as HTMLInputElement).checked).toBe(false);
    const tasks = screen.getByRole("region", { name: "Tasks that come across" });
    expect(within(tasks).getByText("Book log")).toBeTruthy();
    expect(within(tasks).getByText("Choice board: Reading, Writing, Math")).toBeTruthy();
    expect((await a.listHomeworkPlans()).plans).toHaveLength(2);
  });

  it("[AC-HWK-03.1] Make plan creates the copy with the tasks and no marks, and opens it", async () => {
    const a = open("/homework/1/copy");
    await screen.findByLabelText("Plan name");
    await typeInto("Plan name", "Spring packet");
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect(await screen.findByRole("heading", { name: "Spring packet" })).toBeTruthy();
    const plans = (await a.listHomeworkPlans()).plans;
    const copy = plans.find((p) => p.name === "Spring packet")!;
    expect(copy).toMatchObject({ owed: 0, done: 0, madeUp: 0, finished: false });
    const detail = await a.getHomeworkPlan(copy.id);
    expect(detail.tasks.map((t) => t.title)).toEqual(["Book log", "Choice board"]);
    expect(detail.marks).toEqual([]);
  });

  it("[AC-HWK-03.1] a due date before the start, or no day picked, is explained and nothing is created", async () => {
    const a = open("/homework/1/copy");
    await screen.findByLabelText("Plan name");
    await typeInto("Due date", "2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/due date cannot be before/i);
    await typeInto("Due date", "2026-12-20");
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await userEvent.click(screen.getByLabelText(day));
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/No day is covered/);
    expect((await a.listHomeworkPlans()).plans).toHaveLength(2);
  });

  it("[AC-HWK-03.2] a plan that is not there says not found, with a way back", async () => {
    open("/homework/99/copy");
    expect((await screen.findByRole("alert")).textContent).toMatch(/not found/i);
    expect(screen.getByRole("link", { name: "Back to Homework" })).toBeTruthy();
  });

  it("[AC-HWK-03.1] a very long name still fits the limit with (copy) added", async () => {
    const long = "x".repeat(80);
    const base = api();
    const a = api({ getHomeworkPlan: async (id) => ({ ...(await base.getHomeworkPlan(id)), plan: { ...(await base.getHomeworkPlan(id)).plan, name: long } }) });
    open("/homework/1/copy", a);
    const input = (await screen.findByLabelText("Plan name")) as HTMLInputElement;
    expect(input.value.length).toBe(80);
    expect(input.value.endsWith(" (copy)")).toBe(true);
  });

  it("[AC-HWK-03.5] in the public demo, Make plan says nothing can be changed and creates nothing", async () => {
    const a = createDemoApi({ now: () => new Date(2026, 11, 9, 12), readOnly: true });
    open("/homework/1/copy", a);
    await screen.findByLabelText("Plan name");
    await userEvent.click(screen.getByRole("button", { name: "Make plan" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((await a.listHomeworkPlans()).plans).toHaveLength(2);
  });
});

describe("Deleting a plan (HWK-03)", () => {
  it("[AC-HWK-03.4] asks first, Keep it deletes nothing, and Yes removes the plan and returns to the list", async () => {
    const a = open("/homework/2");
    await screen.findByRole("heading", { name: "Fall reading packet" });
    await userEvent.click(screen.getByRole("button", { name: "Delete plan" }));
    expect(screen.getByRole("alert").textContent).toMatch(/removed for good/);
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await a.listHomeworkPlans()).plans).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Delete plan" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete this plan" }));
    await waitFor(async () => expect((await a.listHomeworkPlans()).plans.map((p) => p.name)).toEqual(["Winter packet"]));
  });

  it("[AC-HWK-03.4][AC-HWK-03.5] in the public demo the delete changes nothing and says so", async () => {
    const a = createDemoApi({ now: () => new Date(2026, 11, 9, 12), readOnly: true });
    open("/homework/1", a);
    await screen.findByRole("heading", { name: "Winter packet" });
    await userEvent.click(screen.getByRole("button", { name: "Delete plan" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete this plan" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).not.toBe(""));
    expect((await a.listHomeworkPlans()).plans).toHaveLength(2);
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
    await openDay("Wed, Dec 9");
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByLabelText("Book log")).toBeTruthy();
    expect(screen.getByLabelText("Choice board")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /, Sat, Dec 5/ })).toBeNull(); // not in the pattern
    await openDay("Fri, Dec 11, break");
    expect(screen.queryByLabelText("Book log")).toBeNull();
    expect(screen.getByRole("button", { name: "Switch back on Fri, Dec 11" })).toBeTruthy();
  });

  it("[AC-HWK-01.6] types a title, picks a choice, changes it, and clears it", async () => {
    const a = open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await openDay("Wed, Dec 9");
    const day = screen.getByRole("region", { name: "Calendar" });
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
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await openDay("Thu, Dec 10");
    const day = screen.getByRole("region", { name: "Calendar" });
    expect((within(day).getByLabelText("Book log") as HTMLInputElement).disabled).toBe(true);
    expect(within(day).getByText(/has not come yet/)).toBeTruthy();
  });

  it("[AC-HWK-01.3] switches a day off and back on, and says no for a day with marks", async () => {
    open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await openDay("Thu, Dec 10");
    await userEvent.click(screen.getByRole("button", { name: "Switch off (break) Thu, Dec 10" }));
    expect(await screen.findByRole("button", { name: /, Thu, Dec 10, break/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Switch back on Thu, Dec 10" }));
    expect(await screen.findByRole("button", { name: /, Thu, Dec 10, not yet/ })).toBeTruthy();
    await openNov30();
    await userEvent.click(screen.getByRole("button", { name: "Switch off (break) Mon, Nov 30" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/has marked work/);
    expect(screen.getByRole("button", { name: "Switch off (break) Mon, Nov 30" })).toBeTruthy(); // still on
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

  it("adds a task to the pick-at-least-one group, and says so in the task list", async () => {
    const a = open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await userEvent.click(screen.getByRole("button", { name: "Add a task" }));
    await userEvent.type(screen.getByLabelText("Task name"), "Spelling");
    await userEvent.click(screen.getByRole("checkbox", { name: /pick at least one/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add task" }));
    await within(screen.getByRole("status")).findByText("Added Spelling.");
    expect((await a.getHomeworkPlan(1)).tasks.map((t) => [t.title, t.pickOne])).toEqual([["Book log", false], ["Choice board", false], ["Spelling", true]]);
    expect(screen.getByText(/Pick at least one/)).toBeTruthy();
  });

  it("[AC-HWK-01.7] a plan that is not there says not found, the same for every reason", async () => {
    open("/homework/99", api({ getHomeworkPlan: () => Promise.reject(new Error("API request failed with status 404")) }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/not found/);
  });

  it("[AC-HWK-01.6] says when a save fails", async () => {
    open("/homework/1", api({ setHomeworkMark: () => Promise.reject(new Error("down")) }));
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await openDay("Wed, Dec 9");
    await userEvent.selectOptions(screen.getByLabelText("Choice board"), "Math");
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
    for (const day of ["Wed, Dec 2", "Thu, Dec 3", "Fri, Dec 4", "Mon, Dec 7", "Tue, Dec 8"]) expect(screen.getByRole("button", { name: new RegExp(`, ${day}, (missed|partly done, still owed)`) })).toBeTruthy();
    for (const day of ["Tue, Dec 1", "Wed, Dec 9", "Thu, Dec 10"]) expect(screen.getByRole("button", { name: new RegExp(`, ${day}, (done|made up|today|not yet)`) })).toBeTruthy();
    await openDay("Wed, Dec 2");
    expect(screen.getByText(/Missed\./)).toBeTruthy(); // a flagged day stays where it is, and says so when opened
  });

  it("[AC-HWK-02.3] a day made up later says when", async () => {
    open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await openDay("Tue, Dec 1");
    expect(screen.getByText(/Made up on Tue, Dec 8/)).toBeTruthy();
    await openNov30();
    expect(screen.queryByText(/Made up on/)).toBeNull();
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
    open("/homework/1", api({ getHomeworkPlan: async () => ({ plan: { id: 1, name: "Fresh", startDate: TODAY, dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5] }, tasks: [{ id: 1, kind: "title", title: "Log", options: null, pickOne: false }], offDays: [], marks: [] }) }));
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
    await openDay("Mon, Dec 7");
    const monday = screen.getByRole("region", { name: "Calendar" });
    await userEvent.type(within(monday).getByLabelText("Book log", { exact: true }), "A made-up book");
    await userEvent.click(within(monday).getByRole("button", { name: "Save Book log for Mon, Dec 7" }));
    await within(monday).findByText(/Made up on Wed, Dec 9/); // the demo's clock says Wednesday
    expect(owedText()).toBe("Owed: 4 days");
    await userEvent.clear(within(monday).getByLabelText("Book log", { exact: true }));
    await userEvent.click(within(monday).getByRole("button", { name: "Save Book log for Mon, Dec 7" }));
    await within(monday).findByText(/Missed\./);
    expect(within(monday).queryByText(/Made up on/)).toBeNull();
    expect(owedText()).toBe("Owed: 5 days");
  });

  it("[AC-HWK-02.5] switching a missed day off takes it out of the count at once, and back on brings it back", async () => {
    open("/homework/1");
    await screen.findByRole("heading", { level: 1, name: "Winter packet" });
    await openDay("Wed, Dec 2");
    await userEvent.click(screen.getByRole("button", { name: "Switch off (break) Wed, Dec 2" }));
    await screen.findByRole("button", { name: /, Wed, Dec 2, break/ });
    expect(owedText()).toBe("Owed: 4 days");
    await userEvent.click(screen.getByRole("button", { name: "Switch back on Wed, Dec 2" }));
    await screen.findByRole("button", { name: /, Wed, Dec 2, missed/ });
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

describe("Plan calendar (HWK-05)", () => {
  it("[AC-HWK-05.2] is the first thing on the plan, with a days-done summary and each day's count", async () => {
    open("/homework/1");
    const heading = await screen.findByRole("heading", { name: "Calendar" });
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe("Calendar");
    expect(heading.closest("section")!.textContent).toMatch(/\d+ of \d+ days done/);
    expect(screen.getAllByRole("button", { name: /, \w{3}, Dec \d+, .*\d of \d$/ }).length).toBeGreaterThan(3);
  });

  it("[AC-HWK-05.3] opening a day shows its tasks, and saving a task there updates the day", async () => {
    open("/homework/1");
    await screen.findByRole("heading", { name: "Calendar" });
    const days = screen.getAllByRole("button", { name: /missed/ });
    expect(days.length).toBeGreaterThan(0);
    await userEvent.click(days[0]!);
    const calendar = screen.getByRole("heading", { name: "Calendar" }).closest("section")!;
    expect(within(calendar).getAllByRole("button", { name: /^Save /i }).length).toBeGreaterThan(0);
    expect(within(calendar).getByText(/Fill it in here to make it up/)).toBeTruthy();
  });
});

describe("Choice board one step at a time (HWK-06)", () => {
  // A plan with a required reading log and two categories in the "pick at least one" group.
  async function openGroupPlan() {
    const a = api();
    const made = await a.createHomeworkPlan({
      name: "Group plan", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5],
      tasks: [
        { kind: "title", title: "Reading log" },
        { kind: "choice", title: "Choice Board: Art", options: ["Make a map", "Create a flag"], pickOne: true },
        { kind: "choice", title: "Choice Board: Math", options: ["Add to 20", "Subtract to 20"], pickOne: true },
      ],
    });
    if (made.status !== "created") throw new Error("setup failed");
    render(
      <MemoryRouter initialEntries={[`/homework/${made.detail.plan.id}`]}>
        <ApiProvider api={a}>
          <Routes>
            <Route path="/homework/:id" element={<PlanPage today={TODAY} />} />
          </Routes>
        </ApiProvider>
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { level: 1, name: "Group plan" });
    await openDay("Wed, Dec 9");
    return a;
  }

  it("[AC-HWK-05.3] with nothing picked it asks which one, shows only that category's options, and Back returns to the list", async () => {
    await openGroupPlan();
    expect(screen.getByText("Which one do you want to do?")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Art" }));
    expect(screen.getByRole("radio", { name: "Make a map" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Math" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "‹ Back" }));
    expect(screen.getByRole("button", { name: "Math" })).toBeTruthy();
  });

  it("[AC-HWK-05.3] a pick collapses to one card, Add another brings the other categories back, and Change swaps the option", async () => {
    const a = await openGroupPlan();
    await userEvent.click(screen.getByRole("button", { name: "Art" }));
    await userEvent.click(screen.getByRole("radio", { name: "Create a flag" }));
    expect(await screen.findByText("Create a flag")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Math" })).toBeNull(); // condensed: no other categories
    await userEvent.click(screen.getByRole("button", { name: "+ Add another (extra credit)" }));
    await userEvent.click(screen.getByRole("button", { name: "Math" }));
    await userEvent.click(screen.getByRole("radio", { name: "Add to 20" }));
    await waitFor(async () => expect((await a.getHomeworkPlan(3)).marks.map((m) => m.value).sort()).toEqual(["Add to 20", "Create a flag"]));
    await userEvent.click(screen.getByRole("button", { name: "Change Art" }));
    await userEvent.click(screen.getByRole("radio", { name: "Make a map" }));
    await waitFor(async () => expect((await a.getHomeworkPlan(3)).marks.map((m) => m.value).sort()).toEqual(["Add to 20", "Make a map"]));
  });
});
