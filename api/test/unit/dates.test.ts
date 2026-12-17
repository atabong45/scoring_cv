import { describe, expect, it } from "vitest";
import { findPeriods, mergedYears, parseOneDate, splitPeriod } from "../../src/extract/dates.js";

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

  it("deux mois et une seule année", () => {
    const one = (t: string) => findPeriods(t).map((p) => [Math.round(p.start * 100) / 100, p.end === null ? null : Math.round(p.end * 100) / 100]);
    expect(one("De janvier à juin 2020")).toEqual([[2020, 2020.5]]);
    expect(one("janv.-mars 2021")).toEqual([[2021, 2021.25]]);
    expect(one("Jan - Dec 2020")).toEqual([[2020, 2021]]);
    // Le premier mois tombe l'année d'avant.
    expect(one("Nov. - Fév. 2021")).toEqual([[2020.83, 2021.17]]);
    // Une période complète reste lue comme telle.
    expect(one("Sept. 2018 – Août 2019")).toEqual([[2018.67, 2019.67]]);
  });

  it("une durée et une année", () => {
    const p = findPeriods("Stage de 6 mois (2020)")[0]!;
    expect(p.end! - p.start).toBeCloseTo(0.5, 5);
    expect(p.start).toBeCloseTo(2020.25, 2);
    expect(findPeriods("2021 (3 mois)")[0]!.end! - findPeriods("2021 (3 mois)")[0]!.start).toBeCloseTo(0.25, 5);
    expect(findPeriods("Préavis de 3 mois")).toHaveLength(0);
    expect(findPeriods("Stage de 60 mois en 2020")).toHaveLength(0);
  });

  it("période coupée sur deux lignes", () => {
    expect(splitPeriod("Janvier 2019", "Mars 2021")?.start).toBeCloseTo(2019, 2);
    expect(splitPeriod("Janvier 2019 -", "Présent")?.end).toBeNull();
    expect(splitPeriod("2019", "– aujourd'hui")?.end).toBeNull();
    expect(splitPeriod("Développeur Java", "Mars 2021")).toBeNull();
    expect(splitPeriod("Mars 2021", "Développeur Java")).toBeNull();
    expect(splitPeriod("2021", "2019")).toBeNull();
  });
});
