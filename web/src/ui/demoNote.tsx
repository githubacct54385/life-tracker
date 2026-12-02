import { createContext, useContext, useSyncExternalStore } from "react";

/**
 * The demo is read-only (SET-10, AC-SET-10.14): save, change and delete buttons stay visible, and pressing one changes nothing and shows this
 * note instead. Everything here is inert in the real app: the context is false and nothing ever announces the note.
 */
export const DEMO_NOTE = "This is a demo with made-up data. Request access to log your own.";

const DemoModeContext = createContext(false);
export const DemoModeProvider = DemoModeContext.Provider;
/** True only inside the demo. */
export const useDemoMode = (): boolean => useContext(DemoModeContext);

/** What the demo's data layer throws when a write is attempted. */
export class DemoReadOnlyError extends Error {
  constructor() {
    super(DEMO_NOTE);
    this.name = "DemoReadOnlyError";
  }
}

let announced = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
/** A write was attempted in the demo: show the note at the top of the screen. */
export function announceDemoNote(): void {
  announced = true;
  emit();
}
export function dismissDemoNote(): void {
  announced = false;
  emit();
}
function useAnnounced(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => announced,
    () => false,
  );
}

/** The note at the top of the demo screen, shown once someone has tried to change something. */
export function DemoNote() {
  const showing = useAnnounced();
  if (!showing) return null;
  return (
    <div role="status" className="sticky top-0 z-20 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-ink bg-sunk px-4 py-3 text-center text-sm text-ink">
      <span>{DEMO_NOTE}</span>
      <a href="/request-access" className="font-bold underline">
        Request access
      </a>
      <button type="button" onClick={dismissDemoNote} className="min-h-11 rounded-lg px-3 font-bold underline">
        Dismiss
      </button>
    </div>
  );
}
