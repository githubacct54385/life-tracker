import { describe, expect, it } from "vitest";
import { DEMO_NAV, GROCERIES_PATH, HOMEWORK_PATH, isActive, MAIN_NAV, MORE, SETTINGS } from "./destinations";

describe("the main menu", () => {
  it("[AC-FND-04.1] lists the same five entries for every width, with More in it and Settings inside More", () => {
    expect(MAIN_NAV.map((d) => d.label)).toEqual(["Home", "Giving", "Groceries", "Car", "More"]);
    expect(MAIN_NAV).toContain(MORE);
    expect(MAIN_NAV).not.toContain(SETTINGS);
  });

  it("[AC-FND-04.1] More stays highlighted on Settings, Homework and a plan, and nothing else is", () => {
    for (const path of ["/more", SETTINGS.path, HOMEWORK_PATH, "/homework/new", "/homework/12", "/homework/12/copy"]) {
      expect(MAIN_NAV.filter((d) => isActive(d, path)).map((d) => d.label), path).toEqual(["More"]);
    }
  });

  it("[AC-FND-04.1] the other entries are highlighted on their own pages, and Home only on the home page", () => {
    expect(MAIN_NAV.filter((d) => isActive(d, "/")).map((d) => d.label)).toEqual(["Home"]);
    expect(MAIN_NAV.filter((d) => isActive(d, "/car/log")).map((d) => d.label)).toEqual(["Car"]);
    expect(MAIN_NAV.filter((d) => isActive(d, "/giving/special")).map((d) => d.label)).toEqual(["Giving"]);
    expect(MAIN_NAV.filter((d) => isActive(d, GROCERIES_PATH)).map((d) => d.label)).toEqual(["Groceries"]);
  });

  it("[AC-FND-04.1] the public demo still offers only its three screens", () => {
    expect(DEMO_NAV.map((d) => d.label)).toEqual(["Home", "Giving", "Car"]);
  });
});
