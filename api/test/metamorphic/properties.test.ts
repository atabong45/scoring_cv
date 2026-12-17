// Propriétés vérifiées sur des CV tirés au hasard (fast-check).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { OCCUPATIONS, makeCv } from "../generator/profiles.js";
import { n, scoreText, specToText } from "../helpers.js";

const SKILL_POOL = ["Java", "Spring Boot", "PostgreSQL", "React", "TypeScript", "Power BI", "SQL", "Python", "SYSCOHADA", "Sage", "Excel", "paie", "recrutement", "négociation commerciale", "Salesforce", "SAP", "gestion des stocks", "Docker", "Kubernetes", "Git", "Photoshop", "Figma"];

const arbCase = fc.record({
  occ: fc.constantFrom(...OCCUPATIONS),
  cvOcc: fc.constantFrom(...OCCUPATIONS),
  strength: fc.constantFrom("fort" as const, "moyen" as const, "faible" as const),
  gender: fc.constantFrom("f" as const, "m" as const),
  skills: fc.subarray(SKILL_POOL, { maxLength: 8 }),
});

describe("propriétés du score", () => {
  it("la note reste entre 0 et 100 et ses parties sont cohérentes", async () => {
    await fc.assert(
      fc.asyncProperty(arbCase, async (c) => {
        const r = await scoreText(specToText(makeCv(c.cvOcc, c.strength, c.gender), c.skills.length ? [c.skills.join(", ")] : []), c.occ);
        const s = n(r);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(100);
        expect(s).toBeLessThanOrEqual(r.scoreBeforeGate! + 1e-9);
        // Un critère sans information (score null) est retiré du calcul.
        for (const k of r.criteria.filter((x) => x.score !== null)) {
          expect(k.score).toBeGreaterThanOrEqual(0);
          expect(k.score).toBeLessThanOrEqual(1);
        }
        for (const q of r.requirements) {
          expect(q.match).toBeGreaterThanOrEqual(0);
          expect(q.match).toBeLessThanOrEqual(1);
          expect(q.pointsLost).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 60 },
    );
  });

  it("ajouter une compétence ne fait jamais baisser la note", async () => {
    await fc.assert(
      fc.asyncProperty(arbCase, fc.constantFrom(...SKILL_POOL), async (c, extra) => {
        const spec = makeCv(c.cvOcc, c.strength, c.gender);
        const before = n(await scoreText(specToText(spec, c.skills.length ? [c.skills.join(", ")] : []), c.occ));
        const after = n(await scoreText(specToText(spec, [[...c.skills, extra].join(", ")]), c.occ));
        expect(after).toBeGreaterThanOrEqual(before - 0.05);
      }),
      { numRuns: 60 },
    );
  });

  it("le calcul est déterministe", async () => {
    const t = specToText(makeCv("data_analyst", "moyen"));
    const a = await scoreText(t, "data_analyst");
    const b = await scoreText(t, "data_analyst");
    expect(b).toEqual(a);
  });
});
