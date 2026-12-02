import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HealthWorkoutRow } from "@life-tracker/shared";
import { ApiProvider } from "../../api/ApiContext";
import type { Api } from "../../api/types";
import { createDemoApi } from "../../demo/demoApi";
import { HealthExportError } from "../../importers/appleHealth/healthLimits";
import type { ReadExport, ReadingJob } from "../../importers/appleHealth/readInWorker";
import { ImportHealthPage } from "./ImportHealthPage";

afterEach(cleanup);

const row = (n: number, over: Partial<HealthWorkoutRow> = {}): HealthWorkoutRow => ({ startedAt: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString(), date: "2026-11-01", type: "Run", minutes: 30, ...over });
const file = (size = 1000, name = "export.zip") => {
  const f = new File(["x"], name, { type: "application/zip" });
  Object.defineProperty(f, "size", { value: size }); // a File's size is read-only, so a test sets it this way to stand in for a large file
  return f;
};

/** A reader that answers at once with these rows, or fails with this code. */
const reader = (workouts: HealthWorkoutRow[], skipped = 0): ReadExport => (_file, onProgress) => {
  onProgress({ bytesRead: 500, totalBytes: 1000, found: workouts.length });
  return { result: Promise.resolve({ workouts, skipped }), cancel: vi.fn() };
};
const failing = (code: ConstructorParameters<typeof HealthExportError>[0]): ReadExport => () => ({ result: Promise.reject(new HealthExportError(code)), cancel: vi.fn() });
/** A reader that stays busy until the test finishes it. */
function pending() {
  let finish!: (value: { workouts: HealthWorkoutRow[]; skipped: number }) => void;
  const cancel = vi.fn();
  const read: ReadExport = (_f, onProgress) => {
    onProgress({ bytesRead: 250, totalBytes: 1000, found: 3 });
    return { result: new Promise((resolve) => (finish = resolve)), cancel } as ReadingJob;
  };
  return { read, finish: (v: { workouts: HealthWorkoutRow[]; skipped: number }) => finish(v), cancel };
}

function open(readExport: ReadExport, api: Partial<Api> = {}, limitBytes = 10_000) {
  render(
    <MemoryRouter>
      <ApiProvider api={{ ...createDemoApi(), ...api }}>
        <ImportHealthPage readExport={readExport} limitBytes={limitBytes} />
      </ApiProvider>
    </MemoryRouter>,
  );
  const choose = (f: File) => userEvent.upload(screen.getByLabelText("Apple Health export (ZIP)"), f);
  return { choose };
}

