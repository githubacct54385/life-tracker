import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { formatCents, type PassCharge, type PassDetail } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { Button } from "../../ui/Button";
import { FailureText } from "../../ui/FailureText";
import { Skeleton } from "../../ui/Skeleton";
import { useBusy } from "../../ui/useBusy";
import { Page } from "../Page";
import { formatDate, isNotFound, parseDollars, toDollarText } from "./passesFormat";

const inputClass = "w-full rounded-xl border border-line bg-card px-3 py-3 text-lg text-ink";
const textButton = "inline-flex min-h-11 items-center justify-center px-2 text-gtext underline";

/** Passes > Charges (PAS-01, AC-PAS-01.2, AC-PAS-01.3): every charge, with the assumed ones marked. Each can be typed in or changed: its amount and the day the card was charged. */
export function ChargesPage() {
  const api = useApi();
  const passId = Number(useParams().id);
  const [detail, setDetail] = useState<PassDetail | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");
  const [editing, setEditing] = useState<number | null>(null);
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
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

  const edit = (charge: PassCharge) => {
    setEditing(charge.period);
    setDate(charge.chargedOn);
    setAmount(toDollarText(charge.amountCents));
    setProblem(null);
  };

  const save = (charge: PassCharge) => {
    const cents = parseDollars(amount);
    if (cents === undefined) return setProblem("Type the amount charged, such as 45 or 45.00.");
    if (!date) return setProblem("Pick the day the card was charged.");
    void track(async () => {
      try {
        await api.setPassCharge(passId, charge.period, { chargedOn: date, amountCents: cents });
        setEditing(null);
        await load();
      } catch {
        setProblem("__failed__");
      }
    });
  };

  const reset = (charge: PassCharge) =>
    void track(async () => {
      try {
        await api.resetPassCharge(passId, charge.period);
        setEditing(null);
        await load();
      } catch {
        setProblem("__failed__");
      }
    });

  if (state === "loading") return <Page title="Charges"><Skeleton lines={4} /></Page>;
  if (state === "missing") return <Page title="Pass not found"><p>This pass is not here. It may have been deleted.</p></Page>;
  if (state === "failed" || !detail) return <Page title="Charges"><p role="alert" className="text-ink"><FailureText fallback="Could not load the charges. Try again later." /></p></Page>;

  const { pass } = detail;
  const happened = detail.charges.filter((c) => !c.upcoming);
  return (
    <Page title={`Charges: ${pass.name}`}>
      <p>
        {pass.billing === "monthly" && pass.endDate === null
          ? "A monthly pass is assumed to carry on at the last amount until you end it. If the price changes, edit that month: the months after follow it."
          : "What was charged to your card, and the day it was charged."}
      </p>
      <p className="mt-2 font-bold text-ink">{formatCents(happened.reduce((sum, c) => sum + c.amountCents, 0))} charged so far</p>
      <p className="mt-2"><Link to={`/passes/${pass.id}`} className={textButton}>Back to {pass.name}</Link></p>
      <ul className="mt-3 space-y-2 text-ink" aria-label="Charges">
        {[...detail.charges].reverse().map((charge) => (
          <li key={charge.period} className={`rounded-xl border p-3 ${charge.assumed && !charge.upcoming ? "border-2 border-dashed border-ink bg-sunk" : "border-line bg-card"} ${charge.upcoming ? "opacity-80" : ""}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-bold">{formatDate(charge.chargedOn)}</span>
              <span className="text-lg font-bold">{formatCents(charge.amountCents)}</span>
            </div>
            <p className="text-sm text-muted">
              {charge.upcoming ? "Upcoming: assumed, same as last time" : charge.assumed ? "Assumed: same as the month before, not confirmed" : "Entered by you"}
            </p>
            {editing === charge.period ? (
              <div className="mt-2 space-y-2">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <label className="block font-bold" htmlFor={`charge-${charge.period}-date`}>Day charged to card</label>
                    <input id={`charge-${charge.period}-date`} type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
                  </div>
                  <div>
                    <label className="block font-bold" htmlFor={`charge-${charge.period}-amount`}>Amount ($)</label>
                    <input id={`charge-${charge.period}-amount`} className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </div>
                </div>
                {problem && <p role="alert" className="rounded-xl border border-ink bg-sunk px-3 py-2">{problem === "__failed__" ? "That did not save. Try again." : problem}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button busy={busy} onClick={() => save(charge)}>Save charge</Button>
                  {!charge.assumed && <Button variant="ghost" busy={busy} onClick={() => reset(charge)}>Go back to assumed</Button>}
                  <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <button type="button" className={textButton} aria-label={`${charge.assumed ? "Confirm or edit" : "Edit"} the charge of ${formatDate(charge.chargedOn)}`} onClick={() => edit(charge)}>
                {charge.assumed ? "Confirm or edit" : "Edit"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
