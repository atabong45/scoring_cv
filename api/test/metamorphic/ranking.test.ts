import { describe, expect, it } from "vitest";
import { buildPool, evaluate } from "../generator/ranking-eval.js";
import { trigramSemantic } from "../helpers.js";

// Garde-fou de non-régression sur le classement : un vivier généré (7 métiers x 3 niveaux x 2 genres,
// formats PDF, Word, ODT, RTF et texte) est classé pour chaque offre. Les notes de pertinence attendues
// sont des hypothèses de conception (fort > moyen > faible du bon métier, métier voisin à part).
describe("qualité du classement sur un vivier généré", () => {
  it("le moteur lexical classe correctement le vivier", async () => {
    const pool = await buildPool(2);
    const r = await evaluate(pool, null);
    expect(r.topOk).toBe(7);
    expect(r.ndcg10).toBeGreaterThanOrEqual(0.97);
    expect(r.pairAccuracy).toBeGreaterThanOrEqual(0.95);
  }, 60_000);

  it("reste correct avec une similarité sémantique (trigrammes)", async () => {
    const pool = await buildPool(2);
    const r = await evaluate(pool, trigramSemantic);
    expect(r.topOk).toBe(7);
    expect(r.ndcg10).toBeGreaterThanOrEqual(0.85);
    expect(r.pairAccuracy).toBeGreaterThanOrEqual(0.95);
  }, 60_000);
});
