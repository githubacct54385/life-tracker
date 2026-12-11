import { useRef, useState } from "react";
import { addDays, weekdayOf, type CalendarDay, type DayProgress, type HomeworkProgress, type HomeworkTask } from "@life-tracker/shared";
import { Icon } from "../../ui/Icon";
import { ChoiceBoard } from "./ChoiceBoard";
import { formatDay, formatFullDate } from "./homeworkFormat";
import { MarkControl } from "./MarkControl";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthOf = (date: string) => date.slice(0, 7);
const monthTitle = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const nextMonth = (month: string, by: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};

/** How a day looks and reads. Every state has its own words and shape as well as a colour, so colour is never the only signal. */
const LOOK = {
  done: { label: "done", text: (n: number, t: number) => `✓ ${n}/${t}`, cls: "border-g700 bg-g700 text-white" },
  madeUp: { label: "made up", text: (n: number, t: number) => `✓ ${n}/${t}`, cls: "border-g700 bg-g700 text-white" },
  partly: { label: "partly done, still owed", text: (n: number, t: number) => `${n}/${t}`, cls: "border-2 border-g500 bg-g100 text-ink" },
  missed: { label: "missed", text: (n: number, t: number) => `! ${n}/${t}`, cls: "border-2 border-dashed border-ink bg-sunk text-ink" },
  today: { label: "today", text: (n: number, t: number) => `${n}/${t}`, cls: "border-line bg-card text-ink outline outline-3 outline-offset-1 outline-ink" },
  future: { label: "not yet", text: () => "", cls: "border-line bg-card text-muted" },
} as const;
type LookKey = keyof typeof LOOK;

function lookOf(day: DayProgress): LookKey {
  if (day.state === "missed") return day.count > 0 ? "partly" : "missed";
  if (day.state === "today") return day.complete ? "done" : "today";
  return day.state;
}

/**
 * The calendar at the top of a plan: a summary, a month grid with each day's count, and the selected day's tasks to fill in. Days come from
 * `homeworkProgress`, so what shows here is always what is stored.
 */
