import { describe, expect, it } from "vitest";
import { extractCv } from "../../src/extract/cv.js";
import { maskFreeText } from "../../src/extract/sensitive.js";
import { documentFromText } from "../../src/ingest/layout.js";
import { classifyHeading } from "../../src/ingest/sections.js";

const CV = `Marie Fotso
Développeuse Java
marie.fotso@mail.cm · +237 6 99 88 77 66 · Yaoundé, Cameroun
Née le 12/03/1994 · Mariée

PROFIL
Développeuse back-end, mobile sur tout le Cameroun.

EXPÉRIENCE PROFESSIONNELLE
Développeuse Java, Banque Atlantique, Douala — janvier 2019 - à ce jour
API REST avec Java, Spring Boot et PostgreSQL. Déploiement Docker.
Stagiaire développement, Orange Cameroun — juin 2017 - décembre 2017
Scripts Python et tests.

FORMATION
Master 2 en génie logiciel, Université de Yaoundé I, 2018
Baccalauréat C, 2013

COMPÉTENCES
Java, Spring Boot, SQL, Git, notions de Kubernetes
Maîtrise de Docker

LANGUES
Français : langue maternelle
Anglais : B2 (TOEIC 850)

CENTRES D'INTÉRÊT
Football, lecture`;

const run = () => extractCv(documentFromText(CV), 2026.95);

describe("sections", () => {
  it("reconnaît les titres usuels", () => {
    expect(classifyHeading("EXPÉRIENCE PROFESSIONNELLE")).toBe("experience");
    expect(classifyHeading("Formation")).toBe("education");
    expect(classifyHeading("Work experience")).toBe("experience");
    expect(classifyHeading("Compétences techniques")).toBe("skills");
    expect(classifyHeading("Langues")).toBe("languages");
    expect(classifyHeading("Je suis développeuse depuis cinq ans dans une banque")).toBeNull();
  });
});

describe("extraction du CV", () => {
  const { profile, maskedText } = run();

  it("découpe les rubriques", () => {
    const kinds = profile.sections.map((s) => s.kind);
    expect(kinds).toEqual(expect.arrayContaining(["experience", "education", "skills", "languages"]));
  });

  it("lit les postes, les dates et le stage", () => {
    expect(profile.jobs.length).toBeGreaterThanOrEqual(2);
    const current = profile.jobs.find((j) => j.end === null);
    expect(current?.start).toBeCloseTo(2019, 1);
    expect(profile.jobs.some((j) => j.internship)).toBe(true);
    // Environ 8 ans d'emploi plus un stage pondéré.
    expect(profile.totalExperienceYears).toBeGreaterThan(7.5);
    expect(profile.totalExperienceYears).toBeLessThan(8.5);
  });

  it("relie les compétences aux postes", () => {
    const java = profile.skills.find((s) => s.conceptId === "java");
    expect(java?.inExperience).toBe(true);
    expect(java?.years).toBeGreaterThan(7);
    expect(profile.skills.find((s) => s.conceptId === "kubernetes")?.level).toBe("notions");
  });

  it("ne prend pas « Maîtrise de » pour un diplôme", () => {
    expect(profile.education.map((e) => e.eqfLevel)).toEqual(expect.arrayContaining([7, 4]));
    expect(profile.education.some((e) => /docker/i.test(e.label))).toBe(false);
  });

  it("lit les langues et leur niveau", () => {
    const en = profile.languages.find((l) => l.code === "en");
    expect(en?.level).toBe("B2");
    expect(profile.languages.find((l) => l.code === "fr")?.level).toBe("C2");
  });

  it("lit la ville et la mobilité", () => {
    expect(profile.location.city).toBe("Yaoundé");
    expect(profile.location.country).toBe("CM");
    expect(profile.location.mobility).toBe(true);
  });

  it("masque l'identité, les contacts et l'état civil avant le calcul", () => {
    expect(maskedText).not.toMatch(/Fotso|marie\.fotso|99 88 77|1994|Mariée/);
    const kinds = profile.masked.map((m) => m.kind);
    expect(kinds).toEqual(expect.arrayContaining(["nom", "email", "telephone"]));
    expect(profile.passages.every((p) => !/Fotso|@/.test(p.text))).toBe(true);
  });
});

describe("expérience : cas difficiles", () => {
  const years = (t: string) => extractCv(documentFromText(t), 2026.95).profile;
  it("période coupée sur deux lignes : le poste et ses dates restent ensemble", () => {
    const p = years("X\nEXPÉRIENCE PROFESSIONNELLE\nDéveloppeur Java - Orange\nJanvier 2019\nMars 2021\n• API REST\nIngénieur - MTN\nAvril 2021 – Présent\n• Spring Boot\n");
    expect(p.jobs.map((j) => [j.title, j.employer])).toEqual([["Développeur Java", "Orange"], ["Ingénieur", "MTN"]]);
    expect(p.totalExperienceYears).toBeCloseTo(7.95, 1);
  });

  it("stage avec une durée et une année, puis période en mois", () => {
    const p = years("X\nEXPÉRIENCES\nStage développeur Java - Orange (6 mois, 2020)\n• API\nDéveloppeur Java - MTN\nde janvier à juin 2021\n• Spring\n");
    expect(p.jobs.map((j) => j.internship)).toEqual([true, false]);
    // 6 mois de stage comptés à moitié, plus 6 mois d'emploi.
    expect(p.totalExperienceYears).toBeCloseTo(0.75, 2);
  });

  it("postes simultanés : le temps n'est compté qu'une fois", () => {
    const p = years("X\nEXPÉRIENCE\nDéveloppeur freelance\n2018 - 2022\nEnseignant vacataire\n2019 - 2021\nChef de projet - SABC\n2022 - Présent\n");
    expect(p.jobs).toHaveLength(3);
    expect(p.totalExperienceYears).toBeCloseTo(26.95 - 18.5, 1);
  });

  it("les années d'études ne comptent pas comme expérience", () => {
    const p = years("X\nFORMATION\n2015 - 2018 Licence\n2018 - 2020 Master\nEXPÉRIENCE\nAucune\n");
    expect(p.totalExperienceYears).toBe(0);
  });

  it("une fin de contrat future est ramenée à aujourd'hui", () => {
    const p = years("X\nEXPÉRIENCE\nConsultant - ABC\nJanvier 2025 - Décembre 2028\n");
    expect(p.totalExperienceYears).toBeCloseTo(1.95, 1);
  });
});

describe("masquage d'un texte libre", () => {
  it("retire les contacts", () => {
    const t = maskFreeText("Envoyez votre CV à rh@entreprise.cm ou au +237 677 11 22 33");
    expect(t).not.toMatch(/rh@|677 11/);
  });
});

describe("passages de l'en-tête", () => {
  const header = (t: string) =>
    extractCv(documentFromText(t), 2026.95).profile.passages.filter((p) => p.section === "header").map((p) => p.text);

  it("garde l'intitulé du poste, même avec un chiffre, et écarte ville, date et coordonnées", () => {
    const got = header(
      "Awa Ngono\nCommercial B2B\nDouala, Cameroun | +237 6 77 12 34 56 | awa@exemple.cm\nNé(e) le 12/03/1994 à Bafoussam\n\nExpérience\nCommerciale 2020 - Présent\n",
    );
    expect(got.join(" ")).toContain("Commercial B2B");
    expect(got.join(" ")).not.toMatch(/Douala|1994|exemple/);
  });
});
