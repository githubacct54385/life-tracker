// Builds a made-up Apple Health export in code (HLT-03). Used only by tests: no export file is ever stored (hard rule 3), and every value is invented.
// It has the shape of the real export: a ZIP holding apple_health_export/export.xml, with many <Record> lines (which the importer must skip) and a few
// <Workout> elements that have children (events, statistics) that the importer must also skip.
import { strToU8, Zip, ZipDeflate, zipSync } from "fflate";

export interface SyntheticWorkout {
  type: string;
  /** "2026-11-05 07:12:33 -0600", as the watch writes it. */
  startDate: string;
  duration: string;
  durationUnit?: string;
}

export interface SyntheticOptions {
  workouts: SyntheticWorkout[];
  /** How many <Record> lines to put between the workouts. Each is a few hundred bytes. */
  records?: number;
  /** Other files in the ZIP, which the importer must never open. */
  extraFiles?: Record<string, string>;
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

export function syntheticXml({ workouts, records = 0 }: SyntheticOptions): string {
  const parts = ['<?xml version="1.0" encoding="UTF-8"?>\n<HealthData locale="en_US">\n <ExportDate value="2026-12-02 09:00:00 -0600"/>\n'];
  const record = (n: number) => ` <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Sample Phone" unit="count" creationDate="2026-11-01 08:00:00 -0600" startDate="2026-11-01 08:00:00 -0600" endDate="2026-11-01 08:05:00 -0600" value="${n % 900}"/>\n`;
  const per = workouts.length ? Math.floor(records / workouts.length) : records;
  for (const [index, w] of workouts.entries()) {
    for (let n = 0; n < per; n++) parts.push(record(n));
    parts.push(
      ` <Workout workoutActivityType="${escape(w.type)}" duration="${w.duration}" durationUnit="${w.durationUnit ?? "min"}" sourceName="Sample &amp; Watch" sourceVersion="10.1" device="Watch" creationDate="${w.startDate}" startDate="${w.startDate}" endDate="${w.startDate}">\n  <MetadataEntry key="HKIndoorWorkout" value="${index % 2}"/>\n  <WorkoutEvent type="HKWorkoutEventTypePause" date="${w.startDate}" duration="1" durationUnit="min"/>\n  <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" startDate="${w.startDate}" endDate="${w.startDate}" sum="120" unit="Cal"/>\n </Workout>\n`,
    );
  }
  for (let n = 0; n < per; n++) parts.push(record(n));
  parts.push("</HealthData>\n");
  return parts.join("");
}

/** The ZIP as a Health export has it, with the sizes in each file's header. */
export function syntheticZip(options: SyntheticOptions): Uint8Array {
  return zipSync({ "apple_health_export/export.xml": strToU8(syntheticXml(options)), ...Object.fromEntries(Object.entries(options.extraFiles ?? {}).map(([name, text]) => [name, strToU8(text)])) });
}

/** The same ZIP written the way a streaming zipper does, with a data descriptor after each file instead of sizes in its header. */
export function syntheticStreamedZip(options: SyntheticOptions): Uint8Array {
  const chunks: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk);
  });
  const add = (name: string, text: string) => {
    const file = new ZipDeflate(name, { level: 6 });
    zip.add(file);
    file.push(strToU8(text), true);
  };
  add("apple_health_export/export.xml", syntheticXml(options));
  for (const [name, text] of Object.entries(options.extraFiles ?? {})) add(name, text);
  zip.end();
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** A stream of the bytes in pieces of `size`, as a file's own stream would give them. */
export function streamOf(bytes: Uint8Array, size: number): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(at, at + size));
      at += size;
    },
  });
}
