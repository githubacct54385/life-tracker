import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { PASS_LIMITS, formatCents, type PassDetail } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { Button } from "../../ui/Button";
import { FailureText } from "../../ui/FailureText";
import { Skeleton } from "../../ui/Skeleton";
import { useBusy } from "../../ui/useBusy";
import { todayLocal } from "../giving/giftFormat";
import { Page } from "../Page";
import { formatDate, formatShortDate, isNotFound, parseDollars } from "./passesFormat";

const inputClass = "w-full rounded-xl border border-line bg-card px-3 py-3 text-lg text-ink";
const label = "block font-bold text-ink";
const textButton = "inline-flex min-h-11 items-center justify-center px-2 text-gtext underline";
const KINDS = ["Parking", "Food", "Other"] as const;

/** Passes > Expenses (PAS-01, AC-PAS-01.8): parking, food and other costs, tied to a visit or to the whole pass. `today` is a prop only so tests can fix the date. */
export function ExpensesPage({ today = todayLocal() }: { today?: string } = {}) {
  const api = useApi();
  const passId = Number(useParams().id);
  const [search] = useSearchParams();
  const askedDay = search.get("day");
  const [detail, setDetail] = useState<PassDetail | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");
  const [kind, setKind] = useState<(typeof KINDS)[number]>("Parking");
  const [other, setOther] = useState("");
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(askedDay ?? today);
  const [visitDay, setVisitDay] = useState<string>(askedDay ?? "");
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

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseDollars(amount);
    const text = kind === "Other" ? other.trim() : kind;
    if (!text) return setProblem("Say what the expense was for.");
    if (cents === undefined) return setProblem("Type the amount, such as 25 or 41.50.");
    if (!spentOn) return setProblem("Pick the day it was spent.");
    setProblem(null);
    await track(async () => {
      try {
        const result = await api.addPassExpense(passId, { label: text, amountCents: cents, spentOn, visitDay: visitDay || null });
        if (result.status === "added") {
          setAmount("");
          setOther("");
          await load();
        } else {
          setProblem(result.status === "expense_limit" ? `A pass can have ${PASS_LIMITS.maxExpenses} expenses, which is the most. Remove one first.` : "There is no visit on that day. Record the visit first, or attach this to the whole pass.");
        }
      } catch {
        setProblem("__failed__");
      }
    });
  }

  const remove = (id: number) =>
    void track(async () => {
      try {
        await api.removePassExpense(passId, id);
        await load();
      } catch {
        setProblem("__failed__");
      }
    });

  if (state === "loading") return <Page title="Expenses"><Skeleton lines={4} /></Page>;
  if (state === "missing") return <Page title="Pass not found"><p>This pass is not here. It may have been deleted.</p></Page>;
  if (state === "failed" || !detail) return <Page title="Expenses"><p role="alert" className="text-ink"><FailureText fallback="Could not load the expenses. Try again later." /></p></Page>;

  const { pass, expenses, visits } = detail;
  const total = expenses.reduce((sum, e) => sum + e.amountCents, 0);
  return (
    <Page title={`Expenses: ${pass.name}`}>
      <p>Parking, food and other costs on top of the pass. They are kept apart from what the pass cost, and you can choose to count them in cost per visit.</p>
      <p className="mt-2 font-bold text-ink">{formatCents(total)} in extras</p>
      <p className="mt-2"><Link to={`/passes/${pass.id}`} className={textButton}>Back to {pass.name}</Link></p>

      <ul className="mt-3 space-y-2 text-ink" aria-label="Expenses">
        {expenses.length === 0 && <li>No expenses yet.</li>}
        {[...expenses].reverse().map((expense) => (
          <li key={expense.id} className="rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-bold">{expense.label}</span>
              <span className="text-lg font-bold">{formatCents(expense.amountCents)}</span>
            </div>
            <p className="text-sm text-muted">{formatDate(expense.spentOn)} · {expense.visitDay ? `visit on ${formatShortDate(expense.visitDay)}` : "whole pass"}</p>
            <Button variant="ghost" busy={busy} aria-label={`Remove ${expense.label} of ${formatCents(expense.amountCents)}`} onClick={() => remove(expense.id)}>Remove</Button>
          </li>
        ))}
      </ul>

      <form className="mt-5 space-y-4 text-ink" noValidate onSubmit={submit} aria-label="Add expense">
        <h2 className="text-xl font-bold">Add expense</h2>
        <fieldset>
          <legend className={label}>What for</legend>
          <div className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-label="What for">
            {KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`min-h-11 rounded-xl border px-4 py-2 ${kind === k ? "border-2 border-g700 bg-g100 font-bold" : "border-line bg-card"}`}>
                {k}
              </button>
            ))}
          </div>
        </fieldset>
        {kind === "Other" && (
          <div>
            <label className={label} htmlFor="expense-other">Describe it</label>
            <input id="expense-other" className={inputClass} value={other} maxLength={PASS_LIMITS.expenseLabel} autoComplete="off" onChange={(e) => setOther(e.target.value)} />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="expense-amount">Amount ($)</label>
            <input id="expense-amount" className={inputClass} inputMode="decimal" value={amount} autoComplete="off" onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="expense-date">Day spent</label>
            <input id="expense-date" type="date" className={inputClass} value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
          </div>
        </div>
        <div>
          <label className={label} htmlFor="expense-visit">Attach to</label>
          <select id="expense-visit" className={inputClass} value={visitDay} onChange={(e) => setVisitDay(e.target.value)}>
            <option value="">The whole pass</option>
            {[...visits].reverse().map((v) => (
              <option key={v.day} value={v.day}>Visit on {formatShortDate(v.day)}</option>
            ))}
          </select>
        </div>
        {problem && <p role="alert" className="rounded-xl border border-ink bg-sunk px-4 py-3">{problem === "__failed__" ? "That did not save. Check your connection and try again." : problem}</p>}
        <Button type="submit" busy={busy}>Save expense</Button>
      </form>
    </Page>
  );
}
