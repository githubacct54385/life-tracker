import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { addDays, checkPlanShape, daysBetween, HOMEWORK_LIMITS, WEEKDAY_NAMES, type PlanDetail } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { Button } from "../../ui/Button";
import { FailureText } from "../../ui/FailureText";
import { Skeleton } from "../../ui/Skeleton";
import { useBusy } from "../../ui/useBusy";
import { todayLocal } from "../giving/giftFormat";
import { Page } from "../Page";
import { PLAN_PROBLEMS } from "./homeworkFormat";

const inputClass = "w-full rounded-xl border border-line bg-card px-3 py-3 text-lg text-ink";
const label = "block font-bold text-ink";

const SUFFIX = " (copy)";
const copyName = (name: string) => (name.length + SUFFIX.length <= HOMEWORK_LIMITS.planName ? name : name.slice(0, HOMEWORK_LIMITS.planName - SUFFIX.length)) + SUFFIX;

/**
 * Homework > Copy a plan (HWK-03, AC-HWK-03.1). The form starts with the old plan's length and weekdays, counted from today. Only the tasks
 * (and a choice board's options) come across: no marks, no breaks. Nothing is saved until "Make plan".
 */
export function CopyPlanPage({ today = todayLocal() }: { today?: string } = {}) {
  const api = useApi();
  const navigate = useNavigate();
  const sourceId = Number(useParams().id);
  const [source, setSource] = useState<PlanDetail | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, track] = useBusy();

  useEffect(() => {
    let current = true;
    api
      .getHomeworkPlan(sourceId)
      .then((detail) => {
        if (!current) return;
        setSource(detail);
        setName(copyName(detail.plan.name));
        setDueDate(addDays(today, daysBetween(detail.plan.startDate, detail.plan.dueDate)));
        setWeekdays(detail.plan.weekdays);
        setState("ok");
      })
      .catch((error: unknown) => current && setState(error instanceof Error && /404|not found/i.test(error.message) ? "missing" : "failed"));
    return () => {
      current = false;
    };
  }, [api, sourceId, today]);

  const toggleDay = (day: number) => setWeekdays((list) => (list.includes(day) ? list.filter((d) => d !== day) : [...list, day]));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setProblem("Give the plan a name.");
    const shape = checkPlanShape({ startDate, dueDate, weekdays });
    if (shape) return setProblem(PLAN_PROBLEMS[shape]);
    setProblem(null);
    await track(async () => {
      try {
        const result = await api.copyHomeworkPlan(sourceId, { name: name.trim(), startDate, dueDate, weekdays });
        if (result.status === "created") return navigate(`/homework/${result.detail.plan.id}`);
        setProblem(result.status === "plan_limit" ? `You have ${HOMEWORK_LIMITS.maxPlans} plans, which is the most. Remove one first.` : "That plan is not valid. Check the dates and the days.");
      } catch {
        setProblem("__failed__");
      }
    });
  }

  if (state === "loading") return <Page title="Copy plan"><Skeleton lines={4} /></Page>;
  if (state !== "ok" || !source)
    return (
      <Page title="Copy plan">
        <p role="alert" className="text-ink">
          {state === "missing" ? "That plan was not found." : <FailureText fallback="Could not load this plan. Try again later." />}
        </p>
        <p className="mt-4"><Link to="/homework" className="text-gtext underline">Back to Homework</Link></p>
      </Page>
    );

  return (
    <Page title="Copy plan">
      <form className="space-y-5 text-ink" noValidate onSubmit={submit} aria-label="Copy plan">
        <p>Copying <strong>{source.plan.name}</strong>. The tasks come across. Nothing marked done and no breaks are copied. Nothing is saved until you tap Make plan.</p>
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
        </fieldset>
        <section aria-labelledby="copied-tasks">
          <h2 id="copied-tasks" className="text-xl font-bold">Tasks that come across</h2>
          <ul className="mt-2 space-y-2">
            {source.tasks.map((task) => (
              <li key={task.id} className="rounded-xl border border-line bg-sunk p-3">
                <span className="font-bold break-words">{task.title}</span>
                <span className="block text-sm">{task.kind === "choice" ? `Choice board: ${task.options.join(", ")}` : "Typed each day"}{task.pickOne ? " · Pick at least one" : ""}</span>
              </li>
            ))}
          </ul>
        </section>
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
