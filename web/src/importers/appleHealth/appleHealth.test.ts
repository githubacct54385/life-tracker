import { describe, expect, it } from "vitest";
import { importWorkoutsRequestSchema } from "@life-tracker/shared";
import { exportLimitFor, HEALTH_LIMITS, HealthExportError, readHealthExport } from "./healthExport";
import { streamOf, syntheticStreamedZip, syntheticXml, syntheticZip, type SyntheticWorkout } from "./syntheticExport";
import { appTypeOf, toHealthRow } from "./workoutMap";
import { WorkoutScanner } from "./workoutScanner";

const WORKOUTS: SyntheticWorkout[] = [
  { type: "HKWorkoutActivityTypeRunning", startDate: "2026-11-05 07:12:33 -0600", duration: "32.4" },
  { type: "HKWorkoutActivityTypeYoga", startDate: "2026-11-06 18:00:00 -0600", duration: "2400", durationUnit: "sec" },
  { type: "HKWorkoutActivityTypeRowing", startDate: "2026-11-07 06:30:00 +0100", duration: "0.75", durationUnit: "hr" },
  { type: "HKWorkoutActivityTypeWalking", startDate: "2026-11-08 12:00:00 -0600", duration: "0.1" }, // six seconds: not a workout
];

const scanAll = (text: string, cuts: number[]) => {
  const scanner = new WorkoutScanner();
  const out = [];
  let at = 0;
  for (const cut of [...cuts, text.length]) {
    out.push(...scanner.push(text.slice(at, cut)));
    at = cut;
  }
  return out;
};

describe("the workout scanner (HLT-03)", () => {
  const xml = syntheticXml({ workouts: WORKOUTS, records: 40 });

  it("[AC-HLT-03.1] reads only the opening tags of workouts, and ignores the records, the events and the statistics inside them", () => {
    const found = scanAll(xml, []);
    expect(found).toHaveLength(4);
    expect(found[0]).toMatchObject({ workoutActivityType: "HKWorkoutActivityTypeRunning", duration: "32.4", durationUnit: "min", startDate: "2026-11-05 07:12:33 -0600" });
    expect(found.every((w) => w.workoutActivityType?.startsWith("HKWorkoutActivityType"))).toBe(true);
  });

  it("[AC-HLT-03.3] gives the same workouts however the text is cut into pieces, even in the middle of a tag or of its name", () => {
    const whole = scanAll(xml, []);
    let seed = 12345; // a fixed seed, so the same cuts are tried every time
    const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31);
    for (let run = 0; run < 200; run++) {
      const cuts = Array.from({ length: next() % 12 }, () => next() % (xml.length + 1)).sort((a, b) => a - b);
      expect(scanAll(xml, cuts), `cuts ${cuts.join(",")}`).toEqual(whole);
    }
    expect(scanAll(xml, Array.from({ length: xml.length - 1 }, (_, i) => i + 1))).toEqual(whole); // one character at a time
  });

  it("[AC-HLT-03.1] reads a '>' inside a quoted value, decodes the XML entities, and drops a tag that never ends instead of growing without end", () => {
    const found = scanAll('<Workout workoutActivityType="HKWorkoutActivityTypeRunning" sourceName="a &gt; b &amp; c" startDate="2026-11-05 07:12:33 -0600" note="x>y">', []);
    expect(found[0]).toMatchObject({ workoutActivityType: "HKWorkoutActivityTypeRunning" });
    expect(found).toHaveLength(1);
    const scanner = new WorkoutScanner();
    scanner.push('<Workout a="' + "x".repeat(100_000));
    expect(scanner.push('"/><Workout workoutActivityType="HKWorkoutActivityTypeYoga" duration="5">')).toEqual([{ workoutActivityType: "HKWorkoutActivityTypeYoga", duration: "5" }]);
  });
});

