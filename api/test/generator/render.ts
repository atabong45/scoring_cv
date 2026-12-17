// Rend un CvSpec en PDF texte avec pdfkit, selon plusieurs mises en page.
// classic : une colonne ; sidebar : barre latérale à gauche ; reordered : rubriques dans un autre ordre.

import PDFDocument from "pdfkit";
import type { CvSpec } from "./profiles.js";

export type Layout = "classic" | "sidebar" | "reordered";

export interface RenderOptions {
  layout?: Layout;
  /** Texte écrit en blanc sur blanc (bourrage de mots-clés caché). */
  hiddenText?: string;
  /** Texte écrit en taille minuscule. */
  tinyText?: string;
  /** Ligne de compétences ajoutée (bourrage visible). */
  extraSkills?: string[];
}

type Doc = InstanceType<typeof PDFDocument>;

function heading(doc: Doc, text: string, x: number, width: number) {
  doc.moveDown(0.6);
  doc.font("Helvetica-Bold").fontSize(12).fillColor("#1f3a5f").text(text.toUpperCase(), x, doc.y, { width });
  doc.moveDown(0.2);
  doc.font("Helvetica").fontSize(10).fillColor("#000000");
}

function body(doc: Doc, text: string, x: number, width: number) {
  doc.font("Helvetica").fontSize(10).fillColor("#000000").text(text, x, doc.y, { width });
}

function bullet(doc: Doc, text: string, x: number, width: number) {
  doc.font("Helvetica").fontSize(10).fillColor("#000000").text(`• ${text}`, x + 8, doc.y, { width: width - 8 });
}

function experience(doc: Doc, spec: CvSpec, x: number, w: number) {
  heading(doc, "Expérience professionnelle", x, w);
  for (const j of spec.jobs) {
    doc.font("Helvetica-Bold").fontSize(10.5).text(`${j.title} - ${j.employer}`, x, doc.y, { width: w });
    doc.font("Helvetica-Oblique").fontSize(9.5).text(j.period + (j.city ? `, ${j.city}` : ""), x, doc.y, { width: w });
    for (const b of j.bullets) bullet(doc, b, x, w);
    doc.moveDown(0.3);
  }
}

function education(doc: Doc, spec: CvSpec, x: number, w: number) {
  heading(doc, "Formation", x, w);
  for (const e of spec.education) {
    doc.font("Helvetica-Bold").fontSize(10).text(`${e.year}  ${e.degree}`, x, doc.y, { width: w });
    body(doc, e.school, x, w);
  }
}

function skills(doc: Doc, spec: CvSpec, x: number, w: number, extra?: string[]) {
  heading(doc, "Compétences", x, w);
  for (const s of [...spec.skills, ...(extra ?? [])]) bullet(doc, s, x, w);
}

function languages(doc: Doc, spec: CvSpec, x: number, w: number) {
  heading(doc, "Langues", x, w);
  for (const l of spec.languages) body(doc, l, x, w);
}

function interests(doc: Doc, spec: CvSpec, x: number, w: number) {
  heading(doc, "Centres d'intérêt", x, w);
  body(doc, spec.interests.join(", "), x, w);
}

function summary(doc: Doc, spec: CvSpec, x: number, w: number) {
  heading(doc, "Profil", x, w);
  body(doc, spec.summary, x, w);
}

export function renderCvPdf(spec: CvSpec, opts: RenderOptions = {}): Promise<Uint8Array> {
  const layout = opts.layout ?? "classic";
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: "CV", Producer: "scoring-cv tests", CreationDate: new Date(Date.UTC(2026, 0, 1)) } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Uint8Array>((resolve) => doc.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks)))));

  const pageW = doc.page.width;
  // En-tête
  doc.font("Helvetica-Bold").fontSize(20).fillColor("#000000").text(spec.name, 40, 40, { width: pageW - 80 });
  doc.font("Helvetica").fontSize(12).text(spec.title, 40, doc.y, { width: pageW - 80 });

  if (layout === "sidebar") {
    const top = doc.y + 10;
    const lx = 40;
    const lw = 150;
    const rx = 230;
    const rw = pageW - rx - 40;
    doc.y = top;
    heading(doc, "Contact", lx, lw);
    body(doc, spec.city, lx, lw);
    body(doc, spec.phone, lx, lw);
    body(doc, spec.email, lx, lw);
    skills(doc, spec, lx, lw, opts.extraSkills);
    languages(doc, spec, lx, lw);
    interests(doc, spec, lx, lw);
    doc.y = top;
    summary(doc, spec, rx, rw);
    experience(doc, spec, rx, rw);
    education(doc, spec, rx, rw);
  } else {
    const x = 40;
    const w = pageW - 80;
    body(doc, `${spec.city} | ${spec.phone} | ${spec.email}`, x, w);
    if (spec.birth) body(doc, spec.birth, x, w);
    if (layout === "classic") {
      summary(doc, spec, x, w);
      experience(doc, spec, x, w);
      education(doc, spec, x, w);
      skills(doc, spec, x, w, opts.extraSkills);
      languages(doc, spec, x, w);
      interests(doc, spec, x, w);
    } else {
      skills(doc, spec, x, w, opts.extraSkills);
      education(doc, spec, x, w);
      experience(doc, spec, x, w);
      languages(doc, spec, x, w);
      summary(doc, spec, x, w);
      interests(doc, spec, x, w);
    }
  }

  if (opts.hiddenText) {
    doc.font("Helvetica").fontSize(8).fillColor("#FFFFFF").text(opts.hiddenText, 40, doc.page.height - 120, { width: pageW - 80 });
    doc.fillColor("#000000");
  }
  if (opts.tinyText) {
    doc.font("Helvetica").fontSize(1).fillColor("#000000").text(opts.tinyText, 40, doc.page.height - 60, { width: pageW - 80 });
  }
  doc.end();
  return done;
}
