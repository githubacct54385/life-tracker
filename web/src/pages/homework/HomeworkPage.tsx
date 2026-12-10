import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { HomeworkPlanSummary } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { FailureText } from "../../ui/FailureText";
import { Skeleton } from "../../ui/Skeleton";
import { Page } from "../Page";
import { describeCounts, describeWeekdays, formatFullDate } from "./homeworkFormat";

export const primaryLink = "inline-flex min-h-11 items-center justify-center rounded-xl bg-g700 px-4 py-3 font-bold text-white";

/** Homework (HWK-01): the person's plans, and a way to make a new one. */
export function HomeworkPage() {
  const api = useApi();
  const [plans, setPlans] = useState<HomeworkPlanSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    api
      .listHomeworkPlans()
      .then((r) => current && setPlans(r.plans))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [api]);

  return (
    <Page title="Homework">
      <p>Make a plan with daily tasks, then tick off what was done each day.</p>
      <p className="mt-4">
        <Link to="/homework/new" className={primaryLink}>
          New plan
        </Link>
      </p>
      {failed && (
        <p role="alert" className="mt-4 text-ink">
          <FailureText fallback="Could not load your plans. Try again later." />
        </p>
      )}
      {!failed && plans === null && <Skeleton lines={3} className="mt-4" />}
      {plans && plans.length === 0 && <p className="mt-4">No plans yet. Make one to get started.</p>}
      {plans && plans.length > 0 && (
        <>
          <PlanGroup heading="Current plans" plans={plans.filter((p) => !p.finished)} empty="No current plans. Copy a finished plan to start a new one." />
          <PlanGroup heading="Finished plans" plans={plans.filter((p) => p.finished)} empty="No finished plans yet." />
        </>
      )}
    </Page>
  );
}

/** One group of the list (HWK-03): each plan opens its page, shows its counts, and can be copied into a new plan. */
function PlanGroup({ heading, plans, empty }: { heading: string; plans: HomeworkPlanSummary[]; empty: string }) {
  const id = heading.toLowerCase().replace(/\s+/g, "-");
  return (
    <section aria-labelledby={id} className="mt-6 text-ink">
      <h2 id={id} className="text-xl font-bold">{heading}</h2>
      {plans.length === 0 ? (
        <p className="mt-2">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-3" aria-label={heading}>
          {plans.map((plan) => (
            <li key={plan.id} className="relative rounded-xl border border-line bg-card p-4 text-ink hover:border-g300 focus-within:border-g500">
              <Link to={`/homework/${plan.id}`} className="-my-2 block rounded-md py-2 font-bold break-words after:absolute after:inset-0 after:rounded-xl">
                {plan.name}
              </Link>
              <p className="text-sm text-muted">
                {formatFullDate(plan.startDate)} to {formatFullDate(plan.dueDate)} · {describeWeekdays(plan.weekdays)}
              </p>
              <p className="text-sm">{describeCounts(plan)}</p>
              <Link to={`/homework/${plan.id}/copy`} aria-label={`Copy ${plan.name}`} className="relative z-10 -mb-2 inline-flex min-h-11 items-center text-gtext underline">
                Copy
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
