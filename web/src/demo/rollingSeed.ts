// The demo's made-up data, dated from today so every chart and every "this week" figure is full whenever someone looks (SET-10).
// Nothing here is real: invented odometer readings, weights, workouts, gifts and car services. Deterministic, so a test sees the same data.
import type { GiftRecord, MaintenanceRecord, OdometerReadingRecord, ServicePlace, SpecialContributionRecord, WeightEntryRecord, WorkoutRecord } from "@life-tracker/shared";

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export interface RollingSeed {
  readings: OdometerReadingRecord[];
  gifts: GiftRecord[];
  special: SpecialContributionRecord[];
  weights: WeightEntryRecord[];
  workouts: WorkoutRecord[];
  workoutGoal: number;
  places: ServicePlace[];
  services: MaintenanceRecord[];
}

export function rollingSeed(now: Date): RollingSeed {
  const daysAgo = (n: number) => localDate(new Date(now.getTime() - n * DAY));
  const monthsAgo = (n: number) => {
    const d = new Date(now.getFullYear(), now.getMonth() - n, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  };

  // Odometer: a reading every week for 60 weeks, the newest 2 days ago. About 200 miles a week, a little different each week.
  const readings: OdometerReadingRecord[] = [];
  let miles = 38_000;
  for (let week = 59; week >= 0; week--) {
    miles += 170 + ((week * 37) % 90);
    readings.push({ id: 60 - week, date: daysAgo(week * 7 + 2), miles });
  }
  readings.reverse(); // newest first, as the real API lists them
  const odometerOn = (days: number) => {
    const found = readings.find((r) => r.date <= daysAgo(days));
    return found ? found.miles : null;
  };

  // Weight: a reading every day for 120 days, drifting down with a small daily wobble. Pounds.
  const weights: WeightEntryRecord[] = [];
  for (let day = 119; day >= 0; day--) {
    const trend = 179 - (119 - day) * 0.055;
    weights.push({ id: 120 - day, date: daysAgo(day), pounds: Math.round((trend + Math.sin(day * 1.7) * 0.6) * 10) / 10 });
  }

  // Workouts: two to four a week for 16 weeks, a mix of types, some by hand and some from a watch.
  const types = ["Run", "Walk", "Yoga", "Strength", "Cycling"] as const;
  const workouts: WorkoutRecord[] = [];
  let id = 1;
  for (let week = 15; week >= 0; week--) {
    const count = 2 + (week % 3);
    for (let n = 0; n < count; n++) {
      const back = week * 7 + n * 2 + 1;
      workouts.push({ id: id++, date: daysAgo(back), type: types[(week + n) % types.length]!, minutes: 25 + ((week * 7 + n * 11) % 35), reps: null, note: n === 0 && week % 4 === 0 ? "A good one" : null, source: n % 2 === 0 ? "manual" : "apple_watch" });
    }
  }
  workouts.reverse();

  // Giving: a regular gift each month for six months (one paid late), and two special contributions.
  const gifts: GiftRecord[] = [];
  for (let m = 5; m >= 0; m--) {
    const forMonth = monthsAgo(m);
    gifts.push({ id: 6 - m, dateGiven: m === 2 ? `${monthsAgo(m - 1)}-04` : `${forMonth}-03`, forMonth, cents: m % 2 === 0 ? 15_000 : 17_500, method: m % 2 === 0 ? "card" : "check", description: `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(forMonth.slice(5)) - 1]} tithe` });
  }
  gifts.reverse();
  const special: SpecialContributionRecord[] = [
    { id: 2, dateGiven: daysAgo(70), occasion: "Building fund appeal", cents: 25_000, method: "check" },
    { id: 1, dateGiven: daysAgo(200), occasion: "Spring offering", cents: 10_000, method: "card" },
  ];

  // The car: three oil changes about six months apart (so the gaps chart has two gaps), and other jobs, at two shops and at home.
  const places: ServicePlace[] = [{ id: 1, name: "Joe's Garage" }, { id: 2, name: "Quick Lube Plaza" }];
  const shop = (n: number) => places[n]!;
  const job = (idn: number, back: number, services: string[], doneBy: "shop" | "home", place: ServicePlace | null, costCents: number | null, note: string | null): MaintenanceRecord => ({ id: idn, date: daysAgo(back), services, doneBy, place, costCents, odometerMiles: odometerOn(back), note });
  const services: MaintenanceRecord[] = [
    job(7, 12, ["Oil change", "Air filter"], "shop", shop(0), 8_999, "Synthetic oil"),
    job(6, 40, ["Wipers"], "home", null, 1_800, "Front pair"),
    job(5, 95, ["Tire rotation"], "shop", shop(1), 2_500, null),
    job(4, 130, ["Brake pads"], "shop", shop(0), 21_000, "Front axle"),
    job(3, 196, ["Oil change"], "shop", shop(1), 6_499, null),
    job(2, 240, ["Battery"], "home", null, 14_500, null),
    job(1, 372, ["Oil change", "Cabin filter"], "shop", shop(0), 9_999, null),
  ];
  services.reverse(); // newest first
  services.sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));

  return { readings, gifts, special, weights, workouts, workoutGoal: 3, places, services };
}
