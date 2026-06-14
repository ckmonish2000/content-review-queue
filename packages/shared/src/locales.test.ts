import { describe, it, expect } from "vitest";
import { LOCALES, isLocale } from "./locales";

describe("locales", () => {
  it("has the four content-review locales", () => {
    expect(LOCALES).toEqual(["west_coast", "east_coast", "midwest", "south"]);
  });
  it("isLocale accepts valid and rejects invalid", () => {
    expect(isLocale("west_coast")).toBe(true);
    expect(isLocale("mars")).toBe(false);
    expect(isLocale(42)).toBe(false);
  });
});
