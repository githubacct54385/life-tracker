import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { PASS_LIMITS, type Billing, type PassSummary, type SavePassRequest } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { Button } from "../../ui/Button";
import { Skeleton } from "../../ui/Skeleton";
import { useBusy } from "../../ui/useBusy";
import { todayLocal } from "../giving/giftFormat";
import { Page } from "../Page";
import { formatDate, isNotFound, parseDollars, toDollarText } from "./passesFormat";

const inputClass = "w-full rounded-xl border border-line bg-card px-3 py-3 text-lg text-ink";
const label = "block font-bold text-ink";

interface DraftPerson {
  key: number;
  id?: number;
  name: string;
  tier: string;
  price: string;
  walkUp: string;
}

const SAVE_PROBLEMS = {
  invalid_renewal: "That earlier pass is not one of yours.",
  visits_outside_dates: "A visit is recorded outside these dates. Move the dates, or remove that visit first.",
  pass_limit: `You have ${PASS_LIMITS.maxPasses} passes, which is the most. Delete one first.`,
} as const;

/** Passes > Add pass, and Edit pass (PAS-01, AC-PAS-01.1). The server checks everything again. `today` is a prop only so tests can fix the date. */
export function PassFormPage({ today = todayLocal() }: { today?: string } = {}) {
  const api = useApi();
  const navigate = useNavigate();
  const params = useParams();
  const [search] = useSearchParams();
  const editId = params.id === undefined ? undefined : Number(params.id);
  const renewFrom = Number(search.get("renew")) || undefined;
  const [loaded, setLoaded] = useState(editId === undefined && renewFrom === undefined);
  const [missing, setMissing] = useState(false);
  const [others, setOthers] = useState<PassSummary[]>([]);
  const [name, setName] = useState("");
  const [billing, setBilling] = useState<Billing>("monthly");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [renewedFromId, setRenewedFromId] = useState<number | null>(renewFrom ?? null);
  const [people, setPeople] = useState<DraftPerson[]>([{ key: 1, name: "", tier: "", price: "", walkUp: "" }]);
  const [nextKey, setNextKey] = useState(2);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, track] = useBusy();

  useEffect(() => {
    let current = true;
    (async () => {
      try {
        const list = await api.listPasses();
        if (!current) return;
        setOthers(list.passes.filter((p) => p.id !== editId));
        const sourceId = editId ?? renewFrom;
        if (sourceId === undefined) return;
        const { pass } = await api.getPass(sourceId);
        if (!current) return;
        // Editing fills in the pass as it is. Renewing starts a new pass for the same people and prices, from today, linked to the one it renews.
        setName(editId === undefined ? pass.name.replace(/\d{4}/, (year) => String(Number(year) + 1)) : pass.name);
        setBilling(pass.billing);
        if (editId !== undefined) {
          setStartDate(pass.startDate);
          setEndDate(pass.endDate ?? "");
          setRenewedFromId(pass.renewedFromId);
        }
        setPeople(pass.people.map((p, i) => ({ key: i + 1, ...(editId !== undefined ? { id: p.id } : {}), name: p.name, tier: p.tier, price: toDollarText(p.priceCents), walkUp: p.walkUpCents === null ? "" : toDollarText(p.walkUpCents) })));
        setNextKey(pass.people.length + 1);
      } catch (error) {
        if (current && isNotFound(error)) setMissing(true);
        else if (current) setProblem("__failed__");
      } finally {
        if (current) setLoaded(true);
      }
    })();
    return () => {
      current = false;
    };
  }, [api, editId, renewFrom]);

  const change = (key: number, patch: Partial<DraftPerson>) => setPeople((current) => current.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setProblem("Give the pass a name.");
    if (endDate && endDate < startDate) return setProblem("The end date cannot be before the start date.");
    const built: SavePassRequest["people"] = [];
    for (const [index, person] of people.entries()) {
      const who = `Person ${index + 1}`;
      if (!person.name.trim()) return setProblem(`${who} needs a name or nickname.`);
      const price = parseDollars(person.price);
      if (price === undefined) return setProblem(`${person.name.trim()}: type what the pass costs, such as 45 or 189.00.`);
      const walkUp = person.walkUp.trim() === "" ? null : parseDollars(person.walkUp);
      if (walkUp === undefined) return setProblem(`${person.name.trim()}: the walk-up price must be an amount such as 12 or 62.50, or left empty.`);
      built.push({ ...(person.id !== undefined ? { id: person.id } : {}), name: person.name.trim(), tier: person.tier.trim(), priceCents: price, walkUpCents: walkUp });
    }
    setProblem(null);
    const request: SavePassRequest = { name: name.trim(), billing, startDate, endDate: endDate || null, renewedFromId, people: built };
    await track(async () => {
      try {
        const result = editId === undefined ? await api.createPass(request) : await api.updatePass(editId, request);
        if (result.status === "saved") return navigate(`/passes/${result.detail.pass.id}`);
        setProblem(SAVE_PROBLEMS[result.status]);
      } catch {
        setProblem("__failed__");
      }
    });
  }

  const title = editId === undefined ? (renewFrom === undefined ? "Add pass" : "Renew pass") : "Edit pass";
  if (missing) return <Page title="Pass not found"><p>This pass is not here. It may have been deleted.</p></Page>;
  if (!loaded) return <Page title={title}><Skeleton lines={4} /></Page>;
  const per = billing === "monthly" ? "per month" : "per year";

  return (
    <Page title={title}>
      <form className="space-y-5 text-ink" noValidate onSubmit={submit} aria-label={title}>
        <p>Type in what you spent. Nothing here is read from a bank. Use a nickname for each person, not a full name.</p>
        <div>
          <label className={label} htmlFor="pass-name">Pass name</label>
          <input id="pass-name" className={inputClass} value={name} maxLength={PASS_LIMITS.name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </div>
        <fieldset>
          <legend className={label}>Billing</legend>
          <div className="mt-1 flex gap-2" role="radiogroup" aria-label="Billing">
            {(["monthly", "yearly"] as const).map((value) => (
              <button key={value} type="button" role="radio" aria-checked={billing === value} onClick={() => setBilling(value)} className={`min-h-11 flex-1 rounded-xl border px-4 py-2 ${billing === value ? "border-2 border-g700 bg-g100 font-bold" : "border-line bg-card"}`}>
                {value === "monthly" ? "Monthly" : "Yearly"}
              </button>
            ))}
          </div>
          {billing === "monthly" && <p className="mt-1 text-sm text-muted">Charged every month until you end the pass. If the price goes up, change that month&apos;s charge and the months after follow it.</p>}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="pass-start">Start date</label>
            <input id="pass-start" type="date" className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            <p className="text-sm text-muted">The first day you had the pass. It starts as today, so change it if you started earlier. Visits can be added from this day on.</p>
          </div>
          <div>
            <label className={label} htmlFor="pass-end">End date (optional)</label>
            <input id="pass-end" type="date" className={inputClass} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            <p className="text-sm text-muted">Leave empty while you still have the pass.</p>
          </div>
        </div>
        <div>
          <label className={label} htmlFor="pass-renewed">Renewed from (optional)</label>
          <select id="pass-renewed" className={inputClass} value={renewedFromId ?? ""} onChange={(e) => setRenewedFromId(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">Not a renewal</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>{p.name}{p.endDate ? ` (ended ${formatDate(p.endDate)})` : ""}</option>
            ))}
          </select>
        </div>
        <fieldset className="space-y-3">
          <legend className={label}>People and tiers</legend>
          <p className="text-sm text-muted">One person for a flat-price pass. Add a person for each one who has their own tier and price.</p>
          {people.map((person, index) => (
            <div key={person.key} className="space-y-3 rounded-xl border border-line bg-sunk p-3">
              <p className="font-bold">Person {index + 1}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={label} htmlFor={`person-${person.key}-name`}>Name or nickname</label>
                  <input id={`person-${person.key}-name`} className={inputClass} value={person.name} maxLength={PASS_LIMITS.personName} autoComplete="off" onChange={(e) => change(person.key, { name: e.target.value })} />
                </div>
                <div>
                  <label className={label} htmlFor={`person-${person.key}-tier`}>Tier (such as Adult Gold)</label>
                  <input id={`person-${person.key}-tier`} className={inputClass} value={person.tier} maxLength={PASS_LIMITS.tier} autoComplete="off" onChange={(e) => change(person.key, { tier: e.target.value })} />
                </div>
                <div>
                  <label className={label} htmlFor={`person-${person.key}-price`}>Price {per} ($)</label>
                  <input id={`person-${person.key}-price`} className={inputClass} inputMode="decimal" value={person.price} autoComplete="off" onChange={(e) => change(person.key, { price: e.target.value })} />
                </div>
                <div>
                  <label className={label} htmlFor={`person-${person.key}-walkup`}>Walk-up price per visit ($, optional)</label>
                  <input id={`person-${person.key}-walkup`} className={inputClass} inputMode="decimal" value={person.walkUp} autoComplete="off" onChange={(e) => change(person.key, { walkUp: e.target.value })} />
                </div>
              </div>
              <p className="text-sm text-muted">The walk-up price is what one visit would cost without a pass. It is how break-even is worked out.</p>
              {people.length > 1 && (
                <Button variant="ghost" aria-label={`Remove person ${index + 1}`} onClick={() => setPeople((current) => current.filter((p) => p.key !== person.key))}>
                  Remove person {index + 1}
                </Button>
              )}
            </div>
          ))}
          {people.length < PASS_LIMITS.maxPeople && (
            <Button
              variant="ghost"
              onClick={() => {
                setPeople((current) => [...current, { key: nextKey, name: "", tier: "", price: "", walkUp: "" }]);
                setNextKey(nextKey + 1);
              }}
            >
              Add person
            </Button>
          )}
        </fieldset>
        {problem && (
          <p role="alert" className="rounded-xl border border-ink bg-sunk px-4 py-3 text-ink">
            {problem === "__failed__" ? "Could not save the pass. Check your connection and try again." : problem}
          </p>
        )}
        <Button type="submit" busy={busy}>{editId === undefined ? "Save pass" : "Save changes"}</Button>
      </form>
    </Page>
  );
}
