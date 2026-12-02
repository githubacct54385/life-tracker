import { unavailableSentence, type DependencyPart } from "@life-tracker/shared";
import { useUnavailableParts } from "../api/availabilityStatus";
import { DEMO_NOTE, useDemoMode } from "./demoNote";

/**
 * The words for a request that failed. When the server has said a part it needs is not available, this says which one in plain words
 * (AC-OPS-14.4). Otherwise it shows `fallback`. `needs` is the parts the failed request depends on: most pages need the database and
 * the sign-in check, and documents need document storage.
 */
export function FailureText({ fallback, needs = ["database", "signIn"] }: { fallback: string; needs?: readonly DependencyPart[] }) {
  const demo = useDemoMode();
  const relevant = useUnavailableParts().filter((part) => needs.includes(part));
  // In the demo the only thing that can fail is an attempt to change something, and the answer to that is the demo note, never "could not be saved".
  if (demo) return <>{DEMO_NOTE}</>;
  return <>{relevant.length ? `${relevant.map(unavailableSentence).join(" ")} Try again in a few minutes.` : fallback}</>;
}
