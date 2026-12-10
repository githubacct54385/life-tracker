import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { HOMEWORK_LIMITS, homeworkProgress, planCalendar, type DayState, type HomeworkTask, type PlanDetail } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { FailureText } from "../../ui/FailureText";
import { Skeleton } from "../../ui/Skeleton";
import { todayLocal } from "../giving/giftFormat";
import { Page } from "../Page";
import { describeWeekdays, formatDay, formatFullDate } from "./homeworkFormat";

const inputClass = "w-full rounded-xl border border-line bg-card px-3 py-3 text-lg text-ink";
const textButton = "inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-gtext underline";
const label = "block font-bold text-ink";

type Mark = PlanDetail["marks"][number];
const markKey = (taskId: number, day: string) => `${taskId}|${day}`;

const MARK_REFUSALS = {
  bad_choice: "That is not one of the options on this choice board.",
  future_day: "This day has not come yet, so it cannot be marked.",
  not_a_plan_day: "This day is not part of the plan.",
} as const;

/** One task on one day: a text box for a title task, a list for a choice board. A blank value clears it. */
function MarkControl({ task, day, value, disabled, onSave }: { task: HomeworkTask; day: string; value: string; disabled: boolean; onSave: (task: HomeworkTask, day: string, value: string) => Promise<void> }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const id = `mark-${task.id}-${day}`;
  if (task.kind === "choice") {
    return (
      <div>
        <label className="block text-sm font-bold text-ink" htmlFor={id}>{task.title}</label>
        <select id={id} className={inputClass} value={value} disabled={disabled} onChange={(e) => void onSave(task, day, e.target.value)}>
          <option value="">Not done</option>
          {task.options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void onSave(task, day, text);
      }}
    >
      <div className="min-w-0 flex-1">
        <label className="block text-sm font-bold text-ink" htmlFor={id}>{task.title}</label>
        <input id={id} className={inputClass} value={text} maxLength={HOMEWORK_LIMITS.markValue} autoComplete="off" disabled={disabled} onChange={(e) => setText(e.target.value)} />
      </div>
      <Button type="submit" variant="ghost" disabled={disabled || text.trim() === value} aria-label={`Save ${task.title} for ${formatDay(day)}`}>Save</Button>
    </form>
  );
}

