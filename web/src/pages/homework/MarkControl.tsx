import { useEffect, useState, type FormEvent } from "react";
import { HOMEWORK_LIMITS, type HomeworkTask } from "@life-tracker/shared";
import { Button } from "../../ui/Button";
import { formatDay } from "./homeworkFormat";

const inputClass = "w-full rounded-xl border border-line bg-card px-3 py-3 text-lg text-ink";

/** One task on one day: a text box for a title task, a list for a choice board. A blank value clears it. */
export function MarkControl({ task, day, value, disabled, onSave }: { task: HomeworkTask; day: string; value: string; disabled: boolean; onSave: (task: HomeworkTask, day: string, value: string) => Promise<void> }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const id = `mark-${task.id}-${day}`;
  if (task.kind === "choice") {
    return (
      <div>
        <label className="block text-sm font-bold text-ink" htmlFor={id}>{task.title}</label>
        <select id={id} className={inputClass} value={value} disabled={disabled} onChange={(e) => void onSave(task, day, e.target.value)}>
          <option value="">Not done</option>
          {task.options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void onSave(task, day, text);
      }}
    >
      <div className="min-w-0 flex-1">
        <label className="block text-sm font-bold text-ink" htmlFor={id}>{task.title}</label>
        <input id={id} className={inputClass} value={text} maxLength={HOMEWORK_LIMITS.markValue} autoComplete="off" disabled={disabled} onChange={(e) => setText(e.target.value)} />
      </div>
      <Button type="submit" variant="ghost" disabled={disabled || text.trim() === value} aria-label={`Save ${task.title} for ${formatDay(day)}`}>Save</Button>
    </form>
  );
}
