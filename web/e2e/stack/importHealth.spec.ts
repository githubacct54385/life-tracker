import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { syntheticZip } from "../../src/importers/appleHealth/syntheticExport";
import { expect, test } from "../support/stack";

// HLT-03 full stack: the real Worker, API and Postgres, with a made-up Apple Health export built in code and read by the real Web Worker in the browser.
// Nothing the app does is faked.
const guard = { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE };
const WORKOUTS = [
  { type: "HKWorkoutActivityTypeRunning", startDate: "2026-11-05 07:12:33 -0600", duration: "32.4" },
  { type: "HKWorkoutActivityTypeYoga", startDate: "2026-11-06 18:00:00 -0600", duration: "40" },
  { type: "HKWorkoutActivityTypeRowing", startDate: "2026-11-07 06:30:00 -0600", duration: "25" },
  { type: "HKWorkoutActivityTypeWalking", startDate: "2026-11-08 12:00:00 -0600", duration: "0.1" }, // six seconds: left out
];
const bytes = () => Buffer.from(syntheticZip({ workouts: WORKOUTS, records: 2000, extraFiles: { "apple_health_export/workout-routes/route_1.gpx": "<gpx>private</gpx>" } }));

test("[AC-HLT-03.1][AC-HLT-03.2][AC-HLT-03.4][AC-HLT-03.6] a person imports an export: only the workouts reach the server, importing it again adds nothing, and a bad file or a bad request is refused", { tag: "@AC-HLT-03.2" }, async ({ page }) => {
  const sent: { url: string; body: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") sent.push({ url: new URL(request.url()).pathname, body: request.postData() ?? "" });
  });
  await page.goto("/health");
  await page.getByRole("link", { name: /Import from Apple Health/ }).click();
  await expect(page).toHaveURL("/health/import");
  const choose = (name: string, buffer: Buffer) => page.getByLabel("Apple Health export (ZIP)").setInputFiles({ name, mimeType: "application/zip", buffer });

  await choose("export.zip", bytes());
  const found = page.getByRole("region", { name: "Found in this export" });
  await expect(found).toContainText("3 workouts, from Nov 5 to Nov 7");
  await expect(found).toContainText("1 workout could not be used");
  await page.getByRole("button", { name: "Import 3 workouts" }).click();
  await expect(page.getByText("Imported 3 workouts.")).toBeVisible();

  // Only the workout rows were sent: no file, no XML, no route or record from it.
  const imports = sent.filter((s) => s.url === "/api/workouts/import");
  expect(imports).toHaveLength(1);
  expect(imports[0]!.body.length).toBeLessThan(2000);
  expect(JSON.parse(imports[0]!.body).rows.map((r: { type: string; minutes: number }) => [r.type, r.minutes])).toEqual([["Run", 32], ["Yoga", 40], ["Other", 25]]);
  for (const s of sent) for (const secret of ["HealthData", "StepCount", "private", "<gpx", "Sample Phone"]) expect(s.body, `${s.url} must not carry ${secret}`).not.toContain(secret);

  // They are real workouts now, from the watch, on the day the watch wrote.
  const list = (await (await page.request.get("/api/workouts")).json()) as { workouts: { source: string; date: string; type: string }[] };
  expect(list.workouts.filter((w) => w.source === "apple_watch").map((w) => [w.date, w.type]).sort()).toEqual([["2026-11-05", "Run"], ["2026-11-06", "Yoga"], ["2026-11-07", "Other"]]);

  // The same export again adds nothing.
  await page.getByRole("button", { name: "Import another file" }).click();
  await choose("export.zip", bytes());
  await page.getByRole("button", { name: "Import 3 workouts" }).click();
  await expect(page.getByText("Imported 0 workouts. 3 were already saved and left alone.")).toBeVisible();
  expect(((await (await page.request.get("/api/workouts")).json()) as { workouts: { source: string }[] }).workouts.filter((w) => w.source === "apple_watch")).toHaveLength(3);

  // A file that is not an export is refused, and nothing is saved.
  await page.getByRole("button", { name: "Import another file" }).click();
  await choose("notes.zip", Buffer.from("this is not a zip"));
  await expect(page.getByRole("alert")).toContainText("not a ZIP file");

  // The server checks the rows itself: a row that breaks a rule, or too many rows, is refused and saves nothing.
  const row = { startedAt: "2026-12-01T10:00:00Z", date: "2026-12-01", type: "Run", minutes: 30 };
  expect((await page.request.post("/api/workouts/import", { data: { rows: [{ ...row, minutes: 0 }] }, headers: guard })).status()).toBe(400);
  expect((await page.request.post("/api/workouts/import", { data: { rows: Array.from({ length: 501 }, (_, i) => ({ ...row, startedAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() })) }, headers: guard })).status()).toBe(400);
  expect((await page.request.post("/api/workouts/import", { data: { rows: [row] } })).status()).toBe(403); // no custom header
  expect(((await (await page.request.get("/api/workouts")).json()) as { workouts: { source: string }[] }).workouts.filter((w) => w.source === "apple_watch")).toHaveLength(3);
});
