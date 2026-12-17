import { describe, expect, it } from "vitest";
import { findSkillMentions } from "../../src/extract/skills.js";
import { SKILLS, SKILL_BY_ID } from "../../src/knowledge/skills.js";
import { conceptSimilarity } from "../../src/score/score.js";

const ids = (t: string) => findSkillMentions(t).filter((m) => !m.negated).map((m) => m.conceptId);

describe("référentiel", () => {
  it("chaque lien pointe vers un concept existant", () => {
    for (const s of SKILLS) {
      for (const x of [s.parent, ...(s.implies ?? []), ...(s.related ?? [])].filter(Boolean)) expect(SKILL_BY_ID.has(x!), `${s.id} → ${x}`).toBe(true);
    }
  });
  it("aucun alias n'appartient à deux concepts", () => {
    const seen = new Map<string, string>();
    for (const s of SKILLS) for (const a of s.aliases) {
      expect(seen.get(a) ?? s.id, `alias « ${a} »`).toBe(s.id);
      seen.set(a, s.id);
    }
  });
});

describe("repérage des compétences", () => {
  it("trouve les noms techniques avec ponctuation", () => {
    expect(ids("Node.js, C++, C# et .NET, CI/CD")).toEqual(expect.arrayContaining(["nodejs", "cpp", "csharp", "dotnet", "ci_cd"]));
  });
  it("respecte la casse pour les sigles ambigus", () => {
    expect(ids("Langage C et Go")).toEqual(expect.arrayContaining(["c", "go"]));
    expect(ids("go to market, c'est")).not.toContain("go");
    expect(ids("Diplôme : DEC")).toContain("dec");
    expect(ids("la déc. de")).not.toContain("dec");
  });
  it("tolère une faute de frappe sur un mot long", () => {
    expect(ids("Kubernetis et Postgress")).toEqual(expect.arrayContaining(["kubernetes", "postgresql"]));
  });
  it("ne prend pas un mot courant pour une compétence", () => {
    expect(ids("Solides connaissances en gestion")).not.toContain("solidjs");
  });
  it("repère la négation", () => {
    const m = findSkillMentions("Aucune expérience en Java");
    expect(m.find((x) => x.conceptId === "java")?.negated).toBe(true);
    expect(findSkillMentions("Travail sans supervision, Python").find((x) => x.conceptId === "python")?.negated).toBe(false);
  });
});

describe("similarité entre concepts", () => {
  it("suit les relations du référentiel", () => {
    expect(conceptSimilarity("java", "java").sim).toBe(1);
    expect(conceptSimilarity("sql", "postgresql").sim).toBe(0.8); // PostgreSQL inclut SQL
    expect(conceptSimilarity("javascript", "react").sim).toBe(0.8);
    expect(conceptSimilarity("postgresql", "mysql").sim).toBe(0.5);
    expect(conceptSimilarity("java", "accounting").sim).toBe(0);
  });
});
