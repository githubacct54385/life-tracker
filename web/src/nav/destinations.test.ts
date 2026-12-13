import { describe, expect, it } from "vitest";
import { DEMO_NAV, GROCERIES_PATH, HOMEWORK_PATH, isActive, MAIN_NAV, MORE, SETTINGS, mainNav, moreItems } from "./destinations";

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

describe("a menu the person chose (ADR-0033)", () => {
  it("[AC-SET-08.11] is Home, the three chosen items in menu order, and More", () => {
    expect(mainNav(["homework", "giving", "car"]).map((d) => d.label)).toEqual(["Home", "Giving", "Car", "Homework", "More"]);
    expect(mainNav(null).map((d) => d.label)).toEqual(["Home", "Giving", "Groceries", "Car", "More"]);
    expect(mainNav(["passes", "giving", "car"]).map((d) => d.label)).toEqual(["Home", "Giving", "Car", "Passes", "More"]);
  });

  it("[AC-SET-08.11] More lists the item that is left out, and nothing else is highlighted when it is open", () => {
    expect(moreItems(null).map((d) => d.label)).toEqual(["Homework", "Passes"]);
    expect(moreItems(["homework", "giving", "car"]).map((d) => d.label)).toEqual(["Groceries", "Passes"]);
    expect(moreItems(["passes", "giving", "car"]).map((d) => d.label)).toEqual(["Groceries", "Homework"]);
    const menu = ["homework", "giving", "car"] as const;
    expect(mainNav(menu).filter((d) => isActive(d, GROCERIES_PATH, menu)).map((d) => d.label)).toEqual(["More"]);
    expect(mainNav(menu).filter((d) => isActive(d, "/homework/3", menu)).map((d) => d.label)).toEqual(["Homework"]);
    expect(mainNav(menu).filter((d) => isActive(d, SETTINGS.path, menu)).map((d) => d.label)).toEqual(["More"]);
    expect(mainNav(menu).filter((d) => isActive(d, "/passes/2", menu)).map((d) => d.label)).toEqual(["More"]);
  });
});
