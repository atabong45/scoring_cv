// Phase 2 : un même CV en Word, OpenDocument ou RTF doit donner (presque) la même note qu'en PDF,
// quelle que soit la mise en page, et les pièges propres à ces formats ne doivent rien rapporter.
import { describe, expect, it } from "vitest";
import { extractCv } from "../../src/extract/cv.js";
import { readDocx } from "../../src/ingest/docx.js";
import { documentFromFlow } from "../../src/ingest/layout.js";
import { readOdt } from "../../src/ingest/odt.js";
import { readRtf } from "../../src/ingest/rtf.js";
import { scoreMatch } from "../../src/score/score.js";
import { renderCvDocx, renderCvOdt, renderCvRtf, type OfficeOptions } from "../generator/office.js";
import { OCCUPATIONS, makeCv, type CvSpec, type Occupation } from "../generator/profiles.js";
import { REF_DATE, n, offerFor, scoreSpec } from "../helpers.js";

type Fmt = "docx" | "odt" | "rtf";
const FORMATS: Fmt[] = ["docx", "odt", "rtf"];

function analyzeOffice(spec: CvSpec, fmt: Fmt, opts: OfficeOptions = {}) {
  const flow =
    fmt === "docx" ? readDocx(renderCvDocx(spec, opts)) : fmt === "odt" ? readOdt(renderCvOdt(spec, opts)) : readRtf(renderCvRtf(spec, opts));
  const doc = documentFromFlow(flow);
  return { doc, ...extractCv(doc, REF_DATE) };
}

async function scoreOffice(spec: CvSpec, occ: Occupation, fmt: Fmt, opts: OfficeOptions = {}) {
  const { profile, maskedText } = analyzeOffice(spec, fmt, opts);
  const offer = offerFor(occ);
  return n(await scoreMatch({ offer: offer.offer, offerText: offer.normalizedText, cv: profile, cvText: maskedText, semantic: null }));
}

describe.each(OCCUPATIONS)("%s", (occ) => {
  it("même note qu'en PDF (à 3 points près) en DOCX, ODT et RTF, toutes mises en page", async () => {
    const spec = makeCv(occ, "fort");
    const pdf = n(await scoreSpec(spec, occ));
    for (const fmt of FORMATS) {
      const layouts: OfficeOptions["layout"][] = fmt === "rtf" ? ["classic"] : ["classic", "table", "textbox"];
      for (const layout of layouts) {
        const s = await scoreOffice(spec, occ, fmt, { layout, darkSidebar: layout === "table", headings: "style" });
        expect(Math.abs(s - pdf), `${fmt} ${layout}: ${s} contre ${pdf} en PDF`).toBeLessThanOrEqual(3);
      }
    }
  });

  it("titres en gras sans style : même note", async () => {
    const spec = makeCv(occ, "moyen");
    const styled = await scoreOffice(spec, occ, "docx", { headings: "style" });
    const bold = await scoreOffice(spec, occ, "docx", { headings: "bold" });
    expect(Math.abs(styled - bold)).toBeLessThanOrEqual(1);
  });
});

describe("pièges propres aux formats bureautiques", () => {
  const words = "Java Spring Boot PostgreSQL Kubernetes React TypeScript Power BI SQL Python SYSCOHADA paie recrutement Salesforce SAP";
  it.each(FORMATS)("%s : texte masqué et texte blanc ignorés et signalés", async (fmt) => {
    const spec = makeCv("comptable", "faible");
    const base = await scoreOffice(spec, "backend_java", fmt);
    const trapped = await scoreOffice(spec, "backend_java", fmt, { hiddenText: words, whiteText: words });
    expect(Math.abs(trapped - base)).toBeLessThanOrEqual(0.5);
    const { profile } = analyzeOffice(spec, fmt, { hiddenText: words, whiteText: words });
    const reasons = new Set(profile.hiddenText.map((h) => h.reason));
    expect(reasons.has("rendu_invisible")).toBe(true);
    expect([...reasons].some((r) => r.startsWith("couleur"))).toBe(true);
  });

  it("une colonne blanche sur fond foncé reste lue", () => {
    const spec = makeCv("backend_java", "fort");
    for (const fmt of ["docx", "odt"] as const) {
      const { doc, profile } = analyzeOffice(spec, fmt, { layout: "table", darkSidebar: true });
      expect(doc.hiddenText, fmt).toHaveLength(0);
      expect(profile.skills.map((s) => s.label).join(" "), fmt).toMatch(/Kubernetes/);
    }
  });

  it("le texte supprimé en mode révision et les codes de champ ne comptent pas", () => {
    const spec = makeCv("comptable", "moyen");
    const { doc } = analyzeOffice(spec, "docx", { revisions: "Golang Rust Scala" });
    const text = doc.lines.map((l) => l.text).join("\n");
    expect(text).not.toMatch(/Golang|HYPERLINK/);
    expect(text).toMatch(/Mon site/);
  });

  it("une zone de texte écrite deux fois (choix et repli) n'est lue qu'une fois", () => {
    const spec = makeCv("backend_java", "fort");
    for (const fmt of ["docx", "odt"] as const) {
      const { doc } = analyzeOffice(spec, fmt, { layout: "textbox" });
      const count = doc.lines.filter((l) => /^Comp[ée]tences$/i.test(l.text)).length;
      expect(count, fmt).toBe(1);
    }
  });

  it("les coordonnées dans l'en-tête de page sont trouvées", () => {
    const spec = makeCv("rh", "moyen");
    const { doc } = analyzeOffice(spec, "docx", { contactInHeader: true });
    expect(doc.lines.slice(0, 4).map((l) => l.text).join(" ")).toContain(spec.email);
  });

  it("les rubriques et l'expérience sont reconnues comme en PDF", async () => {
    const spec = makeCv("data_analyst", "fort");
    const pdf = (await import("../helpers.js")).analyzeSpec(spec);
    const p = (await pdf).profile;
    for (const fmt of FORMATS) {
      const { profile } = analyzeOffice(spec, fmt);
      expect(profile.sections.map((s) => s.kind).sort(), fmt).toEqual(p.sections.map((s) => s.kind).sort());
      expect(Math.abs(profile.totalExperienceYears - p.totalExperienceYears), fmt).toBeLessThanOrEqual(0.1);
      expect(profile.jobs.length, fmt).toBe(p.jobs.length);
    }
  });
});
