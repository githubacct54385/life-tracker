import { useState } from "react";
import type { HomeworkTask } from "@life-tracker/shared";
import { MarkControl } from "./MarkControl";

const card = "rounded-xl border border-line bg-card";
const tap = "inline-flex min-h-11 items-center";
/** "Choice Board: Art" shows as "Art": the heading above already says it is the choice board. */
const shortName = (task: HomeworkTask) => task.title.replace(/^choice board:\s*/i, "");

/**
 * The "pick at least one" group of a day, shown one step at a time (HWK-06). Nothing picked: the categories to choose from. A category open:
 * its options, with Back. Something picked: just what was picked, with Change, and "Add another" for extra credit.
 */
export function ChoiceBoard({ tasks, day, values, disabled, onSave }: {
  tasks: HomeworkTask[];
  day: string;
  values: Map<string, string>;
  disabled: boolean;
  onSave: (task: HomeworkTask, day: string, value: string) => Promise<void>;
}) {
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const valueOf = (task: HomeworkTask) => values.get(`${task.id}|${day}`) ?? "";
  const picked = tasks.filter((t) => valueOf(t) !== "");
  const open = tasks.find((t) => t.id === openId);

  const list = (heading: string) => (
    <div>
      <p className="font-bold">{heading}</p>
      <ul className="mt-1 grid grid-cols-2 gap-2">
        {tasks.map((task) => (
          <li key={task.id}>
            <button type="button" disabled={disabled} className={`flex min-h-12 w-full items-center justify-between gap-1 rounded-xl border px-3 text-left font-bold ${valueOf(task) ? "border-2 border-g700 bg-g100" : "border-line bg-card"}`} onClick={() => setOpenId(task.id)}>
              <span>{shortName(task)}</span>
              {valueOf(task) && <span className="text-sm font-normal">✓ picked</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  if (open) {
    const current = valueOf(open);
    const choose = async (value: string) => {
      await onSave(open, day, value);
      setOpenId(null);
      setAdding(false);
    };
    return (
      <div>
        <button type="button" className={`${tap} font-bold text-gtext underline`} onClick={() => setOpenId(null)}>‹ Back</button>
        <fieldset className="mt-1">
          <legend className="font-bold">{shortName(open)}</legend>
          {open.kind === "choice" ? (
            <div className="mt-1 space-y-2">
              {open.options.map((option) => (
                <label key={option} className={`${card} flex min-h-12 items-center gap-3 px-3 py-2 ${current === option ? "border-2 border-g700 bg-g100 font-bold" : ""}`}>
                  <input type="radio" name={`pick-${open.id}-${day}`} className="size-5" checked={current === option} disabled={disabled} onChange={() => void choose(option)} />
                  {option}
                </label>
              ))}
              {current && <button type="button" className={`${tap} text-gtext underline`} disabled={disabled} onClick={() => void choose("")}>Remove this pick</button>}
            </div>
          ) : (
            <div className="mt-1"><MarkControl task={open} day={day} value={current} disabled={disabled} onSave={onSave} /></div>
          )}
        </fieldset>
      </div>
    );
  }

  if (picked.length === 0) return <div>{list("Which one do you want to do?")}<p className="mt-1 text-sm text-muted">Pick at least one.</p></div>;
  if (adding)
    return (
      <div>
        {list("Add another: which one?")}
        <button type="button" className={`${tap} mt-1 text-gtext underline`} onClick={() => setAdding(false)}>Cancel</button>
      </div>
    );
  return (
    <div>
      <p className="font-bold">Choice board</p>
      <ul className="mt-1 space-y-2">
        {picked.map((task) => (
          <li key={task.id} className="flex items-center justify-between gap-2 rounded-xl border-2 border-g700 bg-g100 px-3 py-2">
            <span><strong>{shortName(task)}</strong><br />{valueOf(task)}</span>
            <button type="button" className={`${tap} px-2 text-gtext underline`} aria-label={`Change ${shortName(task)}`} disabled={disabled} onClick={() => setOpenId(task.id)}>Change</button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={disabled} className="mt-2 flex min-h-12 w-full items-center justify-center rounded-xl border-2 border-dashed border-g700 font-bold text-gtext" onClick={() => setAdding(true)}>+ Add another (extra credit)</button>
    </div>
  );
}
