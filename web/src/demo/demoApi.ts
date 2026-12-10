import { announceDemoNote, DemoReadOnlyError } from "../ui/demoNote";
import { rollingSeed } from "./rollingSeed";
import {
  adminPeopleResponseSchema,
  adminAccessRequestsResponseSchema,
  requestAccessSchema,
  type AdminAccessRequest,
  adminPersonSchema,
  inviteRequestSchema,
  INVITE_OPEN_DAYS,
  type AdminInvite,
  type AdminPerson,
  checkReading,
  groceryItemSchema,
  groceryListResponseSchema,
  guessSection,
  MAX_GROCERY_ITEMS,
  type GroceryItem,
  type HomeworkMark,
  type HomeworkPlan,
  type HomeworkPlanSummary,
  type HomeworkTask,
  HOMEWORK_LIMITS,
  addDays,
  checkPlanShape,
  homeworkProgress,
  summarizeProgress,
  coveredDays,
  planCalendar,
  documentListResponseSchema,
  maintenanceDocumentSchema,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_BYTES_PER_RECORD,
  MAX_DOCUMENTS_PER_RECORD,
  sniffDocumentType,
  type MaintenanceDocument,
  giftListResponseSchema,
  giftSchema,
  groupGiftsByMonth,
  healthResponseSchema,
  importMileageResultSchema,
  readingListResponseSchema,
  saveReadingResultSchema,
  saveWeightResultSchema,
  sortSpecialContributions,
  specialContributionListResponseSchema,
  specialContributionSchema,
  type SpecialContributionRecord,
  type GiftRecord,
  weightEntrySchema,
  weightListResponseSchema,
  type WeightEntryRecord,
  saveWorkoutGoalRequestSchema,
  workoutGoalSchema,
  workoutListResponseSchema,
  workoutRecordSchema,
  maintenanceListResponseSchema,
  maintenanceRecordSchema,
  availabilityResponseSchema,
  placeListResponseSchema,
  saveServiceIntervalRequestSchema,
  serviceIntervalListResponseSchema,
  serviceIntervalSchema,
  type ServiceInterval,
  renamePlaceRequestSchema,
  saveMaintenanceRequestSchema,
  type MaintenanceRecord,
  type ServicePlace,
  type OdometerReadingRecord,
  type WorkoutRecord,
} from "@life-tracker/shared";
import type { Api } from "../api/types";