export function PlanCalendar({ calendar, progress: summary, tasks, values, today, startDate, dueDate, onSave, onSetOff }: {
  calendar: CalendarDay[];
  progress: HomeworkProgress;
  tasks: HomeworkTask[];
  values: Map<string, string>;
  today: string;
  startDate: string;
  dueDate: string;
  onSave: (task: HomeworkTask, day: string, value: string) => Promise<void>;
  onSetOff: (day: string, off: boolean) => Promise<void>;
}) {
  const progress = summary.days;
  const clamp = today < startDate ? startDate : today > dueDate ? dueDate : today;
  const [month, setMonth] = useState(monthOf(clamp));
  const [selected, setSelected] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** On a phone the day opens below the grid, so bring it into view. */
  const open = (date: string) => {
    setSelected(date);
    setTimeout(() => panel.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }), 0);
  };
  const byDate = new Map(progress.map((d) => [d.date, d]));
  const calByDate = new Map(calendar.map((d) => [d.date, d]));

  const covered = progress.length;
  const complete = progress.filter((d) => d.state === "done" || d.state === "madeUp").length;

  const first = `${month}-01`;
  const lead = (weekdayOf(first) + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; monthOf(d) === month; d = addDays(d, 1)) cells.push(d);

  const sel = selected ? byDate.get(selected) : undefined;
  const selFuture = selected !== null && selected > today;

  return (
    <section aria-labelledby="calendar-heading" className="mt-2 text-ink">
      <h2 id="calendar-heading" className="sr-only">Calendar</h2>
      <div className="rounded-xl border border-line bg-card p-3">
        <p className="text-xl font-bold">{complete} of {covered} days done</p>
        <div className="my-2 flex h-2.5 overflow-hidden rounded-md bg-sunk" aria-hidden="true">
          <i className="block bg-g700" style={{ width: `${covered ? (complete / covered) * 100 : 0}%` }} />
        </div>
        <p className="text-lg">
          <strong>Owed:</strong> {summary.owed.length === 1 ? "1 day" : `${summary.owed.length} days`}
          {summary.owed.length === 0 && " (nothing to catch up)"}
        </p>
        {today <= dueDate && (
          <p className="text-sm">
            {summary.daysLeft === 1 ? "1 covered day left" : `${summary.daysLeft} covered days left`}, counting today if it is covered, until {formatFullDate(dueDate)}.
          </p>
        )}
        {summary.wontFit && (
          <p className="mt-2 flex items-start gap-2 rounded-lg border-2 border-ink p-2 font-bold">
            <Icon name="warning" className="mt-0.5 size-5 flex-none" />
            <span>
              Not enough time: {summary.owed.length === 1 ? "1 day owed" : `${summary.owed.length} days owed`}, {summary.daysLeft === 1 ? "1 covered day left" : `${summary.daysLeft} covered days left`}.
            </span>
          </p>
        )}
        {summary.overdue && (
          <p className="mt-2 flex items-start gap-2 rounded-lg border-2 border-ink p-2 font-bold">
            <Icon name="warning" className="mt-0.5 size-5 flex-none" />
            <span>
              Overdue: {summary.owed.length === 1 ? "1 day was" : `${summary.owed.length} days were`} not made up by the due date, {formatFullDate(dueDate)}.
            </span>
          </p>
        )}
        {summary.owed.length > 0 && <p className="mt-1 text-sm">A missed day stays where it is. Fill it in on any day to make it up.</p>}
      </div>

      <div className="mt-3 md:grid md:grid-cols-[3fr_2fr] md:items-start md:gap-4">
        <div>
          <div className="flex items-center justify-between">
            <button type="button" className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card" aria-label="Previous month" disabled={monthOf(startDate) >= month} onClick={() => setMonth(nextMonth(month, -1))}>‹</button>
            <h3 className="font-bold">{monthTitle(month)}</h3>
            <button type="button" className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card" aria-label="Next month" disabled={monthOf(dueDate) <= month} onClick={() => setMonth(nextMonth(month, 1))}>›</button>
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1" role="group" aria-label={monthTitle(month)}>
            {DOW.map((d) => <div key={d} className="text-center text-xs font-bold text-muted" aria-hidden="true">{d}</div>)}
            {cells.map((date, i) => {
              if (!date) return <div key={`pad-${i}`} />;
              const num = Number(date.slice(8));
              const cal = calByDate.get(date);
              const day = byDate.get(date);
              if (!cal || !cal.inPattern) return <div key={date} className="min-h-14 p-1 text-sm text-muted" aria-hidden="true">{num}</div>;
              if (cal.off || !day)
                return (
                  <button
                    key={date}
                    type="button"
                    aria-pressed={selected === date}
                    onClick={() => open(date)}
                    className={`flex min-h-14 flex-col justify-between rounded-xl border border-dashed border-line bg-[repeating-linear-gradient(45deg,var(--sunk),var(--sunk)_5px,transparent_5px,transparent_10px)] p-1 text-left text-xs text-muted md:min-h-[4.5rem] md:p-2 md:text-sm ${selected === date ? "ring-4 ring-g500" : ""}`}
                  >
                    <b className="text-sm">{num}</b>
                    <span className="w-full text-right">Break</span>
                    <span className="sr-only">{`, ${formatDay(date)}, break`}</span>
                  </button>
                );
              const look = LOOK[lookOf(day)];
              return (
                <button
                  key={date}
                  type="button"
                  aria-pressed={selected === date}
                  onClick={() => open(date)}
                  className={`flex min-h-14 flex-col justify-between rounded-xl border p-1 text-left text-xs md:min-h-[4.5rem] md:p-2 md:text-sm ${look.cls} ${selected === date ? "ring-4 ring-g500" : ""}`}
                >
                  <b className="text-sm md:text-base">{num}</b>
                  <span className="w-full text-right font-bold">{look.text(day.count, day.total)}</span>
                  <span className="sr-only">{`, ${formatDay(date)}, ${look.label}${day.total ? `, ${day.count} of ${day.total}` : ""}`}</span>
                </button>
              );
            })}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Key">
            <li>✓ Done</li>
            <li>1/2 Partly done</li>
            <li className="inline-flex items-center gap-1"><Icon name="warning" className="size-3" /> ! Missed</li>
            <li>Thick outline: today</li>
            <li>Hatched: break, no homework</li>
          </ul>
        </div>

        <div ref={panel} className="mt-3 rounded-xl border border-line bg-card p-3 md:mt-0" aria-live="polite">
          {!selected ? (
            <p className="text-muted">Tap a day to fill it in or see what was done.</p>
          ) : calByDate.get(selected)?.off ? (
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-lg font-bold">{formatDay(selected)}</h3>
                <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-gtext underline" onClick={() => setSelected(null)}>Close</button>
              </div>
              <p className="mb-2">Break: no homework this day.</p>
              <button type="button" className="inline-flex min-h-11 items-center px-2 text-gtext underline" aria-label={`Switch back on ${formatDay(selected)}`} onClick={() => void onSetOff(selected, false)}>Switch back on</button>
            </div>
          ) : !sel ? (
            <p className="text-muted">Tap a day to fill it in or see what was done.</p>
          ) : (
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-lg font-bold">
                  {formatDay(selected)}
                  {selected === today && <span className="ml-2 rounded-md bg-g700 px-2 py-0.5 text-sm font-normal text-white">Today</span>}
                </h3>
                <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-gtext underline" onClick={() => setSelected(null)}>Close</button>
              </div>
              <p className="mb-2 text-sm">
                {sel.state === "missed" && "Missed. "}
                {sel.state === "madeUp" && `Made up on ${formatDay(sel.madeUpOn!)}. `}
                {sel.count} of {sel.total} done.
                {sel.state === "missed" && " Fill it in here to make it up."}
              </p>
              <div className="space-y-3">
                {tasks.filter((t) => !t.pickOne).map((task) => (
                  <MarkControl key={task.id} task={task} day={selected} value={values.get(`${task.id}|${selected}`) ?? ""} disabled={selFuture} onSave={onSave} />
                ))}
                {tasks.some((t) => t.pickOne) && <ChoiceBoard key={selected} tasks={tasks.filter((t) => t.pickOne)} day={selected} values={values} disabled={selFuture} onSave={onSave} />}
                {selFuture && <p className="text-sm text-muted">This day has not come yet.</p>}
                <button type="button" className="inline-flex min-h-11 items-center px-2 text-gtext underline" aria-label={`Switch off (break) ${formatDay(selected)}`} onClick={() => void onSetOff(selected, true)}>Switch off (break)</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
