import type { Api } from "../../api/types";
import { MAX_HEALTH_IMPORT_BATCH, type HealthWorkoutRow, type ImportWorkoutsResult } from "@life-tracker/shared";
import { HealthExportError, type HealthExportErrorCode } from "./healthLimits";
import type { HealthReadResult } from "./healthExport";

export interface ReadProgress {
  bytesRead: number;
  totalBytes: number;
  found: number;
}

/** A reading in progress: its answer, and a way to stop it. */
export interface ReadingJob {
  result: Promise<HealthReadResult>;
  cancel(): void;
}

export type ReadExport = (file: File, onProgress: (progress: ReadProgress) => void) => ReadingJob;

/** Starts reading in a Web Worker, so the page keeps responding. Stopping ends the worker, and with it everything it had read. */
export const readInWorker: ReadExport = (file, onProgress) => {
  const worker = new Worker(new URL("./appleHealth.worker.ts", import.meta.url), { type: "module" });
  const result = new Promise<HealthReadResult>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<{ type: string; code?: HealthExportErrorCode; workouts?: HealthWorkoutRow[]; skipped?: number } & Partial<ReadProgress>>) => {
      const message = event.data;
      if (message.type === "progress") onProgress({ bytesRead: message.bytesRead ?? 0, totalBytes: message.totalBytes ?? 0, found: message.found ?? 0 });
      else if (message.type === "done") {
        worker.terminate();
        resolve({ workouts: message.workouts ?? [], skipped: message.skipped ?? 0 });
      } else if (message.type === "error") {
        worker.terminate();
        reject(new HealthExportError(message.code ?? "read_failed"));
      }
    };
    // A worker that dies (for example the phone ran out of memory) never sends an answer, so that is the "too large for this device" case.
    worker.onerror = () => {
      worker.terminate();
      reject(new HealthExportError("too_large"));
    };
    worker.postMessage({ file });
  });
  return {
    result,
    cancel() {
      worker.terminate();
    },
  };
};

/**
 * Sends the rows to the API a batch at a time, each batch in its own transaction, and adds up the answers. Sending a batch twice adds nothing the
 * second time, so if one batch fails, or the person leaves, they can simply start the import again.
 */
export async function saveInBatches(api: Pick<Api, "importWorkouts">, rows: readonly HealthWorkoutRow[], onProgress?: (done: number, total: number) => void, shouldStop?: () => boolean): Promise<ImportWorkoutsResult> {
  const total: ImportWorkoutsResult = { imported: 0, duplicates: 0 };
  for (let at = 0; at < rows.length; at += MAX_HEALTH_IMPORT_BATCH) {
    if (shouldStop?.()) break; // the person left the page: no more batches are sent, and the ones already saved stay saved
    const part = await api.importWorkouts(rows.slice(at, at + MAX_HEALTH_IMPORT_BATCH));
    total.imported += part.imported;
    total.duplicates += part.duplicates;
    onProgress?.(Math.min(at + MAX_HEALTH_IMPORT_BATCH, rows.length), rows.length);
  }
  return total;
}
