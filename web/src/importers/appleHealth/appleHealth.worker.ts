// The Web Worker that reads an Apple Health export off the main thread (HLT-03, AC-HLT-03.3), so the page stays responsive however large the file is.
// It gets the File, streams it through readHealthExport, and answers with progress and then the workout rows only. Nothing from the file is kept.
import { HealthExportError, readHealthExport } from "./healthExport";

interface WorkerScope {
  onmessage: ((event: MessageEvent<{ file: File }>) => void) | null;
  postMessage(message: unknown): void;
}
const scope = self as unknown as WorkerScope;

scope.onmessage = async (event) => {
  const { file } = event.data;
  let last = 0;
  try {
    const result = await readHealthExport(file.stream(), file.size, {
      onProgress: (progress) => {
        const now = Date.now();
        if (now - last < 100 && progress.bytesRead < progress.totalBytes) return; // at most ten updates a second
        last = now;
        scope.postMessage({ type: "progress", ...progress });
      },
    });
    scope.postMessage({ type: "done", ...result });
  } catch (error) {
    scope.postMessage({ type: "error", code: error instanceof HealthExportError ? error.code : "read_failed" });
  }
};