/** Homework > a plan (HWK-01): the tasks, the covered days, breaks, and marking. `today` is a prop only so tests can fix the date. */
export function PlanPage({ today = todayLocal() }: { today?: string } = {}) {
  const api = useApi();
  const planId = Number(useParams().id);
  const navigate = useNavigate();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [detail, setDetail] = useState<PlanDetail | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");
  const [message, setMessage] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [newTask, setNewTask] = useState<{ kind: "title" | "choice"; title: string; options: string; pickOne: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await api.getHomeworkPlan(planId));
      setState("ok");
    } catch (error) {
      // A plan that is not there, or that belongs to someone else, is "not found" for everyone alike.
      setState(error instanceof Error && /404|not found/i.test(error.message) ? "missing" : "failed");
    }
  }, [api, planId]);
  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a change, then says what happened. A refusal is a sentence, not a crash. */
  async function act(run: () => Promise<string | void>) {
    try {
      setMessage((await run()) ?? "");
    } catch {
      setMessage("__failed__");
    }
  }

  const saveMark = (task: HomeworkTask, day: string, value: string) =>
    act(async () => {
      const result = await api.setHomeworkMark(planId, { taskId: task.id, day, value: value.trim() });
      if (result.status !== "ok") return MARK_REFUSALS[result.status];
      setDetail((d) => {
        if (!d) return d;
        const others = d.marks.filter((m) => !(m.taskId === task.id && m.day === day));
        return { ...d, marks: result.mark ? [...others, result.mark] : others };
      });
      return result.mark ? `Saved ${task.title} for ${formatDay(day)}.` : `Cleared ${task.title} for ${formatDay(day)}.`;
    });

  const setOff = (day: string, off: boolean) =>
    act(async () => {
      const result = await api.setHomeworkOffDay(planId, day, off);
      if (result === "day_has_marks") return `${formatDay(day)} has marked work. Clear the marks first, then switch the day off.`;
      if (result === "not_a_plan_day") return "That date is not part of the plan.";
      await load();
      return off ? `${formatDay(day)} is switched off.` : `${formatDay(day)} is back on.`;
    });

  if (state === "loading") return <Page title="Homework"><Skeleton lines={4} /></Page>;
  if (state === "failed" || !detail)
    return (
      <Page title="Homework">
        <p role="alert" className="text-ink">
          {state === "missing" ? "That plan was not found." : <FailureText fallback="Could not load this plan. Try again later." />}
        </p>
        <p className="mt-4"><Link to="/homework" className="text-gtext underline">Back to Homework</Link></p>
      </Page>
    );

  const { plan, tasks, offDays, marks } = detail;
  const values = new Map(marks.map((m: Mark) => [markKey(m.taskId, m.day), m.value]));
  const hasMarks = (taskId: number) => marks.some((m) => m.taskId === taskId);
  const days = planCalendar(plan, offDays).filter((d) => d.inPattern);
  // Worked out from what is stored each time, so a mark, a break or a new day changes it at once (HWK-02).
  const progress = homeworkProgress(plan, offDays, tasks.map((t) => t.id), marks, today, tasks.filter((t) => t.pickOne).map((t) => t.id));
  const stateOf = new Map<string, { state: DayState; madeUpOn?: string }>(progress.days.map((d) => [d.date, d]));

  const move = (index: number, by: -1 | 1) =>
    act(async () => {
      const ids = tasks.map((t) => t.id);
      const target = index + by;
      if (target < 0 || target >= ids.length) return;
      [ids[index], ids[target]] = [ids[target]!, ids[index]!];
      setDetail({ ...detail, tasks: await api.reorderHomeworkTasks(planId, ids) });
    });

  async function addTask(event: FormEvent) {
    event.preventDefault();
    if (!newTask) return;
    const title = newTask.title.trim();
    const options = newTask.options.split("\n").map((o) => o.trim()).filter(Boolean);
    if (!title) return setMessage("Give the task a name.");
    if (newTask.kind === "choice" && (options.length < HOMEWORK_LIMITS.minOptions || new Set(options.map((o) => o.toLowerCase())).size !== options.length))
      return setMessage(`A choice board needs at least ${HOMEWORK_LIMITS.minOptions} different options, one on each line.`);
    await act(async () => {
      const result = await api.addHomeworkTask(planId, newTask.kind === "title" ? { kind: "title", title, pickOne: newTask.pickOne } : { kind: "choice", title, options, pickOne: newTask.pickOne });
      if (result.status === "task_limit") return `A plan can have at most ${HOMEWORK_LIMITS.maxTasks} tasks.`;
      await load();
      setNewTask(null);
      return `Added ${title}.`;
    });
  }

  return (
    <Page title={plan.name}>
      <p className="text-sm">
        {formatFullDate(plan.startDate)} to {formatFullDate(plan.dueDate)} · {describeWeekdays(plan.weekdays)}
      </p>
      <p className="mt-2">
        <Link to="/homework" className="text-gtext underline">All plans</Link>
        {!renaming && (
          <button type="button" className={textButton} onClick={() => { setName(plan.name); setRenaming(true); }}>
            Rename plan
          </button>
        )}
        <Link to={`/homework/${planId}/copy`} className={textButton}>Copy this plan</Link>
        {!confirmingDelete && (
          <button type="button" className={textButton} onClick={() => setConfirmingDelete(true)}>
            Delete plan
          </button>
        )}
      </p>
      {confirmingDelete && (
        <div role="alert" className="mt-2 rounded-xl border border-line bg-sunk p-4 text-ink">
          <p>Delete this plan? Its tasks, breaks and everything marked on it are removed for good.</p>
          <div className="mt-3 flex gap-2">
            <Button
              type="button"
              onClick={() =>
                void act(async () => {
                  await api.deleteHomeworkPlan(planId);
                  navigate("/homework");
                })
              }
            >
              Yes, delete this plan
            </Button>
            <Button variant="ghost" type="button" onClick={() => setConfirmingDelete(false)}>
              Keep it
            </Button>
          </div>
        </div>
      )}
      {renaming && (
        <form
          aria-label="Rename plan"
          className="mt-2 space-y-2 text-ink"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            void act(async () => {
              await api.renameHomeworkPlan(planId, name.trim());
              await load();
              setRenaming(false);
              return "Plan renamed.";
            });
          }}
        >
          <label className={label} htmlFor="rename-plan">Plan name</label>
          <input id="rename-plan" className={inputClass} value={name} maxLength={HOMEWORK_LIMITS.planName} onChange={(e) => setName(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit">Save name</Button>
            <Button variant="ghost" onClick={() => setRenaming(false)}>Cancel</Button>
          </div>
        </form>
      )}

      <p role="status" className="mt-3 min-h-6 font-bold text-ink">
        {message === "__failed__" ? <FailureText fallback="That did not save. Try again." /> : message}
      </p>

      <section aria-labelledby="progress-heading" className="mt-2 rounded-xl border border-line bg-card p-3 text-ink">
        <h2 id="progress-heading" className="text-xl font-bold">Progress</h2>
        <p className="mt-1 text-lg">
          <strong>Owed:</strong> {progress.owed.length === 1 ? "1 day" : `${progress.owed.length} days`}
          {progress.owed.length === 0 && " (nothing to catch up)"}
        </p>
        {today <= plan.dueDate && (
          <p>
            {progress.daysLeft === 1 ? "1 covered day left" : `${progress.daysLeft} covered days left`}, counting today if it is covered, until {formatFullDate(plan.dueDate)}.
          </p>
        )}
        {progress.wontFit && (
          <p className="mt-2 flex items-start gap-2 rounded-lg border-2 border-ink p-2 font-bold">
            <Icon name="warning" className="mt-0.5 size-5 flex-none" />
            <span>
              Not enough time: {progress.owed.length === 1 ? "1 day owed" : `${progress.owed.length} days owed`}, {progress.daysLeft === 1 ? "1 covered day left" : `${progress.daysLeft} covered days left`}.
            </span>
          </p>
        )}
        {progress.overdue && (
          <p className="mt-2 flex items-start gap-2 rounded-lg border-2 border-ink p-2 font-bold">
            <Icon name="warning" className="mt-0.5 size-5 flex-none" />
            <span>
              Overdue: {progress.owed.length === 1 ? "1 day was" : `${progress.owed.length} days were`} not made up by the due date, {formatFullDate(plan.dueDate)}.
            </span>
          </p>
        )}
        {progress.owed.length > 0 && <p className="mt-1 text-sm">A missed day stays where it is. Mark its tasks on any day to make it up.</p>}
      </section>

      <section aria-labelledby="tasks-heading" className="mt-4 text-ink">
        <h2 id="tasks-heading" className="text-xl font-bold">Daily tasks</h2>
        <ul className="mt-2 divide-y divide-line">
          {tasks.map((task, index) => (
            <li key={task.id} className="py-2">
              <p className="font-bold break-words">{task.title} <span className="text-sm font-normal text-muted">{task.kind === "choice" ? `Choice board: ${task.options.join(", ")}` : "Title"}</span>{task.pickOne && <span className="text-sm font-normal text-muted"> · Pick at least one</span>}</p>
              <div className="flex flex-wrap">
                <TaskRename task={task} onRename={(title) => act(async () => { await api.renameHomeworkTask(planId, task.id, title); await load(); return "Task renamed."; })} />
                <button type="button" className={textButton} disabled={index === 0} aria-label={`Move up ${task.title}`} onClick={() => void move(index, -1)}>Move up</button>
                <button type="button" className={textButton} disabled={index === tasks.length - 1} aria-label={`Move down ${task.title}`} onClick={() => void move(index, 1)}>Move down</button>
                <button
                  type="button"
                  className={textButton}
                  aria-label={`Remove ${task.title}`}
                  onClick={() =>
                    void act(async () => {
                      const result = await api.removeHomeworkTask(planId, task.id);
                      if (result === "task_has_marks") return `${task.title} has marked work, so it cannot be removed. You can still rename it.`;
                      if (result === "last_task") return "A plan needs at least one task.";
                      await load();
                      return `Removed ${task.title}.`;
                    })
                  }
                >
                  Remove
                </button>
              </div>
              {hasMarks(task.id) && <p className="text-sm text-muted">Has marked work.</p>}
            </li>
          ))}
        </ul>
        {tasks.length < HOMEWORK_LIMITS.maxTasks && !newTask && (
          <Button variant="ghost" className="mt-2" onClick={() => setNewTask({ kind: "title", title: "", options: "", pickOne: false })}>Add a task</Button>
        )}
        {newTask && (
          <form aria-label="Add a task" className="mt-3 space-y-3 rounded-xl border border-line bg-sunk p-3" noValidate onSubmit={addTask}>
            <div>
              <label className={label} htmlFor="new-task-kind">Type</label>
              <select id="new-task-kind" className={inputClass} value={newTask.kind} onChange={(e) => setNewTask({ ...newTask, kind: e.target.value as "title" | "choice" })}>
                <option value="title">Title (typed each day)</option>
                <option value="choice">Choice board (pick one option)</option>
              </select>
            </div>
            <div>
              <label className={label} htmlFor="new-task-title">Task name</label>
              <input id="new-task-title" className={inputClass} value={newTask.title} maxLength={HOMEWORK_LIMITS.taskTitle} onChange={(e) => setNewTask({ ...newTask, title: e.target.value })} />
            </div>
            {newTask.kind === "choice" && (
              <div>
                <label className={label} htmlFor="new-task-options">Options, one on each line</label>
                <textarea id="new-task-options" rows={4} className={inputClass} value={newTask.options} onChange={(e) => setNewTask({ ...newTask, options: e.target.value })} />
              </div>
            )}
            <div>
              <label className="flex items-center gap-2 font-bold text-ink">
                <input type="checkbox" className="size-5" checked={newTask.pickOne} onChange={() => setNewTask({ ...newTask, pickOne: !newTask.pickOne })} />
                Counts toward "pick at least one"
              </label>
              <p className="text-sm text-muted">A day is done when every other task is done and at least one task marked like this is.</p>
            </div>
            <div className="flex gap-2">
              <Button type="submit">Add task</Button>
              <Button variant="ghost" onClick={() => setNewTask(null)}>Cancel</Button>
            </div>
          </form>
        )}
      </section>

      <section aria-labelledby="days-heading" className="mt-6 text-ink">
        <h2 id="days-heading" className="text-xl font-bold">Days</h2>
        <ul className="mt-2 space-y-3">
          {days.map((day) => {
            const isToday = day.date === today;
            const future = day.date > today;
            if (day.off)
              return (
                <li key={day.date} aria-label={`${formatDay(day.date)}, break`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-line p-3 text-muted">
                  <span>{formatDay(day.date)} · Break</span>
                  <button type="button" className={textButton} aria-label={`Switch back on ${formatDay(day.date)}`} onClick={() => void setOff(day.date, false)}>Switch back on</button>
                </li>
              );
            return (
              <li key={day.date} aria-label={formatDay(day.date)} aria-current={isToday ? "date" : undefined} className={`rounded-xl border p-3 ${isToday ? "border-g700 bg-g100" : "border-line bg-card"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold">
                    {formatDay(day.date)}
                    {isToday && <span className="ml-2 rounded-md bg-g700 px-2 py-0.5 text-sm text-white">Today</span>}
                    {stateOf.get(day.date)?.state === "missed" && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-md border-2 border-ink px-2 py-0.5 text-sm">
                        <Icon name="warning" className="size-4" />
                        Missed, owed
                      </span>
                    )}
                    {stateOf.get(day.date)?.state === "madeUp" && (
                      <span className="ml-2 rounded-md border border-line px-2 py-0.5 text-sm font-normal">Made up on {formatDay(stateOf.get(day.date)!.madeUpOn!)}</span>
                    )}
                  </h3>
                  <button type="button" className={textButton} aria-label={`Switch off (break) ${formatDay(day.date)}`} onClick={() => void setOff(day.date, true)}>Switch off (break)</button>
                </div>
                <div className="mt-2 space-y-3">
                  {tasks.map((task) => (
                    <MarkControl key={task.id} task={task} day={day.date} value={values.get(markKey(task.id, day.date)) ?? ""} disabled={future} onSave={saveMark} />
                  ))}
                  {future && <p className="text-sm text-muted">This day has not come yet.</p>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </Page>
  );
}

function TaskRename({ task, onRename }: { task: HomeworkTask; onRename: (title: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  if (!editing)
    return (
      <button type="button" className={textButton} aria-label={`Rename ${task.title}`} onClick={() => { setTitle(task.title); setEditing(true); }}>
        Rename
      </button>
    );
  return (
    <form
      aria-label={`Rename ${task.title}`}
      className="flex w-full flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        void onRename(title.trim()).then(() => setEditing(false));
      }}
    >
      <div className="min-w-0 flex-1">
        <label className="block text-sm font-bold text-ink" htmlFor={`rename-task-${task.id}`}>New name for {task.title}</label>
        <input id={`rename-task-${task.id}`} className={inputClass} value={title} maxLength={HOMEWORK_LIMITS.taskTitle} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <Button type="submit">Save</Button>
      <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
    </form>
  );
}
