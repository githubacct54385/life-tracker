import { afterEach, describe, expect, it, vi } from "vitest";
import type { HealthWorkoutRow } from "@life-tracker/shared";
import { readInWorker, saveInBatches } from "./readInWorker";

// A stand-in for the browser's Worker, so the messages the real worker sends can be played back one by one.
class FakeWorker {
  static last: FakeWorker;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  posted: unknown[] = [];
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(message: unknown) {
    this.posted.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  say(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

afterEach(() => vi.unstubAllGlobals());
const start = (onProgress = vi.fn()) => {
  vi.stubGlobal("Worker", FakeWorker);
  const file = new File(["x"], "export.zip");
  return { job: readInWorker(file, onProgress), onProgress, file, worker: FakeWorker.last };
};
const row: HealthWorkoutRow = { startedAt: "2026-11-05T13:12:33.000Z", date: "2026-11-05", type: "Run", minutes: 32 };

describe("reading in a background worker (HLT-03)", () => {
  it("[AC-HLT-03.3] hands the file to the worker, passes its progress on, and answers with the workouts when it is done, ending the worker", async () => {
    const { job, onProgress, file, worker } = start();
    expect(worker.posted).toEqual([{ file }]);
    worker.say({ type: "progress", bytesRead: 10, totalBytes: 100, found: 2 });
    worker.say({ type: "progress" }); // a progress message with no numbers is read as zeros, not as a failure
    expect(onProgress.mock.calls).toEqual([[{ bytesRead: 10, totalBytes: 100, found: 2 }], [{ bytesRead: 0, totalBytes: 0, found: 0 }]]);
    worker.say({ type: "done", workouts: [row], skipped: 3 });
    await expect(job.result).resolves.toEqual({ workouts: [row], skipped: 3 });
    expect(worker.terminated).toBe(true);
  });

  it("[AC-HLT-03.3] a finished answer with nothing in it is no workouts and none skipped", async () => {
    const { job, worker } = start();
    worker.say({ type: "done" });
    await expect(job.result).resolves.toEqual({ workouts: [], skipped: 0 });
  });

  it("[AC-HLT-03.7] passes on the reason the worker gives for a failure, and reads an unknown or missing reason as 'could not be read'", async () => {
    for (const [message, code] of [[{ type: "error", code: "not_a_zip" }, "not_a_zip"], [{ type: "error", code: "no_export_xml" }, "no_export_xml"], [{ type: "error" }, "read_failed"]] as const) {
      const { job, worker } = start();
      worker.say(message);
      await expect(job.result, code).rejects.toMatchObject({ code });
      expect(worker.terminated).toBe(true);
    }
  });

  it("[AC-HLT-03.7] a worker that dies (the phone ran out of memory) is the 'too large for this device' answer", async () => {
    const { job, worker } = start();
    worker.onerror?.();
    await expect(job.result).rejects.toMatchObject({ code: "too_large" });
    expect(worker.terminated).toBe(true);
  });

  it("[AC-HLT-03.3] stopping ends the worker, and with it everything it had read", () => {
    const { job, worker } = start();
    job.cancel();
    expect(worker.terminated).toBe(true);
  });

  it("[AC-HLT-03.3] ignores a message of a kind it does not know", () => {
    const { onProgress, worker } = start();
    worker.say({ type: "hello" });
    expect(onProgress).not.toHaveBeenCalled();
    expect(worker.terminated).toBe(false);
  });
});

describe("saving in batches (HLT-03)", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...row, startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }));

  it("[AC-HLT-03.6] sends 500 at a time, adds up the answers, and reports progress after each batch", async () => {
    const importWorkouts = vi.fn(async (batch: readonly HealthWorkoutRow[]) => ({ imported: batch.length, duplicates: 0 }));
    const progress = vi.fn();
    expect(await saveInBatches({ importWorkouts }, many(1001), progress)).toEqual({ imported: 1001, duplicates: 0 });
    expect(importWorkouts.mock.calls.map(([b]) => b.length)).toEqual([500, 500, 1]);
    expect(progress.mock.calls).toEqual([[500, 1001], [1000, 1001], [1001, 1001]]);
  });

  it("[AC-HLT-03.2] stops sending when told to, keeps what already went in, and sends nothing for an empty list", async () => {
    const importWorkouts = vi.fn(async (batch: readonly HealthWorkoutRow[]) => ({ imported: batch.length, duplicates: 0 }));
    let stop = false;
    importWorkouts.mockImplementationOnce(async (batch) => {
      stop = true; // the person leaves while the first batch is in flight
      return { imported: batch.length, duplicates: 0 };
    });
    expect(await saveInBatches({ importWorkouts }, many(1200), undefined, () => stop)).toEqual({ imported: 500, duplicates: 0 });
    expect(importWorkouts).toHaveBeenCalledTimes(1);
    expect(await saveInBatches({ importWorkouts }, [])).toEqual({ imported: 0, duplicates: 0 });
    expect(importWorkouts).toHaveBeenCalledTimes(1);
  });
});
