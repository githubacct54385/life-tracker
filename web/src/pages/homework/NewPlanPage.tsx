import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { addDays, checkPlanShape, HOMEWORK_LIMITS, WEEKDAY_NAMES, type TaskInput } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { Button } from "../../ui/Button";
import { FailureText } from "../../ui/FailureText";
import { useBusy } from "../../ui/useBusy";
import { todayLocal } from "../giving/giftFormat";
import { Page } from "../Page";
import { PLAN_PROBLEMS } from "./homeworkFormat";

const inputClass = "w-full rounded-xl border border-line bg-card px-3 py-3 text-lg text-ink";
const label = "block font-bold text-ink";

interface DraftTask {
  key: number;
  kind: "title" | "choice";
  title: string;
  options: string;
  pickOne: boolean;
}

/** The task as the server wants it, or a sentence saying what is wrong with it. */
function toTask(draft: DraftTask, position: number): TaskInput | string {
  const title = draft.title.trim();
  if (!title) return `Task ${position} needs a name.`;
  if (draft.kind === "title") return { kind: "title", title, pickOne: draft.pickOne };
  const options = draft.options.split("\n").map((o) => o.trim()).filter(Boolean);
  if (options.length < HOMEWORK_LIMITS.minOptions) return `Task ${position} needs at least ${HOMEWORK_LIMITS.minOptions} options, one on each line.`;
  if (options.length > HOMEWORK_LIMITS.maxOptions) return `Task ${position} can have at most ${HOMEWORK_LIMITS.maxOptions} options.`;
  if (options.some((o) => o.length > HOMEWORK_LIMITS.optionLength)) return `Each option in task ${position} can be at most ${HOMEWORK_LIMITS.optionLength} characters.`;
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return `The options in task ${position} must all be different.`;
  return { kind: "choice", title, options, pickOne: draft.pickOne };
}

/** Homework > New plan (HWK-01, AC-HWK-01.2, AC-HWK-01.4). The server checks everything again. */
export function NewPlanPage({ today = todayLocal() }: { today?: string } = {}) {
  const api = useApi();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [dueDate, setDueDate] = useState(addDays(today, 13));
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [tasks, setTasks] = useState<DraftTask[]>([{ key: 1, kind: "title", title: "", options: "", pickOne: false }]);
  const [nextKey, setNextKey] = useState(2);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, track] = useBusy();

  const toggleDay = (day: number) => setWeekdays((current) => (current.includes(day) ? current.filter((d) => d !== day) : [...current, day]));
  const change = (key: number, patch: Partial<DraftTask>) => setTasks((current) => current.map((t) => (t.key === key ? { ...t, ...patch } : t)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setProblem("Give the plan a name.");
    const shape = checkPlanShape({ startDate, dueDate, weekdays });
    if (shape) return setProblem(PLAN_PROBLEMS[shape]);
    const built = tasks.map((t, i) => toTask(t, i + 1));
    const bad = built.find((t): t is string => typeof t === "string");
    if (bad) return setProblem(bad);
    setProblem(null);
    await track(async () => {
      try {
        const result = await api.createHomeworkPlan({ name: name.trim(), startDate, dueDate, weekdays, tasks: built as TaskInput[] });
        if (result.status === "created") return navigate(`/homework/${result.detail.plan.id}`);
        setProblem(result.status === "plan_limit" ? `You have ${HOMEWORK_LIMITS.maxPlans} plans, which is the most. Remove one first.` : "That plan is not valid. Check the dates and the days.");
      } catch {
        setProblem("__failed__");
      }
    });
  }

  return (
    <Page title="New plan">
      <form className="space-y-5 text-ink" noValidate onSubmit={submit} aria-label="New plan">
        <p>Use a nickname or a plan name only. Please do not type a child&apos;s full name: the app has no need for it.</p>
        <div>
          <label className={label} htmlFor="plan-name">Plan name</label>
          <input id="plan-name" className={inputClass} value={name} maxLength={HOMEWORK_LIMITS.planName} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="plan-start">Start date</label>
            <input id="plan-start" type="date" className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="plan-due">Due date</label>
            <input id="plan-due" type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        </div>
        <fieldset>
          <legend className={label}>Days homework is done</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 0].map((day) => (
              <label key={day} className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3">
                <input type="checkbox" className="size-5" checked={weekdays.includes(day)} onChange={() => toggleDay(day)} />
                {WEEKDAY_NAMES[day]}
              </label>
            ))}
          </div>
          <p className="mt-1 text-sm">You can switch off single dates (a break) on the plan page.</p>
        </fieldset>
        <fieldset className="space-y-3">
          <legend className={label}>Daily tasks</legend>
          {tasks.map((task, index) => (
            <div key={task.key} className="space-y-3 rounded-xl border border-line bg-sunk p-3">
              <p className="font-bold">Task {index + 1}</p>
              <div>
                <label className={label} htmlFor={`task-${task.key}-kind`}>Type</label>
                <select id={`task-${task.key}-kind`} className={inputClass} value={task.kind} onChange={(e) => change(task.key, { kind: e.target.value as DraftTask["kind"] })}>
                  <option value="title">Title (typed each day)</option>
                  <option value="choice">Choice board (pick one option)</option>
                </select>
              </div>
              <div>
                <label className={label} htmlFor={`task-${task.key}-title`}>Task name</label>
                <input id={`task-${task.key}-title`} className={inputClass} value={task.title} maxLength={HOMEWORK_LIMITS.taskTitle} autoComplete="off" onChange={(e) => change(task.key, { title: e.target.value })} />
              </div>
              {task.kind === "choice" && (
                <div>
                  <label className={label} htmlFor={`task-${task.key}-options`}>Options, one on each line</label>
                  <textarea id={`task-${task.key}-options`} rows={4} className={inputClass} value={task.options} onChange={(e) => change(task.key, { options: e.target.value })} />
                </div>
              )}
              <div>
                <label className="flex items-center gap-2 font-bold text-ink">
                  <input type="checkbox" className="size-5" checked={task.pickOne} onChange={() => change(task.key, { pickOne: !task.pickOne })} />
                  Counts toward "pick at least one"
                </label>
                <p className="text-sm text-muted">A day is done when every other task is done and at least one task marked like this is.</p>
              </div>
              {tasks.length > 1 && (
                <Button variant="ghost" aria-label={`Remove task ${index + 1}`} onClick={() => setTasks((current) => current.filter((t) => t.key !== task.key))}>
                  Remove task {index + 1}
                </Button>
              )}
            </div>
          ))}
          {tasks.length < HOMEWORK_LIMITS.maxTasks && (
            <Button
              variant="ghost"
              onClick={() => {
                setTasks((current) => [...current, { key: nextKey, kind: "title", title: "", options: "", pickOne: false }]);
                setNextKey((k) => k + 1);
              }}
            >
              Add another task
            </Button>
          )}
        </fieldset>
        {problem && (
          <p role="alert" className="font-bold text-ink">
            {problem === "__failed__" ? <FailureText fallback="Could not save the plan. Try again." /> : problem}
          </p>
        )}
        <Button type="submit" busy={busy}>Make plan</Button>
      </form>
    </Page>
  );
}
