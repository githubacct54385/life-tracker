import { useState, type ReactNode } from "react";
import { addDays, weekdayOf, type PassVisit } from "@life-tracker/shared";
import { formatShortDate } from "./passesFormat";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthOf = (date: string) => date.slice(0, 7);
const monthTitle = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const nextMonth = (month: string, by: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};

/**
 * A month grid for a pass: a dot for each person who went on a day (with the count in words for a screen reader), today outlined, and the chosen day
 * ringed. Tapping a day chooses it. Days before the pass started or after it ended cannot be chosen. Colour is never the only signal.
 */
export function PassCalendar({ visits, today, firstDay, lastDay, selected, onSelect, startNote }: {
  visits: PassVisit[];
  today: string;
  /** The first and last day a visit can be recorded (the start date, and today or the end date). */
  firstDay: string;
  lastDay: string;
  selected: string | null;
  onSelect: (day: string) => void;
  /** Shown under the first month, where the calendar stops, to say why it cannot go further back. */
  startNote?: ReactNode;
}) {
  const [month, setMonth] = useState(monthOf(lastDay < today ? lastDay : today));
  const byDay = new Map(visits.map((v) => [v.day, v.personIds.length]));
  const first = `${month}-01`;
  const lead = (weekdayOf(first) + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; monthOf(d) === month; d = addDays(d, 1)) cells.push(d);
  // A visit can be recorded up to today, so the months to look at run to the later of the last visit day and today.
  const lastMonth = monthOf(lastDay > today ? lastDay : today);

  return (
    <div>
      <div className="flex items-center justify-between">
        <button type="button" className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card" aria-label="Previous month" disabled={monthOf(firstDay) >= month} onClick={() => setMonth(nextMonth(month, -1))}>‹</button>
        <h3 className="font-bold">{monthTitle(month)}</h3>
        <button type="button" className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card" aria-label="Next month" disabled={lastMonth <= month} onClick={() => setMonth(nextMonth(month, 1))}>›</button>
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1" role="group" aria-label={monthTitle(month)}>
        {DOW.map((d) => <div key={d} className="text-center text-xs font-bold text-muted" aria-hidden="true">{d}</div>)}
        {cells.map((date, i) => {
          if (!date) return <div key={`pad-${i}`} />;
          const num = Number(date.slice(8));
          const went = byDay.get(date);
          const outside = date < firstDay || date > lastDay;
          if (outside && !went) return <div key={date} className="min-h-14 rounded-xl p-1 text-sm text-muted md:min-h-[4.5rem]" aria-hidden="true">{num}</div>;
          return (
            <button
              key={date}
              type="button"
              aria-pressed={selected === date}
              onClick={() => onSelect(date)}
              className={`flex min-h-14 flex-col justify-between rounded-xl border p-1 text-left text-xs md:min-h-[4.5rem] md:p-2 md:text-sm ${went ? "border-2 border-g500 bg-g100 text-ink" : "border-line bg-card text-ink"} ${date === today ? "outline outline-3 outline-offset-1 outline-ink" : ""} ${selected === date ? "ring-4 ring-g500" : ""}`}
            >
              <b className="text-sm md:text-base">{num}</b>
              <span className="w-full text-right font-bold tracking-wide text-g700" aria-hidden="true">{went ? "●".repeat(Math.min(went, 4)) : ""}</span>
              <span className="sr-only">{`, ${formatShortDate(date)}${date === today ? ", today" : ""}${went ? `, ${went} ${went === 1 ? "person" : "people"} went` : ", no visit"}`}</span>
            </button>
          );
        })}
      </div>
      {startNote && monthOf(firstDay) >= month && <p className="mt-2 text-sm">{startNote}</p>}
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Key">
        <li>● One dot for each person who went</li>
        <li>Thick outline: today</li>
      </ul>
    </div>
  );
}
