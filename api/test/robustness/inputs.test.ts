// Robustesse de la lecture : mises en page difficiles, nettoyage des glyphes, dates,
// rubriques ambiguës, entrées piégées (texte géant, motifs à retour arrière, binaire).
import { describe, expect, it } from "vitest";
import { extractCv } from "../../src/extract/cv.js";
import { findPeriods, parseOneDate } from "../../src/extract/dates.js";
import { collapseLetterSpacing, documentFromText, removeRunningLines, type PageLines } from "../../src/ingest/layout.js";
import { cleanGlyphs, judgeColor, luminance } from "../../src/ingest/pdf.js";
import { classifyHeading } from "../../src/ingest/sections.js";
import { makeCv } from "../generator/profiles.js";
import { REF_DATE, analyzeSpec } from "../helpers.js";

const kinds = (p: { sections: { kind: string }[] }) => p.sections.map((s) => s.kind);

describe("mises en page difficiles", () => {
  it("lit le texte blanc d'une barre latérale foncée", async () => {
    const spec = makeCv("backend_java");
    const plain = await analyzeSpec(spec, { layout: "sidebar" });
    const dark = await analyzeSpec(spec, { layout: "dark_sidebar" });
    expect(dark.profile.hiddenText).toHaveLength(0);
    expect(kinds(dark.profile)).toEqual(expect.arrayContaining(["experience", "education", "skills", "languages"]));
    const ids = (r: typeof plain) => r.profile.skills.map((s) => s.conceptId).sort();
    expect(ids(dark)).toEqual(ids(plain));
    expect(dark.profile.totalExperienceYears).toBeCloseTo(plain.profile.totalExperienceYears, 1);
  });

  it("repère encore le texte blanc sur fond blanc", async () => {
    const r = await analyzeSpec(makeCv("comptable"), { layout: "dark_sidebar", hiddenText: "Kubernetes Terraform Kafka" });
    expect(r.profile.hiddenText.map((h) => h.reason)).toContain("couleur_blanche");
    expect(r.profile.skills.map((s) => s.conceptId)).not.toContain("kubernetes");
  });

  it("CV sur deux pages : en-têtes et pieds répétés retirés, rien de perdu", async () => {
    const spec = makeCv("data_analyst");
    const one = await analyzeSpec(spec, { layout: "classic" });
    const two = await analyzeSpec(spec, { layout: "classic", pages: 2 });
    expect(two.doc.pageCount).toBe(2);
    expect(two.doc.text).not.toMatch(/Page \d+ \/ \d+/);
    expect(two.doc.text).not.toMatch(/Curriculum vitae/i);
    expect(two.profile.education.length).toBe(one.profile.education.length);
    expect(two.profile.jobs.length).toBe(one.profile.jobs.length);
    expect(two.profile.skills.map((s) => s.conceptId).sort()).toEqual(one.profile.skills.map((s) => s.conceptId).sort());
  });

  it("titres en lettres espacées", async () => {
    const r = await analyzeSpec(makeCv("rh"), { letterSpacedHeadings: true });
    expect(kinds(r.profile)).toEqual(expect.arrayContaining(["experience", "education", "skills"]));
  });
});

describe("briques de lecture", () => {
  it("nettoie ligatures, icônes et caractères invisibles", () => {
    expect(cleanGlyphs("ﬁnance et ﬂux")).toBe("finance et flux");
    expect(cleanGlyphs("\uf095 +237 699")).toBe("  +237 699");
    expect(cleanGlyphs("dé\u00adve\u200bloppeur\u0007")).toBe("développeur");
  });

  it("recolle les lettres espacées sans toucher une ligne normale", () => {
    expect(collapseLetterSpacing("C O M P É T E N C E S")).toBe("COMPÉTENCES");
    expect(collapseLetterSpacing("E X P É R I E N C E  P R O")).toBe("EXPÉRIENCE PRO");
    expect(collapseLetterSpacing("Niveau B 2 en anglais")).toBe("Niveau B 2 en anglais");
    expect(collapseLetterSpacing("a b")).toBe("a b");
  });

  it("juge la couleur du texte par rapport au fond peint dessous", () => {
    const white: [number, number, number] = [255, 255, 255];
    const span = (rgb: [number, number, number], bgCount: number) => [{ ch: "a", rgb, invisible: false, bgCount }];
    const darkBg = [{ x0: 0, y0: 0, x1: 200, y1: 800, lum: luminance([31, 45, 61]) }];
    expect(judgeColor(span(white, 1), darkBg, 20, 100, 50, 10)).toBeUndefined();
    expect(judgeColor(span(white, 1), darkBg, 400, 100, 50, 10)).toBe("couleur_blanche");
    expect(judgeColor(span(white, 0), darkBg, 20, 100, 50, 10)).toBe("couleur_blanche"); // fond peint après le texte
    expect(judgeColor(span([30, 44, 60], 1), darkBg, 20, 100, 50, 10)).toBe("couleur_du_fond");
    expect(judgeColor(span(white, 1), [{ x0: 0, y0: 0, x1: 200, y1: 800, lum: null }], 20, 100, 50, 10)).toBeUndefined();
    expect(judgeColor([{ ch: "a", rgb: [0, 0, 0], invisible: true, bgCount: 0 }], [], 0, 0, 10, 10)).toBe("rendu_invisible");
  });

  it("retire les lignes répétées en haut et en bas des pages", () => {
    const line = (text: string, y: number, fontSize = 10) => ({ page: 0, y, x0: 50, x1: 300, text, fontSize, bold: false, column: 0 });
    const pages: PageLines[] = [
      { width: 600, height: 800, columns: 1, lines: [line("Awa Ngono", 30, 18), line("Expérience", 100), line("Comptable 2019 - 2022", 120), line("Page 1 / 2", 780)] },
      { width: 600, height: 800, columns: 1, lines: [line("Awa Ngono - CV", 20, 8), line("Formation", 100), line("Master CCA 2018", 120), line("Page 2 / 2", 780)] },
    ];
    expect(removeRunningLines(pages)).toBe(3);
    expect(pages[0]!.lines.map((l) => l.text)).toEqual(["Awa Ngono", "Expérience", "Comptable 2019 - 2022"]);
    expect(pages[1]!.lines.map((l) => l.text)).toEqual(["Formation", "Master CCA 2018"]);
  });
});