describe("turning a watch workout into a row (HLT-03)", () => {
  it("[AC-HLT-03.2] maps the known types and calls the rest Other", () => {
    expect(["Running", "Walking", "Cycling", "Swimming", "TraditionalStrengthTraining", "FunctionalStrengthTraining", "Yoga", "Hiking", "Rowing", "Elliptical"].map((n) => appTypeOf(`HKWorkoutActivityType${n}`))).toEqual(["Run", "Walk", "Cycle", "Swim", "Strength", "Strength", "Yoga", "Hike", "Other", "Other"]);
    expect(appTypeOf(undefined)).toBe("Other");
  });

  it("[AC-HLT-03.2][AC-HLT-03.6] gives the start as a UTC instant and the day as the watch wrote it, rounds the length to whole minutes, and handles seconds and hours", () => {
    expect(toHealthRow({ workoutActivityType: "HKWorkoutActivityTypeRunning", duration: "32.4", durationUnit: "min", startDate: "2026-11-05 23:30:00 -0600" })).toEqual({ startedAt: "2026-11-06T05:30:00.000Z", date: "2026-11-05", type: "Run", minutes: 32 });
    expect(toHealthRow({ duration: "2400", durationUnit: "sec", startDate: "2026-11-06 18:00:00 +0000" })?.minutes).toBe(40);
    expect(toHealthRow({ duration: "0.75", durationUnit: "hr", startDate: "2026-11-07 06:30:00 +0100" })?.minutes).toBe(45);
  });

  it("[AC-HLT-03.6] skips a workout with no readable start, no length, a length under half a minute, over a day, or in an unknown unit", () => {
    const base = { startDate: "2026-11-05 07:12:33 -0600", duration: "30", durationUnit: "min" };
    for (const bad of [{ ...base, startDate: "yesterday" }, { ...base, startDate: undefined }, { ...base, duration: undefined }, { ...base, duration: "0.1" }, { ...base, duration: "1441" }, { ...base, durationUnit: "furlong" }, { ...base, duration: "abc" }]) expect(toHealthRow(bad), JSON.stringify(bad)).toBeUndefined();
  });

  it("[AC-HLT-03.6] every row it makes passes the same check the server applies", () => {
    const rows = WORKOUTS.map((w) => toHealthRow({ workoutActivityType: w.type, duration: w.duration, durationUnit: w.durationUnit, startDate: w.startDate })).filter((r) => r !== undefined);
    expect(rows).toHaveLength(3);
    expect(importWorkoutsRequestSchema.safeParse({ rows }).success).toBe(true);
  });
});

describe("odd exports (HLT-03)", () => {
  it("[AC-HLT-03.1] reads a workout whose attributes use single quotes, and keeps a '>' inside a single-quoted value", () => {
    const found = scanAll(`<Workout workoutActivityType='HKWorkoutActivityTypeYoga' duration='5' durationUnit="min" sourceName='a>b' startDate='2026-11-05 07:12:33 -0600'>`, []);
    expect(found).toEqual([{ workoutActivityType: "HKWorkoutActivityTypeYoga", duration: "5", durationUnit: "min", sourceName: "a>b", startDate: "2026-11-05 07:12:33 -0600" }]);
  });

  it("[AC-HLT-03.1] reads only the first export.xml when a ZIP holds two, and never opens the second", async () => {
    const decoy = syntheticXml({ workouts: [{ type: "HKWorkoutActivityTypeSwimming", startDate: "2026-01-01 06:00:00 -0600", duration: "99" }] });
    const bytes = syntheticZip({ workouts: WORKOUTS, extraFiles: { "old_copy/export.xml": decoy } });
    const result = await readHealthExport(streamOf(bytes, 1024), bytes.length);
    expect(result.workouts.map((w) => w.type)).toEqual(["Run", "Yoga", "Other"]);
    expect(result.workouts.some((w) => w.minutes === 99)).toBe(false);
  });

  it("[AC-HLT-03.7] says the file could not be read, keeping nothing, when the compressed data inside the ZIP is damaged", async () => {
    const bytes = syntheticZip({ workouts: WORKOUTS, records: 200 });
    const dataStart = 30 + "apple_health_export/export.xml".length + (bytes[28]! | (bytes[29]! << 8)); // the local header, then the compressed bytes
    bytes.fill(0xff, dataStart, dataStart + 300); // not a valid compressed block
    await expect(readHealthExport(streamOf(bytes, 512), bytes.length)).rejects.toMatchObject({ code: "read_failed" });
  });

  it("[AC-HLT-03.7] says the export is too large when the browser runs out of room while reading, and 'could not be read' for any other failure of the file", async () => {
    const failing = (error: Error) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([0x50, 0x4b, 3, 4]));
        },
        pull(controller) {
          controller.error(error);
        },
      });
    await expect(readHealthExport(failing(new RangeError("Array buffer allocation failed")), 1000)).rejects.toMatchObject({ code: "too_large" });
    await expect(readHealthExport(failing(new Error("disk went away")), 1000)).rejects.toMatchObject({ code: "read_failed" });
  });
});

