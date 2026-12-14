import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { formatCents, passStats, visitWindow, type PassDetail, type PassPerson } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { Button } from "../../ui/Button";
import { FailureText } from "../../ui/FailureText";
import { Skeleton } from "../../ui/Skeleton";
import { useBusy } from "../../ui/useBusy";
import { todayLocal } from "../giving/giftFormat";
import { Page } from "../Page";
import { PassCalendar } from "./PassCalendar";
import { BILLING_LABEL, describePeople, formatDate, formatShortDate, isNotFound, moreVisits } from "./passesFormat";

const inputClass = "w-full rounded-xl border border-line bg-card px-3 py-3 text-lg text-ink";
const textButton = "inline-flex min-h-11 items-center justify-center px-2 text-gtext underline";
const card = "rounded-xl border border-line bg-card p-3 text-ink";

const VISIT_REFUSALS = { outside_dates: "That day is before the pass started or after it ended (or has not come yet).", unknown_person: "Pick at least one person who went." } as const;

/** Passes > a pass (PAS-01): cost per visit, break-even, the visit calendar, who went each day, and the way into charges and expenses. `today` is a prop only so tests can fix the date. */
export function PassPage({ today = todayLocal() }: { today?: string } = {}) {
  const api = useApi();
  const navigate = useNavigate();
  const passId = Number(useParams().id);
  const [detail, setDetail] = useState<PassDetail | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [withExtras, setWithExtras] = useState(false);
  const [ending, setEnding] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, track] = useBusy();

  const load = useCallback(async () => {
    try {
      setDetail(await api.getPass(passId));
      setState("ok");
    } catch (error) {
      setState(isNotFound(error) ? "missing" : "failed");
    }
  }, [api, passId]);
  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a change, then says what happened. A refusal is a sentence, not a crash. */
  async function act(run: () => Promise<string | void>) {
    await track(async () => {
      try {
        setMessage((await run()) ?? "");
      } catch {
        setMessage("__failed__");
      }
    });
  }

  const recordVisit = (day: string, personIds: number[]) =>
    act(async () => {
      const result = await api.setPassVisit(passId, day, personIds);
      if (result !== "ok") return VISIT_REFUSALS[result];
      await load();
      return day === today ? "Saved today's visit." : `Saved the visit on ${formatShortDate(day)}.`;
    });
  const removeVisit = (day: string) =>
    act(async () => {
      await api.removePassVisit(passId, day);
      await load();
      return `Removed the visit on ${formatShortDate(day)}.`;
    });
  const endPass = (date: string) =>
    act(async () => {
      if (!detail) return;
      const { pass } = detail;
      const result = await api.updatePass(passId, { name: pass.name, billing: pass.billing, startDate: pass.startDate, endDate: date, renewedFromId: pass.renewedFromId, people: pass.people });
      if (result.status !== "saved") return result.status === "visits_outside_dates" ? "A visit is recorded after that date. Pick a later date, or remove that visit first." : "Could not end the pass.";
      setDetail(result.detail);
      setEnding(null);
      return `Ended the pass on ${formatShortDate(date)}. No more charges are assumed after that.`;
    });

  if (state === "loading") return <Page title="Pass"><Skeleton lines={4} /></Page>;
  if (state === "missing") return <Page title="Pass not found"><p>This pass is not here. It may have been deleted.</p><p className="mt-4"><Link className={textButton} to="/passes">Back to Passes</Link></p></Page>;
  if (state === "failed" || !detail) return <Page title="Pass"><p role="alert" className="text-ink"><FailureText fallback="Could not load this pass. Try again later." /></p></Page>;

  const { pass } = detail;
  const stats = passStats(pass, detail.visits, detail.charges, detail.expenses, today);
  const window = visitWindow(pass, today);
  const ended = pass.endDate !== null && pass.endDate < today;
  const todaysVisit = detail.visits.find((v) => v.day === today);
  const headline = withExtras ? stats.costPerVisitWithExtrasCents : stats.costPerVisitCents;
  const personName = (id: number) => pass.people.find((p) => p.id === id)?.name ?? "";
  const selectedVisit = selected ? detail.visits.find((v) => v.day === selected) : undefined;

  return (
    <Page title={pass.name}>
      <p>
        {BILLING_LABEL[pass.billing]} · {describePeople(pass.people)}
        <br />
        Started {formatDate(pass.startDate)}
        {pass.endDate && ` · ended ${formatDate(pass.endDate)}`}
      </p>
      <div className="mt-3 flex flex-wrap gap-x-2">
        <Link to={`/passes/${pass.id}/edit`} className={textButton}>Edit pass</Link>
        <Link to={`/passes/${pass.id}/charges`} className={textButton}>Charges</Link>
        <Link to={`/passes/${pass.id}/expenses`} className={textButton}>Expenses</Link>
        <Link to={`/passes/new?renew=${pass.id}`} className={textButton}>Renew pass</Link>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2" aria-label="Cost per visit and break-even" role="group">
        <div className={card}>
          <p className="text-3xl font-extrabold" aria-live="polite">
            {headline === null ? "No visits yet" : <>Cost per visit: {formatCents(headline)}</>}
          </p>
          <p className="text-sm text-muted">
            {formatCents(stats.paidCents + (withExtras ? stats.expensesCents : 0))} {withExtras ? "with extras" : "paid"} · {stats.visits} {stats.visits === 1 ? "visit" : "visits"}
          </p>
          <label className="mt-1 flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-5" checked={withExtras} onChange={(e) => setWithExtras(e.target.checked)} />
            Include parking, food and other extras ({formatCents(stats.expensesCents)})
          </label>
        </div>
        <div className={card}>
          <p className="text-sm text-muted">Break even</p>
          {stats.toBreakEvenCents === null ? (
            <p>
              Add a walk-up price for each person to see when this pass pays for itself. <Link to={`/passes/${pass.id}/edit`} className="text-gtext underline">Edit pass</Link>
            </p>
          ) : stats.toBreakEvenCents === 0 ? (
            <>
              <p className="text-3xl font-extrabold">Broken even ✓</p>
              <p className="text-sm text-muted">Visits would have cost {formatCents(stats.savedCents ?? 0)} without the pass, so you are {formatCents((stats.savedCents ?? 0) - stats.paidCents)} ahead.</p>
            </>
          ) : (
            <>
              <p className="text-3xl font-extrabold">{stats.visitsToBreakEven === null ? "Not yet" : moreVisits(stats.visitsToBreakEven)}</p>
              <p className="text-sm text-muted">{formatCents(stats.toBreakEvenCents)} to go: visits so far would have cost {formatCents(stats.savedCents ?? 0)} without the pass, and you paid {formatCents(stats.paidCents)}.</p>
              <div className="mt-2 h-3 overflow-hidden rounded-md bg-sunk" role="progressbar" aria-label="Break even" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(((stats.savedCents ?? 0) / Math.max(1, stats.paidCents)) * 100))}>
                <i className="block h-full bg-g700" style={{ width: `${Math.min(100, ((stats.savedCents ?? 0) / Math.max(1, stats.paidCents)) * 100)}%` }} />
              </div>
            </>
          )}
        </div>
      </div>

      {message && (
        <p role="status" className="mt-3 rounded-xl border border-line bg-sunk px-4 py-3 text-ink">
          {message === "__failed__" ? "That did not save. Check your connection and try again." : message}
        </p>
      )}

      {!ended && (
        <div className="mt-3 space-y-2">
          <Button busy={busy} disabled={todaysVisit !== undefined} className="w-full sm:w-auto" onClick={() => void recordVisit(today, pass.people.map((p) => p.id))}>
            {todaysVisit ? "Today is recorded" : "We went today"}
          </Button>
          {pass.people.length > 1 && !todaysVisit && <p className="text-sm text-muted">Records everyone. To pick who went, choose today on the calendar.</p>}
        </div>
      )}

      <div className="mt-4 md:grid md:grid-cols-[3fr_2fr] md:items-start md:gap-4">
        <PassCalendar visits={detail.visits} today={today} firstDay={window.first} lastDay={window.last} selected={selected} onSelect={setSelected} startNote={<>This pass starts on {formatDate(pass.startDate)}, so earlier days cannot be added. Did it start sooner? <Link to={`/passes/${pass.id}/edit`} className="text-gtext underline">Change the start date</Link>.</>} />
        <div className={`${card} mt-3 md:mt-0`} aria-live="polite">
          {!selected ? (
            <p className="text-muted">Tap a day to see who went, or to add a visit you missed.</p>
          ) : (
            <DayPanel
              key={`${selected}-${selectedVisit?.personIds.join(",") ?? ""}`}
              day={selected}
              people={pass.people}
              visit={selectedVisit?.personIds}
              expenses={detail.expenses.filter((e) => e.visitDay === selected)}
              busy={busy}
              names={personName}
              passId={pass.id}
              onSave={(ids) => recordVisit(selected, ids)}
              onRemove={() => removeVisit(selected)}
              onClose={() => setSelected(null)}
            />
          )}
        </div>
      </div>

      <section aria-labelledby="per-person" className={`${card} mt-4`}>
        <h2 id="per-person" className="text-xl font-bold">Per person</h2>
        <ul className="mt-2 space-y-3">
          {pass.people.map((person) => {
            const mine = stats.people.find((p) => p.personId === person.id)!;
            return (
              <li key={person.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-bold">{person.name}{person.tier && ` · ${person.tier}`}</span>
                  <span className="font-bold">{mine.costPerVisitCents === null ? "No visits yet" : `${formatCents(mine.costPerVisitCents)} / visit`}</span>
                </div>
                <p className="text-sm text-muted">
                  {mine.visits} {mine.visits === 1 ? "visit" : "visits"} · {formatCents(mine.shareCents)} of the cost
                  {mine.toBreakEvenCents !== null && (mine.toBreakEvenCents === 0 ? " · broken even" : ` · ${formatCents(mine.toBreakEvenCents)} to break even${mine.visitsToBreakEven !== null ? ` (${moreVisits(mine.visitsToBreakEven)})` : ""}`)}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-4 text-ink" aria-label="End or delete">
        {pass.endDate === null || !ended ? (
          ending === null ? (
            <Button variant="ghost" onClick={() => setEnding(today)}>{pass.endDate === null ? "End this pass" : "Change end date"}</Button>
          ) : (
            <div className={card}>
              <label className="block font-bold" htmlFor="end-date">Day the pass ended</label>
              <input id="end-date" type="date" className={inputClass} value={ending} min={pass.startDate} onChange={(e) => setEnding(e.target.value)} />
              <p className="text-sm text-muted">Charges are not assumed after this day. Visits already recorded are kept.</p>
              <div className="mt-2 flex gap-2">
                <Button busy={busy} onClick={() => void endPass(ending)}>End pass on this day</Button>
                <Button variant="ghost" onClick={() => setEnding(null)}>Cancel</Button>
              </div>
            </div>
          )
        ) : (
          <p className="text-sm text-muted">This pass ended on {formatDate(pass.endDate)}. To change that, use Edit pass.</p>
        )}
        <div className="mt-3">
          {!confirmingDelete ? (
            <Button variant="ghost" onClick={() => setConfirmingDelete(true)}>Delete pass</Button>
          ) : (
            <div role="alertdialog" aria-label="Delete this pass?" className="rounded-xl border-2 border-ink p-3">
              <p className="font-bold">Delete {pass.name} with its visits, charges and expenses? This cannot be undone.</p>
              <div className="mt-2 flex gap-2">
                <Button
                  busy={busy}
                  onClick={() =>
                    void track(async () => {
                      try {
                        await api.deletePass(passId);
                        navigate("/passes");
                      } catch {
                        setMessage("__failed__");
                      }
                    })
                  }
                >
                  Yes, delete it
                </Button>
                <Button variant="ghost" onClick={() => setConfirmingDelete(false)}>Keep it</Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </Page>
  );
}

/** One day on the calendar: who went (a tick for each person), saving or removing the visit, and that day's expenses. */
function DayPanel({ day, people, visit, expenses, busy, names, passId, onSave, onRemove, onClose }: {
  day: string;
  people: PassPerson[];
  visit: number[] | undefined;
  expenses: PassDetail["expenses"];
  busy: boolean;
  names: (id: number) => string;
  passId: number;
  onSave: (personIds: number[]) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<number[]>(visit ?? people.map((p) => p.id));
  const toggle = (id: number) => setChosen((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-bold">{formatShortDate(day)}</h3>
        <button type="button" className={textButton} onClick={onClose}>Close</button>
      </div>
      {visit ? <p className="mb-2 text-sm">Went: {visit.map(names).join(", ")}</p> : <p className="mb-2 text-sm">No visit recorded this day.</p>}
      <fieldset>
        <legend className="font-bold">Who went</legend>
        <div className="mt-1 space-y-1">
          {people.map((person) => (
            <label key={person.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-3">
              <input type="checkbox" className="size-5" checked={chosen.includes(person.id)} onChange={() => toggle(person.id)} />
              {person.name}
              {person.tier && <span className="text-sm text-muted">{person.tier}</span>}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button busy={busy} disabled={chosen.length === 0} onClick={() => onSave(chosen)}>{visit ? "Save who went" : "Add visit"}</Button>
        {visit && <Button variant="ghost" busy={busy} onClick={onRemove}>Remove visit</Button>}
      </div>
      {expenses.length > 0 && (
        <ul className="mt-3 space-y-1" aria-label="Expenses that day">
          {expenses.map((e) => (
            <li key={e.id} className="flex justify-between"><span>{e.label}</span><b>{formatCents(e.amountCents)}</b></li>
          ))}
        </ul>
      )}
      {visit && (
        <p className="mt-2">
          <Link className={textButton} to={`/passes/${passId}/expenses?day=${day}`}>Add an expense for this day</Link>
        </p>
      )}
    </div>
  );
}