describe("dates", () => {
  it("lit les formats courants", () => {
    const p = (s: string) => findPeriods(s).map((x) => [Number(x.start.toFixed(3)), x.end === null ? null : Number(x.end.toFixed(3))]);
    expect(p("01 mars 2020 – 30 juin 2021")).toEqual([[2020.167, 2021.5]]);
    expect(p("03/2018 - 12/2019")).toEqual([[2018.167, 2020]]);
    expect(p("2015-09 à 2017-06")).toEqual([[2015.667, 2017.5]]);
    expect(p("sept. 2021 - aujourd'hui")[0]?.[1]).toBeNull();
    expect(p("Jan 2020 – Present")[0]?.[1]).toBeNull();
    expect(p("03/19 - 06/21")).toEqual([[2019.167, 2021.5]]);
    expect(p("version 3/4 du 10/15 août")).toEqual([]);
  });

  it("refuse les dates impossibles", () => {
    expect(parseOneDate("13/2020", "start")).toBeNull();
    expect(parseOneDate("32/01/2020", "start")).toBeNull();
    expect(parseOneDate("1850", "start")).toBeNull();
  });
});

describe("rubriques", () => {
  it("reconnaît les variantes et les titres collés", () => {
    expect(classifyHeading("EXPÉRIENCEPROFESSIONNELLE")).toBe("experience");
    expect(classifyHeading("Parcours professionnel :")).toBe("experience");
    expect(classifyHeading("— Compétences & outils —")).toBe("skills");
    expect(classifyHeading("Professional Experience")).toBe("experience");
  });

  it("n'ouvre pas de rubrique sur un mot ambigu écrit en plein texte", () => {
    const cv = documentFromText("Jean Mbarga\nEXPÉRIENCE\nComptable, Cabinet Ndi, 2019 - 2023\nFormation\nau logiciel Sage pour les équipes\nCOMPÉTENCES\nSage, Excel");
    const r = extractCv(cv, REF_DATE);
    expect(r.profile.jobs).toHaveLength(1);
  });
});

describe("entrées piégées", () => {
  const timed = (f: () => void) => {
    const t = performance.now();
    f();
    return performance.now() - t;
  };

  it("motifs répétés : pas d'explosion du temps de calcul", () => {
    const traps = [
      "2019 ".repeat(5000),
      "janvier ".repeat(5000),
      "a ".repeat(20000),
      "C O M P E T E N C E S ".repeat(500),
      "01/01/2001 - ".repeat(3000),
      `${"x".repeat(50000)}@${"y".repeat(50000)}`,
      "+237 ".repeat(5000),
      "((((((((((".repeat(2000),
    ];
    for (const t of traps) {
      const ms = timed(() => extractCv(documentFromText(`Nom Prénom\nEXPÉRIENCE\n${t}\nCOMPÉTENCES\nJava`), REF_DATE));
      expect(ms, t.slice(0, 30)).toBeLessThan(3000);
    }
  });

  it("texte binaire ou vide : pas d'exception", () => {
    const bin = Array.from({ length: 20000 }, (_, i) => String.fromCharCode((i * 7919) % 65536)).join("");
    for (const t of ["", " ", "\n\n\n", bin, "\u0000".repeat(1000)]) {
      const r = extractCv(documentFromText(t), REF_DATE);
      expect(r.profile.totalExperienceYears).toBeGreaterThanOrEqual(0);
    }
  });

  it("dates absurdes ou futures : expérience bornée", () => {
    const r = extractCv(documentFromText("Nom\nEXPÉRIENCE\nDirecteur, 1901 - 2099\nStagiaire, 2030 - 2031\nComptable, 2010 - 2005"), REF_DATE);
    expect(r.profile.totalExperienceYears).toBeLessThanOrEqual(70);
    expect(r.profile.totalExperienceYears).toBeGreaterThanOrEqual(0);
  });
});