describe("reading an export ZIP as a stream (HLT-03)", () => {
  const options = { workouts: WORKOUTS, records: 400, extraFiles: { "apple_health_export/workout-routes/route_1.gpx": "<gpx>never opened</gpx>", "apple_health_export/electrocardiograms/ecg.csv": "private,values" } };

  for (const [name, build] of [["sizes in each file's header", syntheticZip], ["a data descriptor after each file (as a streaming zipper writes)", syntheticStreamedZip]] as const) {
    it(`[AC-HLT-03.1][AC-HLT-03.3] reads the workouts from a ZIP with ${name}, in pieces of any size, and skips the unusable one`, async () => {
      const bytes = build(options);
      for (const size of [1, 7, 4096, bytes.length]) {
        const result = await readHealthExport(streamOf(bytes, size), bytes.length);
        expect(result.workouts.map((w) => [w.type, w.minutes])).toEqual([["Run", 32], ["Yoga", 40], ["Other", 45]]);
        expect(result.skipped).toBe(1);
      }
    });
  }

  it("[AC-HLT-03.3] reports progress as the file is read, ending at the full size with the workouts found", async () => {
    const bytes = syntheticZip(options);
    const seen: { bytesRead: number; totalBytes: number; found: number }[] = [];
    await readHealthExport(streamOf(bytes, 512), bytes.length, { onProgress: (p) => seen.push(p) });
    expect(seen.length).toBeGreaterThan(3);
    expect(seen.every((p, i) => i === 0 || p.bytesRead >= seen[i - 1]!.bytesRead)).toBe(true);
    expect(seen.at(-1)).toEqual({ bytesRead: bytes.length, totalBytes: bytes.length, found: 4 });
  });

  it("[AC-HLT-03.1][AC-HLT-03.7] refuses a file that is not a ZIP, an empty file, and a ZIP with no export.xml, and keeps nothing", async () => {
    const text = new TextEncoder().encode("this is not a zip");
    await expect(readHealthExport(streamOf(text, 5), text.length)).rejects.toMatchObject({ code: "not_a_zip" });
    await expect(readHealthExport(streamOf(new Uint8Array(0), 5), 0)).rejects.toMatchObject({ code: "not_a_zip" });
    const other = syntheticZip({ workouts: [], extraFiles: {} });
    const noExport = (await import("fflate")).zipSync({ "notes.txt": new TextEncoder().encode("hello") });
    await expect(readHealthExport(streamOf(noExport, 64), noExport.length)).rejects.toMatchObject({ code: "no_export_xml" });
    expect(other.length).toBeGreaterThan(0);
  });

  it("[AC-HLT-03.3] stops when the person cancels, and says it was cancelled", async () => {
    const bytes = syntheticZip(options);
    const controller = new AbortController();
    const promise = readHealthExport(streamOf(bytes, 64), bytes.length, { signal: controller.signal, onProgress: () => controller.abort() });
    await expect(promise).rejects.toMatchObject({ code: "cancelled" });
    expect(new HealthExportError("cancelled").code).toBe("cancelled");
  });

  it("[AC-HLT-03.7] asks a phone to read less than a computer, and tells a phone from a computer by its browser and touch screen", () => {
    expect(HEALTH_LIMITS.phone).toBeLessThan(HEALTH_LIMITS.computer);
    expect(exportLimitFor({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", maxTouchPoints: 5 })).toBe(HEALTH_LIMITS.phone);
    expect(exportLimitFor({ userAgent: "Mozilla/5.0 (Linux; Android 14)", maxTouchPoints: 5 })).toBe(HEALTH_LIMITS.phone);
    expect(exportLimitFor({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 })).toBe(HEALTH_LIMITS.phone); // an iPad that asks for the desktop site
    expect(exportLimitFor({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 })).toBe(HEALTH_LIMITS.computer);
    expect(exportLimitFor({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 0 })).toBe(HEALTH_LIMITS.computer);
  });
});
