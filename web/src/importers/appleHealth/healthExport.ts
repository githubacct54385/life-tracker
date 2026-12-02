import { Unzip, UnzipInflate, type UnzipFile } from "fflate";
import type { HealthWorkoutRow } from "@life-tracker/shared";
import { HealthExportError } from "./healthLimits";
import { toHealthRow } from "./workoutMap";
import { WorkoutScanner } from "./workoutScanner";

// Opens an Apple Health export ZIP in the browser and reads only the workouts from it (HLT-03, ADR-0009). The ZIP is streamed: a piece at a time goes
// through a streaming unzip, a streaming text decoder and the workout scanner, so memory stays small however large the file is. The file and its XML
// never leave the device and nothing is kept from them except the workout rows.

export { HealthExportError, exportLimitFor, HEALTH_LIMITS, type HealthExportErrorCode } from "./healthLimits";

export interface HealthReadResult {
  workouts: HealthWorkoutRow[];
  /** Workouts found in the file that could not be used (no readable start, or a length of nothing or over a day). */
  skipped: number;
}

export interface HealthReadOptions {
  /** Called as the file is read: the bytes of the ZIP read so far and the workouts found so far. */
  onProgress?: (progress: { bytesRead: number; totalBytes: number; found: number }) => void;
  signal?: AbortSignal;
}

const ZIP_START = [0x50, 0x4b]; // "PK"
const isExportXml = (name: string) => /(^|\/)export\.xml$/i.test(name);

/** Reads the workouts out of an export given as a stream of bytes. `totalBytes` is only for the progress figure. */
export async function readHealthExport(stream: ReadableStream<Uint8Array>, totalBytes: number, options: HealthReadOptions = {}): Promise<HealthReadResult> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");
  const scanner = new WorkoutScanner();
  const workouts: HealthWorkoutRow[] = [];
  let skipped = 0;
  let found = 0;
  let sawExport = false;
  let failure: HealthExportError | undefined;

  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (file: UnzipFile) => {
    if (sawExport || !isExportXml(file.name)) return; // every other file in the ZIP (photos, routes, ECG) is never opened
    sawExport = true;
    file.ondata = (error, data, final) => {
      if (error) {
        failure = new HealthExportError("read_failed");
        return;
      }
      for (const raw of scanner.push(decoder.decode(data, { stream: !final }))) {
        found++;
        const row = toHealthRow(raw);
        if (row) workouts.push(row);
        else skipped++;
      }
    };
    file.start();
  };

  let bytesRead = 0;
  try {
    const head: number[] = []; // the first two bytes may arrive in separate pieces
    for (;;) {
      if (options.signal?.aborted) throw new HealthExportError("cancelled");
      const { done, value } = await reader.read();
      if (done) break;
      for (let i = 0; head.length < 2 && i < value.length; i++) head.push(value[i]!);
      if (head.length === 2 && (head[0] !== ZIP_START[0] || head[1] !== ZIP_START[1])) throw new HealthExportError("not_a_zip");
      unzip.push(value, false);
      if (failure) throw failure;
      bytesRead += value.length;
      options.onProgress?.({ bytesRead, totalBytes, found });
    }
    if (head.length < 2) throw new HealthExportError("not_a_zip");
    unzip.push(new Uint8Array(0), true);
    if (failure) throw failure;
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof HealthExportError) throw error;
    // The browser ran out of memory or the file stopped being readable: say so, and keep nothing.
    throw new HealthExportError(error instanceof RangeError ? "too_large" : "read_failed");
  }
  if (!sawExport) throw new HealthExportError("no_export_xml");
  options.onProgress?.({ bytesRead, totalBytes, found });
  return { workouts, skipped };
}
