import { describe, expect, it } from "vitest";
import { extractOffer } from "../../src/extract/offer.js";
import { OFFERS } from "../generator/profiles.js";
import { StructuredOfferSchema } from "../../src/schemas/offer.js";

describe("extraction de l'offre", () => {
  const { offer, issues } = extractOffer(OFFERS.backend_java);
  const req = (id: string) => offer.requirements.find((r) => r.conceptId === id);

  it("produit une offre valide selon le schéma", () => {
    expect(StructuredOfferSchema.safeParse(offer).success).toBe(true);
    expect(issues).toEqual([]);
  });

  it("lit le titre, le niveau et les informations pratiques", () => {
    expect(offer.title.raw).toBe("Développeur Back-End Java Senior");
    expect(offer.seniority).toBe("senior");
    expect(offer.location).toMatchObject({ city: "Douala", country: "CM" });
    expect(offer.contract?.type).toBe("CDI");
    expect(offer.salary).toMatchObject({ min: 900000, max: 1300000, currency: "XAF", period: "mois", basis: "brut" });
  });

  it("sépare les exigences obligatoires des atouts", () => {
    expect(req("java")?.importance).toBe("obligatoire");
    expect(req("spring")?.importance).toBe("obligatoire");
    expect(req("kafka")?.importance).toBe("souhaitee");
  });

  it("lit l'expérience, la formation et la langue", () => {
    const xp = offer.requirements.find((r) => r.type === "experience");
    expect(xp?.minYears).toBe(5);
    expect(xp?.label.startsWith("Au moins")).toBe(true);
    const edu = offer.requirements.find((r) => r.type === "formation");
    expect(edu?.eqfLevel).toBe(7);
    expect(edu?.field).toMatch(/informatique/);
    const en = offer.requirements.find((r) => r.type === "langue");
    expect(en).toMatchObject({ languageCode: "en", cefr: "B2" });
  });

  it("garde les compétences de la phrase du diplôme hors des compétences", () => {
    const m = extractOffer(OFFERS.commercial).offer;
    expect(m.requirements.filter((r) => r.type === "competence" && r.conceptId === "marketing" && r.importance === "obligatoire")).toHaveLength(0);
  });

  it("regroupe les alternatives « A ou B »", () => {
    const d = extractOffer(OFFERS.data_analyst).offer;
    const bi = d.requirements.find((r) => r.conceptId === "power_bi");
    expect(bi?.alternatives).toContain("tableau");
    expect(d.requirements.find((r) => r.conceptId === "tableau")).toBeUndefined();
    expect(d.contract).toMatchObject({ type: "CDD", durationMonths: 12 });
  });

  it("repère une exigence éliminatoire", () => {
    const t = `Chauffeur poids lourd (H/F)\nProfil\n- Permis C obligatoire, condition éliminatoire.\n- 3 ans d'expérience en transport routier.\nLieu : Douala`;
    const o = extractOffer(t).offer;
    expect(o.requirements.some((r) => r.eliminatory)).toBe(true);
  });

  it("chaque exigence garde sa provenance", () => {
    for (const r of offer.requirements) {
      expect(r.provenance.method).toBeTruthy();
      expect(r.provenance.confidence).toBeGreaterThan(0);
    }
  });
});

describe("années d'expérience demandées", () => {
  const exp = (line: string) => extractOffer(`Développeur\n\nProfil recherché\n${line}\n`).offer.experience;
  it.each([
    ["Vous justifiez d'une expérience de 3 à 5 ans en développement Java.", { minYears: 3, maxYears: 5 }],
    ["Minimum 5 ans d'expérience professionnelle.", { minYears: 5 }],
    ["Bac+5 avec au moins trois (3) années d'expérience dans un poste similaire.", { minYears: 3 }],
    ["5+ years of experience with Python.", { minYears: 5 }],
    ["Junior accepté, 0-2 ans d'expérience.", { minYears: 0, maxYears: 2 }],
    // Lignes qui commencent comme un titre de rubrique mais portent l'exigence.
    ["Expérience : 2 ans minimum.", { minYears: 2 }],
    ["Expérience confirmée (plus de 7 ans) en comptabilité.", { minYears: 7 }],
  ])("%s", (line, expected) => {
    expect(exp(line)).toEqual(expected);
  });

  it("un vrai titre de rubrique « Expérience » reste un titre", () => {
    const o = extractOffer("Comptable\n\nExpérience\nAu moins 4 ans d’expérience en cabinet.\n\nCompétences\nSage, SYSCOHADA\n").offer;
    expect(o.experience).toEqual({ minYears: 4 });
  });
});
