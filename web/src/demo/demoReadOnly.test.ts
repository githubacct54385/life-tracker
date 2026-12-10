import { afterEach, describe, expect, it, vi } from "vitest";
import { dismissDemoNote, DemoReadOnlyError } from "../ui/demoNote";
import { createDemoApi, DEMO_WRITES } from "./demoApi";

const NOW = new Date("2026-12-02T12:00:00");
afterEach(dismissDemoNote);

// Every other method of the interface only reads. A new method of the interface lands in neither list, and the first test fails until it is placed.
const READS = ["health", "getAvailability", "listReadings", "listAllReadings", "listGifts", "listWeights", "listSpecialContributions", "listGroceries", "listHomeworkPlans", "getHomeworkPlan", "listWorkouts", "getWorkoutGoal", "listMaintenance", "listServicePlaces", "signOut", "checkSignedIn", "getSettings", "getMe", "listPeople", "getAccessForm", "requestAccess", "listAccessRequests", "listServiceIntervals", "listDocuments", "documentUrl", "documentDownloadUrl"];

describe("the read-only demo data (SET-10)", () => {
  it("[AC-SET-10.14] every method of the interface is either a read or a listed write, so a new write cannot slip through", () => {
    const all = Object.keys(createDemoApi()).sort();
    expect([...READS, ...DEMO_WRITES].sort()).toEqual(all);
  });

  it("[AC-SET-10.14] every write rejects with the demo's read-only error and changes nothing that any list shows", async () => {
    const api = createDemoApi({ now: () => NOW, readOnly: true, rolling: true });
    const snapshot = async () =>
      JSON.stringify([await api.listAllReadings(), await api.listGifts(), await api.listSpecialContributions(), await api.listWeights(), await api.listWorkouts(), await api.getWorkoutGoal(), await api.listMaintenance(), await api.listServicePlaces(), await api.listServiceIntervals(), await api.listGroceries(), await api.listHomeworkPlans(), await api.listDocuments(), await api.listPeople(), await api.listAccessRequests()]);
    const before = await snapshot();
    for (const name of DEMO_WRITES) {
      const write = api[name] as (...args: unknown[]) => Promise<unknown>;
      await expect(write(1, { service: "x" }, new Blob(["x"])), name).rejects.toBeInstanceOf(DemoReadOnlyError);
    }
    expect(await snapshot()).toBe(before);
  });

  it("[AC-SET-10.14] the same data layer without read-only still saves, so the real screens and their tests are unaffected", async () => {
    const api = createDemoApi({ now: () => NOW });
    const before = (await api.listAllReadings()).readings.length;
    await api.logReading(48_500);
    expect((await api.listAllReadings()).readings.length).toBe(before + 1);
  });

  it("[AC-SET-10.3] never calls the network, whatever is read or attempted", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const api = createDemoApi({ now: () => NOW, readOnly: true, rolling: true });
    await api.listWorkouts();
    await api.logReading(1).catch(() => undefined);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("the demo's data is dated from today (SET-10)", () => {
  const api = createDemoApi({ now: () => NOW, readOnly: true, rolling: true });
  const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
  const today = "2026-12-02";

  it("[AC-SET-10.8][AC-SET-10.10] has workouts in each of the last 12 weeks and a weekly goal, for the Home card and the weekly chart", async () => {
    const { workouts } = await api.listWorkouts();
    for (let week = 0; week < 12; week++) expect(workouts.some((w) => daysBetween(today, w.date) >= week * 7 && daysBetween(today, w.date) < week * 7 + 7), `week ${week}`).toBe(true);
    expect((await api.getWorkoutGoal()).perWeek).toBe(3);
  });

  it("[AC-SET-10.8][AC-SET-10.11] has weights and odometer readings in the last two weeks, and weights across the last 90 days", async () => {
    const { entries } = await api.listWeights();
    expect(entries.some((e) => daysBetween(today, e.date) <= 7)).toBe(true);
    expect(entries.filter((e) => daysBetween(today, e.date) <= 90).length).toBeGreaterThan(60);
    const { readings } = await api.listAllReadings();
    expect(daysBetween(today, readings[0]!.date)).toBeLessThanOrEqual(7);
    expect(readings.every((r, i) => i === 0 || r.miles < readings[i - 1]!.miles)).toBe(true); // newest first, miles only go up with time
  });

  it("[AC-SET-10.12][AC-SET-10.13] has three oil changes for the gaps chart, costs at two shops and at home, and odometer miles on every service", async () => {
    const { records } = await api.listMaintenance();
    expect(records.filter((r) => r.services.includes("Oil change")).length).toBe(3);
    expect(new Set(records.map((r) => r.place?.name ?? "home")).size).toBe(3);
    expect(records.every((r) => r.costCents !== null && r.odometerMiles !== null)).toBe(true);
  });

  it("[AC-SET-10.15] has regular gifts for each of the last six months and a couple of special contributions", async () => {
    const { gifts } = await api.listGifts();
    expect(new Set(gifts.map((g) => g.forMonth)).size).toBe(6);
    expect((await api.listSpecialContributions()).contributions.length).toBeGreaterThan(0);
  });
});
