import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router";
import type { HealthWorkoutRow, ImportWorkoutsResult } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { exportLimitFor, type HealthExportErrorCode } from "../../importers/appleHealth/healthLimits";
import { readInWorker, saveInBatches, type ReadExport, type ReadProgress, type ReadingJob } from "../../importers/appleHealth/readInWorker";
import { Button } from "../../ui/Button";
import { FailureText } from "../../ui/FailureText";
import { shortDate } from "../car/readingFormat";
import { Page } from "../Page";

const PROBLEMS: Record<HealthExportErrorCode, string> = {
  not_a_zip: "That is not a ZIP file. Choose the export.zip that the Health app made.",
  no_export_xml: "That ZIP has no export.xml inside, so it does not look like an Apple Health export.",
  too_large: "This export is too large to open on this device. Nothing was saved. Import it from a computer instead: open this page there and choose the same file.",
  read_failed: "That file could not be read. Nothing was saved.",
  cancelled: "Cancelled. Nothing was saved.",
};

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024).toLocaleString("en-US")} MB`;

interface Found {
  workouts: HealthWorkoutRow[];
  skipped: number;
}

/**
 * Health > Import from Apple Health (HLT-03, ADR-0009). The export ZIP is opened here, on this device, in a Web Worker: only the workouts are read, the
 * file and its XML are never sent anywhere, and nothing is kept from them. Only the workout rows go to the API, a batch at a time. Importing the
 * same export again adds nothing. `readExport` and `limitBytes` are props so a test can use a fake reader and a small limit.
 */
export function ImportHealthPage({ readExport = readInWorker, limitBytes = exportLimitFor({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints }) }: { readExport?: ReadExport; limitBytes?: number } = {}) {
  const api = useApi();
  const job = useRef<ReadingJob | undefined>(undefined);
  const [file, setFile] = useState<File | undefined>(undefined);
  const [progress, setProgress] = useState<ReadProgress | undefined>(undefined);
  const [found, setFound] = useState<Found | undefined>(undefined);
  const [saving, setSaving] = useState<{ done: number; total: number } | undefined>(undefined);
  const [result, setResult] = useState<ImportWorkoutsResult | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [saveFailed, setSaveFailed] = useState(false);
  const [inputKey, setInputKey] = useState(0);

  const left = useRef(false);
  useEffect(() => {
    left.current = false; // (a development double-mount runs this again)
    return () => {
      left.current = true;
      job.current?.cancel(); // leaving the page stops the reading, and the saving after the batch in flight
    };
  }, []);

  function reset() {
    job.current?.cancel();
    job.current = undefined;
    setFile(undefined);
    setProgress(undefined);
    setFound(undefined);
    setSaving(undefined);
    setResult(undefined);
    setProblem(undefined);
    setSaveFailed(false);
    setInputKey((key) => key + 1); // a fresh file box, so the same file can be chosen again
  }

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    reset();
    if (!chosen) return;
    if (chosen.size > limitBytes) {
      setProblem(PROBLEMS.too_large); // refused before anything is read
      return;
    }
    setFile(chosen);
    setProgress({ bytesRead: 0, totalBytes: chosen.size, found: 0 });
    const started = readExport(chosen, setProgress);
    job.current = started;
    try {
      const read = await started.result;
      if (job.current !== started) return; // cancelled, or another file was chosen, while it was reading: a late answer is ignored
      setFound(read);
    } catch (error) {
      if (job.current !== started) return; // another file was chosen or the page was left
      setProblem(PROBLEMS[(error as { code?: HealthExportErrorCode }).code ?? "read_failed"]);
    } finally {
      if (job.current === started) {
        job.current = undefined;
        setProgress(undefined);
      }
    }
  }

  function cancel() {
    job.current?.cancel();
    job.current = undefined;
    setProgress(undefined);
    setFile(undefined);
    setProblem(PROBLEMS.cancelled);
    setInputKey((key) => key + 1);
  }

  async function save() {
    if (!found) return;
    setSaveFailed(false);
    setSaving({ done: 0, total: found.workouts.length });
    try {
      const saved = await saveInBatches(api, found.workouts, (done, total) => !left.current && setSaving({ done, total }), () => left.current);
      if (left.current) return;
      setResult(saved);
      setFound(undefined);
    } catch {
      setSaveFailed(true); // a batch that went through stays saved, and starting again skips it
    } finally {
      setSaving(undefined);
    }
  }

  const reading = progress !== undefined;
  const byType = found ? [...found.workouts.reduce((map, w) => map.set(w.type, (map.get(w.type) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]) : [];
  const dates = found ? found.workouts.map((w) => w.date).sort() : [];
  const percent = progress && progress.totalBytes > 0 ? Math.min(100, Math.floor((progress.bytesRead / progress.totalBytes) * 100)) : 0;

  return (
    <Page title="Import from Apple Health">
      <div className="space-y-4 text-ink">
        <p className="text-muted">
          Bring in the workouts your watch recorded. On your iPhone: open the Health app, tap your picture, choose Export All Health Data, and save the ZIP to Files. Then choose it here. The file is opened on this device and is never uploaded: only the workouts are saved, and importing the same file again adds nothing.
        </p>
        <label className="block font-bold" htmlFor="health-file">
          Apple Health export (ZIP)
        </label>
        <input key={inputKey} id="health-file" type="file" accept=".zip,application/zip" className="block min-h-11 w-full text-ink" disabled={reading || saving !== undefined} onChange={(e) => void choose(e)} />

        {reading && file && (
          <div role="status" className="space-y-2 rounded-2xl border border-line bg-card p-4">
            <p>
              Reading {file.name} ({megabytes(file.size)})… {percent}%. Workouts found so far: {progress.found.toLocaleString("en-US")}.
            </p>
            <progress aria-label="Reading the export" className="block h-3 w-full" max={100} value={percent} />
            <Button variant="ghost" onClick={cancel}>Cancel</Button>
          </div>
        )}

        {problem && <p role="alert" className="rounded-xl border border-ink bg-sunk px-4 py-3 text-sm">{problem}</p>}

        {found && !result && (
          <section aria-labelledby="health-found" className="space-y-3 rounded-2xl border border-line bg-card p-4">
            <h2 id="health-found" className="font-bold">
              Found in this export
            </h2>
            {found.workouts.length === 0 ? (
              <p>No workouts were found in this export, so there is nothing to import.</p>
            ) : (
              <>
                <p>
                  {found.workouts.length.toLocaleString("en-US")} {found.workouts.length === 1 ? "workout" : "workouts"}, from {shortDate(dates[0]!)} to {shortDate(dates.at(-1)!)}. Workouts already saved are skipped.
                </p>
                <ul className="list-disc pl-5 text-sm">
                  {byType.map(([type, count]) => (
                    <li key={type}>
                      {type}: {count.toLocaleString("en-US")}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {found.skipped > 0 && <p className="text-sm text-muted">{found.skipped.toLocaleString("en-US")} {found.skipped === 1 ? "workout" : "workouts"} could not be used (no readable start time, or a length of under half a minute or over a day) and will be left out.</p>}
            {saving && (
              <div role="status" className="space-y-2">
                <p>
                  Saving… {saving.done.toLocaleString("en-US")} of {saving.total.toLocaleString("en-US")}.
                </p>
                <progress aria-label="Saving the workouts" className="block h-3 w-full" max={saving.total} value={saving.done} />
              </div>
            )}
            {saveFailed && (
              <p role="alert" className="rounded-xl border border-ink bg-sunk px-4 py-3 text-sm">
                <FailureText fallback="That did not finish. What was already saved stays saved; press Import again and the rest will be added, with nothing doubled." />
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {found.workouts.length > 0 && (
                <Button busy={saving !== undefined} onClick={() => void save()}>
                  Import {found.workouts.length.toLocaleString("en-US")} {found.workouts.length === 1 ? "workout" : "workouts"}
                </Button>
              )}
              <Button variant="ghost" disabled={saving !== undefined} onClick={reset}>
                Start over
              </Button>
            </div>
          </section>
        )}

        {result && (
          <section aria-labelledby="health-done" className="space-y-3 rounded-2xl border border-line bg-card p-4">
            <h2 id="health-done" className="font-bold">
              Done
            </h2>
            <p role="status">
              Imported {result.imported.toLocaleString("en-US")} {result.imported === 1 ? "workout" : "workouts"}.{result.duplicates > 0 ? ` ${result.duplicates.toLocaleString("en-US")} ${result.duplicates === 1 ? "was" : "were"} already saved and left alone.` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link to="/health" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-g700 px-4 py-3 font-bold text-white">
                Back to Health
              </Link>
              <Button variant="ghost" onClick={reset}>
                Import another file
              </Button>
            </div>
          </section>
        )}
      </div>
    </Page>
  );
}