/** The bytes of a Blob, read in the browser. The demo keeps them in memory only and never sends them anywhere. */
function readBytes(file: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

const toDataUrl = (bytes: Uint8Array, type: string) => `data:${type};base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))}`;

/** Local calendar date of an instant, "YYYY-MM-DD". */
function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Weekly miles for the older synthetic history, oldest first. Each is added to the reading before it. */
const OLDER_WEEKLY_MILES = [212, 187, 240, 155, 201, 268, 190, 176, 233, 149, 205, 221, 198, 172, 244, 183];
/** Index (from the oldest) of the Friday with no reading, so the demo charts show a 14-day period too. */
const MISSED_FRIDAY = 5;

/**
 * Synthetic readings, one a week, so the demo screens are not empty. The newest four are fixed (tests and the
 * walkthrough rely on them); older ones lead up to them, with one missed week.
 */
function seedReadings(): OdometerReadingRecord[] {
  const recent: OdometerReadingRecord[] = [
    { id: 4, date: "2026-11-06", miles: 48_402 },
    { id: 3, date: "2026-10-30", miles: 48_190 },
    { id: 2, date: "2026-10-23", miles: 47_978 },
    { id: 1, date: "2026-10-16", miles: 47_790 },
  ];
  // Walk backwards from the 2026-10-16 reading, one Friday at a time.
  const older: OdometerReadingRecord[] = [];
  let miles = 47_790;
  let day = Date.UTC(2026, 9, 16);
  OLDER_WEEKLY_MILES.slice()
    .reverse()
    .forEach((weekly, index) => {
      miles -= weekly;
      day -= 7 * 86_400_000;
      if (index === OLDER_WEEKLY_MILES.length - 1 - MISSED_FRIDAY) return; // no reading that week
      older.push({ id: 100 + index, date: new Date(day).toISOString().slice(0, 10), miles });
    });
  return [...recent, ...older];
}

/** Synthetic gifts: one for each of the last few months, one paid late, so the demo screen is not empty. */
function seedGifts(): GiftRecord[] {
  return [
    { id: 4, dateGiven: "2026-11-02", forMonth: "2026-11", cents: 15_000, method: "card", description: "November tithe" },
    { id: 3, dateGiven: "2026-10-05", forMonth: "2026-10", cents: 15_000, method: "check", description: "October tithe" },
    { id: 2, dateGiven: "2026-10-28", forMonth: "2026-10", cents: 5_000, method: "card", description: null },
    { id: 1, dateGiven: "2026-10-03", forMonth: "2026-09", cents: 15_000, method: "check", description: "September tithe" },
  ];
}

/** Synthetic special contributions: two invented occasions, so the demo screen is not empty. */
function seedSpecial(): SpecialContributionRecord[] {
  return [
    { id: 2, dateGiven: "2026-09-14", occasion: "Building fund appeal", cents: 25_000, method: "check" },
    { id: 1, dateGiven: "2026-03-29", occasion: "Spring offering", cents: 10_000, method: "card" },
  ];
}

/** A made-up shopping list for the demo (AC-GRO-01.8). */
interface HomeworkState {
  plans: HomeworkPlan[];
  tasks: Map<number, HomeworkTask[]>;
  off: Map<number, string[]>;
  marks: Map<number, HomeworkMark[]>;
  nextPlanId: number;
  nextTaskId: number;
}
const emptyHomework = (): HomeworkState => ({ plans: [], tasks: new Map(), off: new Map(), marks: new Map(), nextPlanId: 1, nextTaskId: 1 });

/**
 * One made-up plan around today, weekdays only, no child named. It has a day done on time, a day made up later, several missed days and only a
 * few covered days left, so the owed count and the "not enough time" warning show (HWK-02).
 */
function seedHomework(today: string): HomeworkState {
  const state = emptyHomework();
  const plan: HomeworkPlan = { id: 1, name: "Winter packet", startDate: addDays(today, -9), dueDate: addDays(today, 2), weekdays: [1, 2, 3, 4, 5] };
  const tasks: HomeworkTask[] = [
    { id: 1, kind: "title", title: "Book log", options: null, pickOne: false },
    { id: 2, kind: "choice", title: "Choice board", options: ["Reading", "Writing", "Math"], pickOne: false },
  ];
  const [first, second] = coveredDays(plan, []);
  const pair = (day: string, doneOn: string, book: string, pick: string): HomeworkMark[] => [
    { taskId: 1, day, value: book, doneOn },
    { taskId: 2, day, value: pick, doneOn },
  ];
  // A finished made-up plan, so the history shows (HWK-03): most days done on time, one made up later, the last two never done.
  const finished: HomeworkPlan = { id: 2, name: "Fall reading packet", startDate: addDays(today, -40), dueDate: addDays(today, -27), weekdays: [1, 2, 3, 4, 5] };
  const finishedTasks: HomeworkTask[] = [
    { id: 3, kind: "title", title: "Reading minutes", options: null, pickOne: false },
    { id: 4, kind: "choice", title: "Fun pick", options: ["Draw", "Write", "Build"], pickOne: false },
  ];
  const old = coveredDays(finished, []);
  const oldMarks = old.slice(0, -2).flatMap((day, index): HomeworkMark[] => {
    const doneOn = index === 3 ? addDays(day, 2) : day;
    return [{ taskId: 3, day, value: "20 minutes", doneOn }, { taskId: 4, day, value: "Draw", doneOn }];
  });
  state.plans = [plan, finished];
  state.tasks.set(1, tasks);
  state.tasks.set(2, finishedTasks);
  state.off.set(1, []);
  state.off.set(2, []);
  state.marks.set(1, [...pair(first!, first!, "A made-up picture book", "Reading"), ...pair(second!, addDays(today, -1), "A made-up chapter book", "Writing")]);
  state.marks.set(2, oldMarks);
  state.nextPlanId = 3;
  state.nextTaskId = 5;
  return state;
}

function seedGroceries(): GroceryItem[] {
  const item = (n: number, name: string, quantity: string, found = false): GroceryItem => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    name,
    quantity,
    note: "",
    section: guessSection(name),
    found,
  });
  return [item(1, "Bananas", "6"), item(2, "Spinach", "1 bag"), item(3, "Milk", "2"), item(4, "Eggs", "1 dozen", true), item(5, "Chicken thighs", ""), item(6, "Pasta", "2"), item(7, "Sparkling water", ""), item(8, "Paper towels", "")];
}

/** Synthetic weights, one a day for two weeks ending 2026-11-17, so the demo chart has a trend to show. Pounds. */
function seedWeights(): WeightEntryRecord[] {
  const pounds = [176.2, 175.8, 176.0, 175.1, 175.4, 174.9, 175.2, 174.6, 174.8, 174.1, 174.5, 173.9, 174.2, 173.6];
  return pounds.map((p, index) => ({ id: index + 1, date: `2026-11-${String(index + 4).padStart(2, "0")}`, pounds: p }));
}

/** Synthetic workouts, one from the watch and two by hand, so the demo screen shows both sources. */
function seedWorkouts(): WorkoutRecord[] {
  return [
    { id: 3, date: "2026-11-06", type: "Yoga", minutes: 40, reps: null, note: "Evening class", source: "manual" },
    { id: 2, date: "2026-11-05", type: "Run", minutes: 32, reps: null, note: null, source: "apple_watch" },
    { id: 1, date: "2026-11-03", type: "Strength", minutes: 45, reps: null, note: null, source: "manual" },
  ];
}

/**
 * Stand-in for `api/client.ts`: the same interface, answered from fake data held in the browser.
 * It must never call `fetch` or any other network function (hard rule 7, AC-DEM-01.2).
 * All data here is synthetic (AC-DEM-01.3).
 */
