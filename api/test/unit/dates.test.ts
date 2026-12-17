import { describe, expect, it } from "vitest";
import { findPeriods, mergedYears, parseOneDate } from "../../src/extract/dates.js";

describe("dates", () => {
  it("lit les périodes en français et en anglais", () => {
    const p = findPeriods("Développeur Java, janvier 2019 - mars 2022");
    expect(p).toHaveLength(1);
    expect(p[0]!.start).toBeCloseTo(2019, 1);
    expect(p[0]!.end).toBeCloseTo(2022.25, 1);
    const q = findPeriods("Data analyst, Sept 2021 – Present");
    expect(q[0]!.end).toBeNull();
    const r = findPeriods("03/2017 - 12/2020");
    expect(r[0]!.start).toBeCloseTo(2017.17, 1);
    expect(r[0]!.end).toBeCloseTo(2021, 1);
  });

  it("comprend « depuis » et « à ce jour »", () => {
    expect(findPeriods("Comptable depuis 2020")[0]?.end).toBeNull();
    expect(findPeriods("2018 - à ce jour")[0]?.end).toBeNull();
  });

  it("une année seule vaut le milieu de l'année", () => {
    expect(parseOneDate("2019", "start")!.value).toBeCloseTo(2019.5, 2);
  });

  it("fusionne les périodes qui se chevauchent", () => {
    expect(mergedYears([[2018, 2021], [2020, 2022], [2024, 2025]])).toBeCloseTo(5, 5);
  });
});