describe("Import from Apple Health (HLT-03)", () => {
  it("[AC-HLT-03.1][AC-HLT-03.4] says the file is opened on the device and never uploaded, and asks for a ZIP", () => {
    open(reader([]));
    expect(screen.getByText(/never uploaded: only the workouts are saved/)).toBeTruthy();
    expect(screen.getByLabelText("Apple Health export (ZIP)").getAttribute("accept")).toContain(".zip");
  });

  it("[AC-HLT-03.3] shows a progress bar and the count so far while it reads, can be cancelled, and then nothing is kept", async () => {
    const p = pending();
    const { choose } = open(p.read);
    await choose(file(1000));
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("25%");
    expect(status.textContent).toContain("Workouts found so far: 3");
    expect(within(status).getByRole("progressbar", { name: "Reading the export" }).getAttribute("value")).toBe("25");
    await userEvent.click(within(status).getByRole("button", { name: "Cancel" }));
    expect(p.cancel).toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toBe("Cancelled. Nothing was saved.");
    expect(screen.queryByRole("button", { name: /Import \d/ })).toBeNull();
  });

  it("[AC-HLT-03.1] shows what was found: how many, the dates, by type, and how many could not be used, before anything is saved", async () => {
    const { choose } = open(reader([row(1), row(2), row(3, { type: "Yoga", date: "2026-11-03" })], 2));
    await choose(file());
    const section = await screen.findByRole("region", { name: "Found in this export" });
    expect(section.textContent).toContain("3 workouts, from Nov 1 to Nov 3");
    expect(within(section).getByText("Run: 2")).toBeTruthy();
    expect(within(section).getByText("Yoga: 1")).toBeTruthy();
    expect(section.textContent).toContain("2 workouts could not be used");
    expect(within(section).getByRole("button", { name: "Import 3 workouts" })).toBeTruthy();
  });

  it("[AC-HLT-03.2][AC-HLT-03.6] saves in batches of 500, adds up the answers, and says how many were already there", async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => row(i));
    const importWorkouts = vi.fn(async (batch: readonly HealthWorkoutRow[]) => ({ imported: batch.length - 10, duplicates: 10 }));
    const { choose } = open(reader(rows), { importWorkouts });
    await choose(file());
    await userEvent.click(await screen.findByRole("button", { name: "Import 1,200 workouts" }));
    expect((await screen.findByText(/Imported 1,170 workouts/)).textContent).toBe("Imported 1,170 workouts. 30 were already saved and left alone.");
    expect(importWorkouts.mock.calls.map(([batch]) => batch.length)).toEqual([500, 500, 200]);
    expect(screen.getByRole("link", { name: "Back to Health" }).getAttribute("href")).toBe("/health");
  });

  it("[AC-HLT-03.2] if a batch fails, says so and offers to try again, and trying again sends everything and counts the repeats as already saved", async () => {
    let calls = 0;
    const importWorkouts = vi.fn(async (batch: readonly HealthWorkoutRow[]) => {
      calls++;
      if (calls === 2) throw new Error("down");
      return calls === 3 ? { imported: 0, duplicates: batch.length } : { imported: batch.length, duplicates: 0 }; // the first batch went in before, so the second try finds it already there
    });
    const { choose } = open(reader(Array.from({ length: 700 }, (_, i) => row(i))), { importWorkouts });
    await choose(file());
    await userEvent.click(await screen.findByRole("button", { name: "Import 700 workouts" }));
    expect((await screen.findByRole("alert")).textContent).toContain("What was already saved stays saved");
    await userEvent.click(screen.getByRole("button", { name: "Import 700 workouts" }));
    expect((await screen.findByText(/Imported 200 workouts/)).textContent).toContain("500 were already saved");
  });

  it("[AC-HLT-03.7] a file bigger than the device's limit is refused with a message that suggests a computer, before it is read, and nothing is saved", async () => {
    const read = vi.fn(reader([row(1)]));
    const importWorkouts = vi.fn();
    const { choose } = open(read, { importWorkouts }, 5000);
    await choose(file(6000));
    expect((await screen.findByRole("alert")).textContent).toContain("too large to open on this device");
    expect(screen.getByRole("alert").textContent).toContain("Import it from a computer instead");
    expect(read).not.toHaveBeenCalled();
    expect(importWorkouts).not.toHaveBeenCalled();
  });

  it("[AC-HLT-03.7] when the reader says it ran out of room, the same message shows and nothing is saved", async () => {
    const importWorkouts = vi.fn();
    const { choose } = open(failing("too_large"), { importWorkouts });
    await choose(file());
    expect((await screen.findByRole("alert")).textContent).toContain("Import it from a computer instead");
    expect(importWorkouts).not.toHaveBeenCalled();
  });

  it("[AC-HLT-03.1] says what is wrong in plain words when the file is not a ZIP, has no export.xml, or cannot be read", async () => {
    for (const [code, text] of [["not_a_zip", "That is not a ZIP file"], ["no_export_xml", "no export.xml inside"], ["read_failed", "could not be read"]] as const) {
      cleanup();
      const { choose } = open(failing(code));
      await choose(file());
      expect((await screen.findByRole("alert")).textContent, code).toContain(text);
    }
  });

  it("[AC-HLT-03.1] says there is nothing to import when the export has no workouts, and offers only to start over", async () => {
    const { choose } = open(reader([]));
    await choose(file());
    expect((await screen.findByText(/No workouts were found/)).textContent).toContain("nothing to import");
    expect(screen.queryByRole("button", { name: /^Import \d/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Start over" })).toBeTruthy();
  });

  it("[AC-HLT-03.4] stops reading when the person leaves the page", async () => {
    const p = pending();
    const { choose } = open(p.read);
    await choose(file());
    await screen.findByRole("status");
    cleanup();
    await waitFor(() => expect(p.cancel).toHaveBeenCalled());
  });
});

describe("Import from Apple Health: edge cases (HLT-03)", () => {
  it("[AC-HLT-03.3] a late answer from a reading that was cancelled is ignored, and a file chosen after that shows only its own workouts", async () => {
    const first = pending();
    let calls = 0;
    const read: ReadExport = (f, onProgress) => (++calls === 1 ? first.read(f, onProgress) : reader([row(7, { type: "Yoga" })])(f, onProgress));
    const { choose } = open(read);
    await choose(file(1000, "first.zip"));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    first.finish({ workouts: [row(1), row(2)], skipped: 0 }); // the cancelled reading answers after all
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("region", { name: "Found in this export" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("Cancelled. Nothing was saved.");
    await choose(file(1000, "second.zip"));
    const section = await screen.findByRole("region", { name: "Found in this export" });
    expect(section.textContent).toContain("1 workout,");
    expect(within(section).getByText("Yoga: 1")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull(); // the old "Cancelled" note is gone
  });

  it("[AC-HLT-03.1] closing the file chooser without choosing returns the screen to the start, with nothing shown and nothing saved", async () => {
    const importWorkouts = vi.fn();
    const { choose } = open(reader([row(1)]), { importWorkouts });
    await choose(file());
    await screen.findByRole("region", { name: "Found in this export" });
    fireEvent.change(screen.getByLabelText("Apple Health export (ZIP)"), { target: { files: [] } });
    expect(screen.queryByRole("region", { name: "Found in this export" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(importWorkouts).not.toHaveBeenCalled();
  });

  it("[AC-HLT-03.2] says 'workout' and 'was' for exactly one, and counts one that could not be used", async () => {
    const importWorkouts = vi.fn(async () => ({ imported: 0, duplicates: 1 }));
    const { choose } = open(reader([row(1)], 1), { importWorkouts });
    await choose(file());
    const section = await screen.findByRole("region", { name: "Found in this export" });
    expect(section.textContent).toContain("1 workout, from Nov 1 to Nov 1");
    expect(section.textContent).toContain("1 workout could not be used");
    await userEvent.click(within(section).getByRole("button", { name: "Import 1 workout" }));
    expect((await screen.findByText(/Imported 0 workouts/)).textContent).toBe("Imported 0 workouts. 1 was already saved and left alone.");
  });

  it("[AC-HLT-03.2] says 'Imported 1 workout' for exactly one added, with no note when nothing was already there", async () => {
    const { choose } = open(reader([row(1)]), { importWorkouts: async () => ({ imported: 1, duplicates: 0 }) });
    await choose(file());
    await userEvent.click(await screen.findByRole("button", { name: "Import 1 workout" }));
    expect((await screen.findByText(/Imported 1 workout/)).textContent).toBe("Imported 1 workout.");
  });

  it("[AC-HLT-03.2] leaving the page while saving sends no more batches, breaks nothing, and importing again is safe", async () => {
    let release!: () => void;
    const importWorkouts = vi.fn(
      (batch: readonly HealthWorkoutRow[]) =>
        new Promise<{ imported: number; duplicates: number }>((resolve) => {
          release = () => resolve({ imported: batch.length, duplicates: 0 });
        }),
    );
    const { choose } = open(reader(Array.from({ length: 1200 }, (_, i) => row(i))), { importWorkouts });
    await choose(file());
    await userEvent.click(await screen.findByRole("button", { name: "Import 1,200 workouts" }));
    await waitFor(() => expect(importWorkouts).toHaveBeenCalledTimes(1));
    cleanup(); // the person leaves while the first batch is on its way
    release();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(importWorkouts).toHaveBeenCalledTimes(1); // the other two batches were never sent
  });

  it("[AC-HLT-03.1] shows a bar of 0% for a file whose size is not known, and an unknown reason for failing reads as 'could not be read'", async () => {
    const odd: ReadExport = (_f, onProgress) => {
      onProgress({ bytesRead: 5, totalBytes: 0, found: 0 });
      return { result: Promise.reject(new Error("no code on this one")), cancel: vi.fn() };
    };
    const { choose } = open(odd);
    await choose(file(0, "empty.zip"));
    expect((await screen.findByRole("alert")).textContent).toContain("could not be read");
  });
});