export function createDemoApi(options: { now?: () => Date; role?: "admin" | "user"; readOnly?: boolean; rolling?: boolean } = {}): Api {
  const now = options.now ?? (() => new Date());
  // The demo person is the sample owner, an admin, so the Admin page works on sample people. A test can ask for an ordinary person, to show the rest.
  const role = options.role ?? "admin";
  // The public demo (SET-10) is read-only and its data is dated from today. Everything else (tests, the contract suite) keeps the fixed sample.
  const seed = options.rolling ? rollingSeed(now()) : undefined;
  let readings = seed?.readings ?? seedReadings();
  let nextId = 200;
  let gifts = seed?.gifts ?? seedGifts();
  let nextGiftId = 5;
  let special = seed?.special ?? seedSpecial();
  let nextSpecialId = 3;
  let weights = seed?.weights ?? seedWeights();
  let nextWeightId = 15;
  const newestWeights = () => [...weights].sort((a, b) => (a.date < b.date ? 1 : -1));
  let groceries = seed ? [] : seedGroceries(); // the public demo has no grocery list (SET-10)
  const homework = seedHomework(localDate(now())); // a made-up plan, also in the public demo (AC-HWK-01.8)
  let workouts = seed?.workouts ?? seedWorkouts();
  let nextWorkoutId = 4;
  let workoutGoal: number | null = seed?.workoutGoal ?? null;
  let places: ServicePlace[] = seed?.places ?? [{ id: 1, name: "Joe's Garage" }];
  let nextPlaceId = 2;
  let services: MaintenanceRecord[] = seed?.services ?? [
    { id: 2, date: "2026-11-03", services: ["Oil change", "Air filter"], doneBy: "shop", place: { id: 1, name: "Joe's Garage" }, costCents: 8999, odometerMiles: 48_150, note: null },
    { id: 1, date: "2026-10-12", services: ["Wipers"], doneBy: "home", place: null, costCents: 1800, odometerMiles: 47_700, note: "Front pair" },
  ];
  let nextServiceId = 3;
  // Sample intervals (AC-MIL-09.7). They live only in this page's memory: nothing is stored or sent anywhere.
  let intervals: ServiceInterval[] = [
    { id: 1, service: "Oil change", miles: 5000, months: 6 },
    { id: 2, service: "Wipers", miles: null, months: 12 },
    { id: 3, service: "Tires", miles: 40_000, months: null },
  ];
  let nextIntervalId = 4;
  // Sample people for the Admin page (SET-08). Made-up addresses on a reserved test domain; they live only in this page's memory.
  const DAY = 86_400_000;
  const stamp = (daysAgo: number) => new Date(now().getTime() - daysAgo * DAY).toISOString();
  let people: AdminPerson[] = [
    { id: 1, email: "owner@example.test", role: "admin", status: "active", joinedAt: stamp(120), lastLoginAt: stamp(0) },
    { id: 2, email: "sample.person@example.test", role: "user", status: "active", joinedAt: stamp(30), lastLoginAt: stamp(2) },
    { id: 3, email: "former.member@example.test", role: "user", status: "removed", joinedAt: stamp(60), lastLoginAt: stamp(20) },
  ];
  let invites: AdminInvite[] = [
    { id: 1, email: "waiting.person@example.test", createdAt: stamp(3), expiresAt: new Date(now().getTime() + 11 * DAY).toISOString(), state: "open" },
    { id: 2, email: "late.person@example.test", createdAt: stamp(30), expiresAt: stamp(16), state: "expired" },
  ];
  let nextInviteId = 3;
  // SET-05: sample requests, in this page's memory only. Nothing is sent anywhere.
  let accessRequests: AdminAccessRequest[] = [{ id: 1, email: "curious.visitor@example.test", message: "A friend told me about this.", createdAt: now().toISOString() }];
  let nextRequestId = 2;
  // Settings kept for this page only (SET-08): the demo never reads or writes the real ones.
  let settings: { timeZone: string | null; weightUnit: "lb" | "kg" | null } = { timeZone: null, weightUnit: null };
  const setStatus = (id: number, status: AdminPerson["status"]) => {
    const found = people.find((p) => p.id === id);
    if (!found) return { status: "not_found" } as const;
    if (status === "removed" && found.role === "admin") return { status: "cannot_remove_admin" } as const;
    const person = adminPersonSchema.parse({ ...found, status });
    people = people.map((p) => (p.id === id ? person : p));
    return { status: "changed", person } as const;
  };
  // Demo documents stay in this page's memory (AC-MIL-07.8). Nothing is stored or sent anywhere.
  let documents: MaintenanceDocument[] = [];
  let nextDocumentId = 1;
  const documentUrls = new Map<number, string>();
  const placeFor = (name: string | undefined): ServicePlace | null => {
    const trimmed = name?.trim();
    if (!trimmed) return null;
    const found = places.find((p) => p.name.toLowerCase() === trimmed.toLowerCase());
    if (found) return found;
    const place = { id: nextPlaceId++, name: trimmed };
    places = [...places, place];
    return place;
  };
  const newestServices = () => [...services].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
  const checkNotFuture = (date: string) => {
    if (date > localDate(now())) throw new Error("A service cannot be dated in the future");
  };
  const newestWorkouts = () => [...workouts].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
  const newestFirst = () => [...readings].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));

  const api: Api = {
    async health() {
      return healthResponseSchema.parse({ status: "ok" });
    },

    // The demo has no server, so nothing in it can be down (OPS-14).
    async getAvailability() {
      return availabilityResponseSchema.parse({ database: "ok", documents: "ok", signIn: "ok" });
    },

    async listReadings() {
      return readingListResponseSchema.parse({ readings: newestFirst().slice(0, 30) });
    },

    async listAllReadings() {
      return readingListResponseSchema.parse({ readings: newestFirst() });
    },

    async logReading(miles, confirmed = false) {
      const date = localDate(now());
      const check = checkReading(readings, { date, miles });
      if (check.needsConfirmation && !confirmed) return saveReadingResultSchema.parse({ status: "needs_confirmation", warnings: check.warnings });
      const reading = { id: nextId++, date, miles };
      readings = [...readings, reading];
      return saveReadingResultSchema.parse({ status: "saved", reading });
    },

    async editReading(id, miles, confirmed = false) {
      const current = readings.find((r) => r.id === id);
      if (!current) throw new Error("Reading not found");
      const check = checkReading(
        readings.filter((r) => r.id !== id),
        { date: current.date, miles },
      );
      if (check.needsConfirmation && !confirmed) return saveReadingResultSchema.parse({ status: "needs_confirmation", warnings: check.warnings });
      const reading = { ...current, miles };
      readings = readings.map((r) => (r.id === id ? reading : r));
      return saveReadingResultSchema.parse({ status: "saved", reading });
    },

    async deleteReading(id) {
      readings = readings.filter((r) => r.id !== id);
    },

    async listGifts() {
      return giftListResponseSchema.parse({ gifts: groupGiftsByMonth(gifts).flatMap((m) => m.gifts) });
    },

    async logGift(gift) {
      const saved = giftSchema.parse({ id: nextGiftId++, ...gift, description: gift.description?.trim() || null });
      gifts = [...gifts, saved];
      return saved;
    },

    async editGift(id, gift) {
      if (!gifts.some((g) => g.id === id)) throw new Error("Gift not found");
      const saved = giftSchema.parse({ id, ...gift, description: gift.description?.trim() || null });
      gifts = gifts.map((g) => (g.id === id ? saved : g));
      return saved;
    },

    async deleteGift(id) {
      gifts = gifts.filter((g) => g.id !== id);
    },

    async listSpecialContributions() {
      return specialContributionListResponseSchema.parse({ contributions: sortSpecialContributions(special) });
    },

    async logSpecialContribution(contribution) {
      const saved = specialContributionSchema.parse({ id: nextSpecialId++, ...contribution });
      special = [...special, saved];
      return saved;
    },

    async editSpecialContribution(id, contribution) {
      if (!special.some((c) => c.id === id)) throw new Error("Special contribution not found");
      const saved = specialContributionSchema.parse({ id, ...contribution });
      special = special.map((c) => (c.id === id ? saved : c));
      return saved;
    },

    async deleteSpecialContribution(id) {
      special = special.filter((c) => c.id !== id);
    },

    async importReadings(rows) {
      const unique = [...new Map(rows.map((row) => [`${row.date}|${row.miles}`, row])).values()];
      const fresh = unique.filter((row) => !readings.some((r) => r.date === row.date && r.miles === row.miles));
      for (const row of fresh) readings = [...readings, { id: nextId++, ...row }];
      return importMileageResultSchema.parse({ imported: fresh.length, duplicates: rows.length - fresh.length });
    },

    async listWeights() {
      return weightListResponseSchema.parse({ entries: newestWeights() });
    },

    async logWeight(pounds, replace = false) {
      const date = localDate(now());
      const existing = weights.find((w) => w.date === date);
      if (existing && !replace) return saveWeightResultSchema.parse({ status: "needs_replace", existing });
      const entry = weightEntrySchema.parse({ id: existing?.id ?? nextWeightId++, date, pounds });
      weights = existing ? weights.map((w) => (w.id === existing.id ? entry : w)) : [...weights, entry];
      return saveWeightResultSchema.parse({ status: "saved", entry });
    },

    async editWeight(id, pounds) {
      const current = weights.find((w) => w.id === id);
      if (!current) throw new Error("Weight entry not found");
      const entry = weightEntrySchema.parse({ ...current, pounds });
      weights = weights.map((w) => (w.id === id ? entry : w));
      return entry;
    },

    async deleteWeight(id) {
      weights = weights.filter((w) => w.id !== id);
    },

    async listGroceries() {
      return groceryListResponseSchema.parse({ items: groceries });
    },

    async addGrocery({ id, name, quantity, note, section }) {
      const existing = groceries.find((g) => g.id === id);
      if (existing) return { status: "already_added", item: existing };
      if (groceries.length >= MAX_GROCERY_ITEMS) return { status: "list_full" };
      const item = groceryItemSchema.parse({ id, name: name.trim(), quantity: quantity?.trim() ?? "", note: note?.trim() ?? "", section: section ?? guessSection(name), found: false });
      groceries = [...groceries, item];
      return { status: "added", item };
    },

    async editGrocery(id, edit) {
      const current = groceries.find((g) => g.id === id);
      if (!current) throw new Error("Grocery item not found");
      const item = groceryItemSchema.parse({ id, ...edit, name: edit.name.trim() });
      groceries = groceries.map((g) => (g.id === id ? item : g));
      return item;
    },

    async deleteGrocery(id) {
      groceries = groceries.filter((g) => g.id !== id);
    },

    async clearGroceries() {
      groceries = [];
    },

    async listWorkouts() {
      return workoutListResponseSchema.parse({ workouts: newestWorkouts().slice(0, 100) });
    },

    async logWorkout({ type, minutes, reps, note }) {
      const workout = workoutRecordSchema.parse({ id: nextWorkoutId++, date: localDate(now()), type, minutes: minutes ?? null, reps: reps ?? null, note: note?.trim() || null, source: "manual" });
      workouts = [...workouts, workout];
      return workout;
    },

    async editWorkout(id, { type, minutes, reps, note }) {
      const current = workouts.find((w) => w.id === id);
      if (!current) throw new Error("Workout not found");
      const workout = workoutRecordSchema.parse({ ...current, type, minutes: minutes ?? null, reps: reps ?? null, note: note?.trim() || null });
      workouts = workouts.map((w) => (w.id === id ? workout : w));
      return workout;
    },

    async deleteWorkout(id) {
      workouts = workouts.filter((w) => w.id !== id);
    },

    async getWorkoutGoal() {
      return workoutGoalSchema.parse({ perWeek: workoutGoal });
    },
    async saveWorkoutGoal(perWeek) {
      workoutGoal = saveWorkoutGoalRequestSchema.parse({ perWeek }).perWeek;
      return workoutGoalSchema.parse({ perWeek: workoutGoal });
    },

    async listHomeworkPlans() {
      const today = localDate(now());
      const summaries = homework.plans.map((plan): HomeworkPlanSummary => {
        const planTasks = homework.tasks.get(plan.id) ?? [];
        const progress = homeworkProgress(plan, homework.off.get(plan.id) ?? [], planTasks.map((t) => t.id), homework.marks.get(plan.id) ?? [], today, planTasks.filter((t) => t.pickOne).map((t) => t.id));
        return { ...plan, ...summarizeProgress(plan.dueDate, progress, today) };
      });
      // Current plans first (soonest due first), then finished ones (latest due first), as the server does.
      const byDue = (a: HomeworkPlanSummary, b: HomeworkPlanSummary) => (a.dueDate === b.dueDate ? a.id - b.id : a.dueDate < b.dueDate ? -1 : 1);
      return { plans: [...summaries.filter((p) => !p.finished).sort(byDue), ...summaries.filter((p) => p.finished).sort((a, b) => byDue(b, a))] };
    },
    async copyHomeworkPlan(sourceId, request) {
      const source = homework.plans.find((p) => p.id === sourceId);
      if (!source) throw new Error("Not found");
      if (checkPlanShape(request)) return { status: "invalid_plan" };
      if (homework.plans.length >= HOMEWORK_LIMITS.maxPlans) return { status: "plan_limit" };
      const plan: HomeworkPlan = { id: homework.nextPlanId++, name: request.name, startDate: request.startDate, dueDate: request.dueDate, weekdays: [...request.weekdays].sort() };
      const tasks = (homework.tasks.get(sourceId) ?? []).map((t): HomeworkTask => (t.kind === "title" ? { id: homework.nextTaskId++, kind: "title", title: t.title, options: null, pickOne: t.pickOne } : { id: homework.nextTaskId++, kind: "choice", title: t.title, options: [...t.options], pickOne: t.pickOne }));
      homework.plans = [...homework.plans, plan];
      homework.tasks.set(plan.id, tasks);
      homework.off.set(plan.id, []);
      homework.marks.set(plan.id, []);
      return { status: "created", detail: { plan, tasks, offDays: [], marks: [] } };
    },
    async deleteHomeworkPlan(id) {
      if (!homework.plans.some((p) => p.id === id)) throw new Error("Not found");
      homework.plans = homework.plans.filter((p) => p.id !== id);
      for (const map of [homework.tasks, homework.off, homework.marks]) map.delete(id);
    },
    async createHomeworkPlan(request) {
      if (homework.plans.length >= HOMEWORK_LIMITS.maxPlans) return { status: "plan_limit" };
      if (checkPlanShape(request)) return { status: "invalid_plan" };
      const plan: HomeworkPlan = { id: homework.nextPlanId++, name: request.name, startDate: request.startDate, dueDate: request.dueDate, weekdays: [...request.weekdays].sort() };
      const tasks = request.tasks.map((t): HomeworkTask => (t.kind === "title" ? { id: homework.nextTaskId++, kind: "title", title: t.title, options: null, pickOne: t.pickOne ?? false } : { id: homework.nextTaskId++, kind: "choice", title: t.title, options: [...t.options], pickOne: t.pickOne ?? false }));
      homework.plans = [...homework.plans, plan];
      homework.tasks.set(plan.id, tasks);
      homework.off.set(plan.id, []);
      homework.marks.set(plan.id, []);
      return { status: "created", detail: { plan, tasks, offDays: [], marks: [] } };
    },
    async getHomeworkPlan(id) {
      const plan = homework.plans.find((p) => p.id === id);
      if (!plan) throw new Error("Not found");
      return { plan, tasks: homework.tasks.get(id) ?? [], offDays: homework.off.get(id) ?? [], marks: homework.marks.get(id) ?? [] };
    },
    async renameHomeworkPlan(id, name) {
      const plan = homework.plans.find((p) => p.id === id);
      if (!plan) throw new Error("Not found");
      const renamed = { ...plan, name: name.trim() };
      homework.plans = homework.plans.map((p) => (p.id === id ? renamed : p));
      return renamed;
    },
    async addHomeworkTask(planId, input) {
      const tasks = homework.tasks.get(planId);
      if (!tasks) throw new Error("Not found");
      if (tasks.length >= HOMEWORK_LIMITS.maxTasks) return { status: "task_limit" };
      const task: HomeworkTask = input.kind === "title" ? { id: homework.nextTaskId++, kind: "title", title: input.title, options: null, pickOne: input.pickOne ?? false } : { id: homework.nextTaskId++, kind: "choice", title: input.title, options: [...input.options], pickOne: input.pickOne ?? false };
      homework.tasks.set(planId, [...tasks, task]);
      return { status: "added", task };
    },
    async renameHomeworkTask(planId, taskId, title) {
      const tasks = homework.tasks.get(planId) ?? [];
      const found = tasks.find((t) => t.id === taskId);
      if (!found) throw new Error("Not found");
      const renamed = { ...found, title: title.trim() } as HomeworkTask;
      homework.tasks.set(planId, tasks.map((t) => (t.id === taskId ? renamed : t)));
      return renamed;
    },
    async removeHomeworkTask(planId, taskId) {
      const tasks = homework.tasks.get(planId) ?? [];
      if ((homework.marks.get(planId) ?? []).some((m) => m.taskId === taskId)) return "task_has_marks";
      if (tasks.length <= 1) return "last_task";
      homework.tasks.set(planId, tasks.filter((t) => t.id !== taskId));
      return "removed";
    },
    async reorderHomeworkTasks(planId, taskIds) {
      const tasks = homework.tasks.get(planId) ?? [];
      const ordered = taskIds.map((id) => tasks.find((t) => t.id === id));
      if (ordered.some((t) => !t) || ordered.length !== tasks.length) throw new Error("Not found");
      homework.tasks.set(planId, ordered as HomeworkTask[]);
      return ordered as HomeworkTask[];
    },
    async setHomeworkOffDay(planId, day, off) {
      const plan = homework.plans.find((p) => p.id === planId);
      if (!plan) throw new Error("Not found");
      const offDays = homework.off.get(planId) ?? [];
      if (!planCalendar(plan, offDays).some((d) => d.date === day && d.inPattern)) return "not_a_plan_day";
      if (off && (homework.marks.get(planId) ?? []).some((m) => m.day === day)) return "day_has_marks";
      homework.off.set(planId, off ? [...new Set([...offDays, day])].sort() : offDays.filter((d) => d !== day));
      return "ok";
    },
    async setHomeworkMark(planId, { taskId, day, value }) {
      const plan = homework.plans.find((p) => p.id === planId);
      const task = (homework.tasks.get(planId) ?? []).find((t) => t.id === taskId);
      if (!plan || !task) throw new Error("Not found");
      if (!coveredDays(plan, homework.off.get(planId) ?? []).includes(day)) return { status: "not_a_plan_day" };
      if (day > localDate(now())) return { status: "future_day" };
      const current = homework.marks.get(planId) ?? [];
      const others = current.filter((m) => !(m.taskId === taskId && m.day === day));
      if (value === "") {
        homework.marks.set(planId, others);
        return { status: "ok", mark: null };
      }
      if (task.kind === "choice" && !task.options.includes(value)) return { status: "bad_choice" };
      // A change keeps the day the mark was first recorded, like the server does.
      const mark = { taskId, day, value, doneOn: current.find((m) => m.taskId === taskId && m.day === day)?.doneOn ?? localDate(now()) };
      homework.marks.set(planId, [...others, mark]);
      return { status: "ok", mark };
    },
    async listMaintenance() {
      return maintenanceListResponseSchema.parse({ records: newestServices() });
    },

    async listServicePlaces() {
      return placeListResponseSchema.parse({ places: [...places].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())) });
    },

    async logMaintenance(request) {
      const input = saveMaintenanceRequestSchema.parse(request);
      checkNotFuture(input.date);
      const record = maintenanceRecordSchema.parse({
        id: nextServiceId++,
        date: input.date,
        services: input.services,
        doneBy: input.doneBy,
        place: input.doneBy === "shop" ? placeFor(input.placeName) : null,
        costCents: input.costCents ?? null,
        odometerMiles: input.odometerMiles ?? null,
        note: input.note?.trim() || null,
      });
      services = [...services, record];
      return record;
    },

    async editMaintenance(id, request) {
      const input = saveMaintenanceRequestSchema.parse(request);
      if (!services.some((s) => s.id === id)) throw new Error("Service not found");
      checkNotFuture(input.date);
      const record = maintenanceRecordSchema.parse({
        id,
        date: input.date,
        services: input.services,
        doneBy: input.doneBy,
        place: input.doneBy === "shop" ? placeFor(input.placeName) : null,
        costCents: input.costCents ?? null,
        odometerMiles: input.odometerMiles ?? null,
        note: input.note?.trim() || null,
      });
      services = services.map((s) => (s.id === id ? record : s));
      return record;
    },

    async deleteMaintenance(id) {
      services = services.filter((s) => s.id !== id);
      for (const doc of documents.filter((d) => d.recordId === id)) documentUrls.delete(doc.id);
      documents = documents.filter((d) => d.recordId !== id);
    },

    async renameServicePlace(id, name) {
      const trimmed = renamePlaceRequestSchema.parse({ name }).name;
      const place = places.find((p) => p.id === id);
      if (!place) throw new Error("Place not found");
      if (places.some((p) => p.id !== id && p.name.toLowerCase() === trimmed.toLowerCase())) return { status: "name_taken" };
      const renamed = { id, name: trimmed };
      places = places.map((p) => (p.id === id ? renamed : p));
      services = services.map((s) => (s.place?.id === id ? { ...s, place: renamed } : s));
      return { status: "saved", place: renamed };
    },

    async deleteServicePlace(id) {
      if (!places.some((p) => p.id === id)) throw new Error("Place not found");
      if (services.some((s) => s.place?.id === id)) return "in_use";
      places = places.filter((p) => p.id !== id);
      return "deleted";
    },

    async signOut() {
      // The demo has no session: nothing to end.
    },

    async importWorkouts(rows) {
      // Nothing is saved in the demo: the rows only show up in this page's memory.
      const seen = new Set(workouts.map((w) => `${w.date}|${w.type}|${w.minutes}`));
      let imported = 0;
      for (const row of rows) {
        const key = `${row.date}|${row.type}|${row.minutes}`;
        if (seen.has(key)) continue;
        seen.add(key);
        workouts = [{ id: nextWorkoutId++, date: row.date, type: row.type, minutes: row.minutes, reps: null, note: null, source: "apple_watch" }, ...workouts];
        imported++;
      }
      return { imported, duplicates: rows.length - imported };
    },

    async getSettings() {
      return { ...settings };
    },

    async saveSettings(patch) {
      settings = { timeZone: patch.timeZone ?? settings.timeZone, weightUnit: patch.weightUnit ?? settings.weightUnit };
      return { ...settings };
    },

    async checkSignedIn() {
      return true; // the demo has no session: it is always "the demo person"
    },

    async getMe() {
      return { role, email: "demo@example.com" };
    },

    async listPeople() {
      return adminPeopleResponseSchema.parse({ people, invites });
    },

    async invitePerson(email) {
      const parsed = inviteRequestSchema.safeParse({ email });
      if (!parsed.success) return { status: "invalid" };
      const address = parsed.data.email;
      if (people.some((p) => p.email === address)) return { status: "already_a_person" };
      const existing = invites.find((i) => i.email === address);
      const invite: AdminInvite = { id: existing?.id ?? nextInviteId++, email: address, createdAt: now().toISOString(), expiresAt: new Date(now().getTime() + INVITE_OPEN_DAYS * DAY).toISOString(), state: "open" };
      invites = existing ? invites.map((i) => (i.id === existing.id ? invite : i)) : [invite, ...invites];
      return { status: "invited", invite };
    },

    async cancelInvite(id) {
      if (!invites.some((i) => i.id === id)) return { status: "not_found" };
      invites = invites.filter((i) => i.id !== id); // only in this page's memory: the demo cancels nothing real
      return { status: "cancelled" };
    },

    async removeAccess(id) {
      return setStatus(id, "removed");
    },

    async restoreAccess(id) {
      return setStatus(id, "active");
    },

    async deletePersonData(id, email) {
      const found = people.find((p) => p.id === id);
      if (!found) return { status: "not_found" };
      if (found.role === "admin") return { status: "cannot_delete_admin" };
      if (email.trim().toLowerCase() !== found.email) return { status: "confirmation_mismatch" };
      people = people.filter((p) => p.id !== id); // only in this page's memory: the demo deletes nothing real
      invites = invites.filter((i) => i.email !== found.email);
      return { status: "deleted" };
    },

    async deleteMyData(email) {
      // Nothing is deleted or sent anywhere: the demo only shows how it works. An admin is refused like the real one.
      if (role === "admin") return { status: "cannot_delete_admin" };
      return email.trim().toLowerCase() === "sample.person@example.test" ? { status: "deleted", on: now().toISOString().slice(0, 10) } : { status: "confirmation_mismatch" };
    },

    async getAccessForm() {
      return { available: true, siteKey: null }; // the demo draws no bot check
    },

    async requestAccess(input) {
      const parsed = requestAccessSchema.safeParse(input);
      if (!parsed.success) return { status: "invalid" };
      const { email, message } = parsed.data;
      // Same answer for everyone, as the real one: nothing real is stored or sent. A new address shows up in the sample Admin list.
      if (!people.some((p) => p.email === email) && !accessRequests.some((r) => r.email === email)) accessRequests = [{ id: nextRequestId++, email, message, createdAt: now().toISOString() }, ...accessRequests];
      return { status: "received" };
    },

    async listAccessRequests() {
      return adminAccessRequestsResponseSchema.parse({ requests: accessRequests });
    },

    async decideAccessRequest(id, decision) {
      const found = accessRequests.find((r) => r.id === id);
      if (!found) return { status: "not_found" };
      accessRequests = accessRequests.filter((r) => r.id !== id);
      if (decision === "approve") invites = [{ id: nextInviteId++, email: found.email, createdAt: now().toISOString(), expiresAt: new Date(now().getTime() + INVITE_OPEN_DAYS * DAY).toISOString(), state: "open" }, ...invites];
      return { status: "done" };
    },

    async listServiceIntervals() {
      return serviceIntervalListResponseSchema.parse({ intervals: [...intervals].sort((a, b) => a.service.toLowerCase().localeCompare(b.service.toLowerCase())) });
    },

    async saveServiceInterval(request) {
      const input = saveServiceIntervalRequestSchema.parse(request);
      const found = intervals.find((i) => i.service.toLowerCase() === input.service.toLowerCase());
      const interval = serviceIntervalSchema.parse({ id: found?.id ?? nextIntervalId++, service: input.service, miles: input.miles ?? null, months: input.months ?? null });
      intervals = found ? intervals.map((i) => (i.id === found.id ? interval : i)) : [...intervals, interval];
      return interval;
    },

    async deleteServiceInterval(id) {
      if (!intervals.some((i) => i.id === id)) throw new Error("Interval not found");
      intervals = intervals.filter((i) => i.id !== id);
    },

    async listDocuments() {
      return documentListResponseSchema.parse({ documents });
    },

    async uploadDocument(recordId, file) {
      if (!services.some((s) => s.id === recordId)) return { status: "not_found" };
      if (file.size > MAX_DOCUMENT_BYTES) return { status: "too_large" };
      const bytes = await readBytes(file);
      const contentType = sniffDocumentType(bytes);
      if (!contentType) return { status: "unsupported_type" };
      const mine = documents.filter((d) => d.recordId === recordId);
      if (mine.length >= MAX_DOCUMENTS_PER_RECORD) return { status: "limit_reached" };
      if (mine.reduce((sum, d) => sum + d.bytes, 0) + bytes.byteLength > MAX_DOCUMENT_BYTES_PER_RECORD) return { status: "too_much" };
      const document = maintenanceDocumentSchema.parse({ id: nextDocumentId++, recordId, contentType, bytes: bytes.byteLength, createdAt: now().toISOString() });
      documents = [...documents, document];
      // A browser will not open a data: PDF as a page, so only images get an address.
      if (contentType !== "application/pdf") documentUrls.set(document.id, toDataUrl(bytes, contentType));
      return { status: "saved", document };
    },

    async deleteDocument(id) {
      documents = documents.filter((d) => d.id !== id);
      documentUrls.delete(id);
    },

    documentUrl: (document) => documentUrls.get(document.id),
    documentDownloadUrl: (document) => documentUrls.get(document.id),
  };
  return options.readOnly ? readOnlyDemo(api) : api;
}

