import { describe, expect, it } from "vitest";
import { compareForRanking, rankBand } from "../../src/score/score.js";

describe("ordre de classement", () => {
  const order = (xs: { id: string; score: number | null; tieBreak: number }[]) =>
    [...xs].sort(compareForRanking).map((x) => x.id);

  it("départage par l'expérience deux notes à moins d'un point près", () => {
    expect(order([
      { id: "moyen", score: 94.3, tieBreak: 0.29 },
      { id: "fort", score: 94.1, tieBreak: 0.54 },
    ])).toEqual(["fort", "moyen"]);
  });

  it("garde l'ordre des notes quand l'écart dépasse la tranche", () => {
    expect(order([
      { id: "a", score: 92.0, tieBreak: 1 },
      { id: "b", score: 94.0, tieBreak: 0 },
    ])).toEqual(["b", "a"]);
  });

  it("met les CV sans note à la fin", () => {
    expect(order([
      { id: "illisible", score: null, tieBreak: 0 },
      { id: "faible", score: 3, tieBreak: 0 },
    ])).toEqual(["faible", "illisible"]);
    expect(rankBand(null)).toBeLessThan(rankBand(0));
  });
});
