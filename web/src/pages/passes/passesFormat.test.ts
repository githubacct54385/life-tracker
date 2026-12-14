import { describe, expect, it } from "vitest";
import { describePeople, formatDate, isNotFound, moreVisits, parseDollars, toDollarText } from "./passesFormat";

describe("passes formatting", () => {
  it("[AC-PAS-01.1] reads typed money as whole cents, and refuses anything that is not an amount", () => {
    expect(parseDollars("45")).toBe(4500);
    expect(parseDollars(" $1,234.5 ")).toBe(123450);
    expect(parseDollars("0.05")).toBe(5);
    expect(parseDollars("12.505")).toBeUndefined();
    expect(parseDollars("-3")).toBeUndefined();
    expect(parseDollars("")).toBeUndefined();
    expect(parseDollars("twelve")).toBeUndefined();
    expect(parseDollars("123456789")).toBeUndefined();
  });

  it("[AC-PAS-01.1] shows cents as the number a field edits, and reads the dates and people for the list", () => {
    expect(toDollarText(4500)).toBe("45.00");
    expect(formatDate("2026-12-07")).toBe("Dec 7, 2026");
    expect(describePeople([{ name: "Me", tier: "Adult Gold" }, { name: "Kid", tier: "" }])).toBe("Me (Adult Gold), Kid");
    expect(moreVisits(1)).toBe("1 more visit");
    expect(moreVisits(3)).toBe("3 more visits");
    expect(isNotFound(new Error("Not found"))).toBe(true);
    expect(isNotFound(new Error("down"))).toBe(false);
  });
});