/**
 * Every method of the interface that changes something (SET-10, AC-SET-10.14). In the public demo each of these changes nothing: it shows the
 * demo note and rejects. A test checks that every method that is not listed here is a read, so a new write cannot be added without a decision.
 */
export const DEMO_WRITES = [
  "logReading", "editReading", "deleteReading", "importReadings", "logGift", "editGift", "deleteGift", "logWeight", "editWeight", "deleteWeight",
  "logSpecialContribution", "editSpecialContribution", "deleteSpecialContribution", "addGrocery", "editGrocery", "deleteGrocery", "clearGroceries",
  "logWorkout", "editWorkout", "deleteWorkout", "saveWorkoutGoal", "logMaintenance", "editMaintenance", "deleteMaintenance", "renameServicePlace",
  "deleteServicePlace", "saveServiceInterval", "createHomeworkPlan", "copyHomeworkPlan", "deleteHomeworkPlan", "renameHomeworkPlan", "addHomeworkTask", "renameHomeworkTask", "removeHomeworkTask", "reorderHomeworkTasks", "setHomeworkOffDay", "setHomeworkMark", "deleteServiceInterval", "uploadDocument", "deleteDocument", "invitePerson", "cancelInvite", "removeAccess",
  "restoreAccess", "deletePersonData", "deleteMyData", "decideAccessRequest", "saveSettings", "importWorkouts",
] as const satisfies ReadonlyArray<keyof Api>;

function readOnlyDemo(api: Api): Api {
  const guarded: Record<string, unknown> = { ...api };
  for (const name of DEMO_WRITES) {
    guarded[name] = async () => {
      announceDemoNote();
      throw new DemoReadOnlyError();
    };
  }
  return guarded as unknown as Api;
}
