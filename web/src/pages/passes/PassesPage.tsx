import { useEffect, useState } from "react";
import { Link } from "react-router";
import { formatCents, type PassSummary } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { FailureText } from "../../ui/FailureText";
import { Icon } from "../../ui/Icon";
import { Skeleton } from "../../ui/Skeleton";
import { Page } from "../Page";
import { BILLING_LABEL, describePeople, formatDate, formatMonthDay } from "./passesFormat";

export const primaryLink = "inline-flex min-h-11 items-center justify-center rounded-xl bg-g700 px-4 py-3 font-bold text-white";

/** Passes (PAS-01): memberships and season passes, active ones first, with what each visit has cost so far. */
export function PassesPage() {
  const api = useApi();
  const [passes, setPasses] = useState<PassSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    api
      .listPasses()
      .then((r) => current && setPasses(r.passes))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [api]);

  return (
    <Page title="Passes">
      <p>Track what a membership or season pass costs, and what each visit works out to.</p>
      <p className="mt-4">
        <Link to="/passes/new" className={primaryLink}>
          Add pass
        </Link>
      </p>
      {failed && (
        <p role="alert" className="mt-4 text-ink">
          <FailureText fallback="Could not load your passes. Try again later." />
        </p>
      )}
      {!failed && passes === null && <Skeleton lines={3} className="mt-4" />}
      {passes && passes.length === 0 && <p className="mt-4">No passes yet. Add one to get started.</p>}
      {passes && passes.length > 0 && (
        <>
          <PassGroup heading="Active passes" passes={passes.filter((p) => p.active)} empty="No active passes." />
          <PassGroup heading="Ended passes" passes={passes.filter((p) => !p.active)} empty="No ended passes yet." />
        </>
      )}
    </Page>
  );
}

function PassGroup({ heading, passes, empty }: { heading: string; passes: PassSummary[]; empty: string }) {
  const id = heading.toLowerCase().replace(/\s+/g, "-");
  return (
    <section aria-labelledby={id} className="mt-6 text-ink">
      <h2 id={id} className="text-xl font-bold">{heading}</h2>
      {passes.length === 0 ? (
        <p className="mt-2">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-3" aria-label={heading}>
          {passes.map((pass) => (
            <li key={pass.id} className="relative rounded-xl border border-line bg-card p-4 text-ink hover:border-g300 focus-within:border-g500">
              <div className="flex items-start justify-between gap-2">
                <Link to={`/passes/${pass.id}`} className="-my-2 block rounded-md py-2 font-bold break-words after:absolute after:inset-0 after:rounded-xl">
                  {pass.name}
                </Link>
                <span className="flex-none rounded-md border-2 border-g700 bg-g100 px-2 text-xs font-bold text-ink">{BILLING_LABEL[pass.billing]}</span>
              </div>
              <p className="text-sm text-muted">
                {describePeople(pass.people)} · started {formatDate(pass.startDate)}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">{pass.costPerVisitCents === null ? "No visits yet" : `${formatCents(pass.costPerVisitCents)} / visit`}</p>
                {!pass.active && <span className="rounded-md border-2 border-ink bg-sunk px-2 text-xs font-bold text-ink">Ended {formatDate(pass.endDate!)}</span>}
                {pass.active && pass.renewsSoon && (
                  <span className="inline-flex items-center gap-1 rounded-md border-2 border-dashed border-ink bg-sunk px-2 text-xs font-bold text-ink">
                    <Icon name="warning" className="size-3" /> Renews soon · {formatMonthDay(pass.renewsOn!)}
                  </span>
                )}
                {pass.active && !pass.renewsSoon && pass.renewsOn && <span className="text-sm text-muted">Renews {formatDate(pass.renewsOn)}</span>}
              </div>
              <p className="text-sm text-muted">
                {pass.visits} {pass.visits === 1 ? "visit" : "visits"} · {formatCents(pass.paidCents)} paid
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
