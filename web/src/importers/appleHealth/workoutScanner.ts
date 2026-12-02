// Reads <Workout ...> tags out of an Apple Health export.xml that arrives in pieces (HLT-03, ADR-0009). The file can be hundreds of megabytes, with
// millions of <Record> lines, so nothing here keeps more than one unfinished tag: text goes through, workout tags come out. Only the attributes
// of a workout's opening tag are read; its children (events, statistics, route) are ignored.

export interface RawWorkout {
  workoutActivityType?: string;
  duration?: string;
  durationUnit?: string;
  startDate?: string;
}

const OPEN = "<Workout ";
/** A tag longer than this is not a real one; the scanner drops it rather than grow without end. */
const MAX_TAG_LENGTH = 64 * 1024;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (value: string) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_m, name: string) => ENTITIES[name]!);

/** Index of the ">" that closes the tag that starts at `from`, ignoring any ">" inside a quoted value. -1 when the tag is not complete yet. */
function tagEnd(text: string, from: number): number {
  let quote = "";
  for (let i = from; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ">") return i;
  }
  return -1;
}

function attributes(tag: string): RawWorkout {
  const found: Record<string, string> = {};
  for (const match of tag.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) found[match[1]!] = decode(match[2] ?? match[3] ?? "");
  return found;
}

export class WorkoutScanner {
  private carry = "";

  /** Feed the next piece of text; returns the workouts whose opening tag finished in it. A tag split across pieces is completed by the next piece. */
  push(chunk: string): RawWorkout[] {
    const text = this.carry + chunk;
    this.carry = "";
    const found: RawWorkout[] = [];
    let from = 0;
    for (;;) {
      const at = text.indexOf(OPEN, from);
      if (at < 0) {
        // Keep the last few characters, in case "<Workout " is split between this piece and the next.
        this.carry = text.slice(Math.max(from, text.length - (OPEN.length - 1)));
        return found;
      }
      const end = tagEnd(text, at + OPEN.length);
      if (end < 0) {
        this.carry = text.length - at > MAX_TAG_LENGTH ? "" : text.slice(at);
        return found;
      }
      found.push(attributes(text.slice(at + OPEN.length, end)));
      from = end + 1;
    }
  }
}
