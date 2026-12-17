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

describe("masquage d'un texte libre", () => {
  it("retire les contacts", () => {
    const t = maskFreeText("Envoyez votre CV à rh@entreprise.cm ou au +237 677 11 22 33");
    expect(t).not.toMatch(/rh@|677 11/);
  });
});
