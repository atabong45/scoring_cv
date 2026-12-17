// Rend un CvSpec en PDF texte avec pdfkit, selon plusieurs mises en page.
// classic : une colonne ; sidebar : barre latérale à gauche ; reordered : rubriques dans un autre ordre.

import PDFDocument from "pdfkit";
import type { CvSpec } from "./profiles.js";

export type Layout = "classic" | "sidebar" | "reordered" | "dark_sidebar";

export interface RenderOptions {
  layout?: Layout;
  /** Texte écrit en blanc sur blanc (bourrage de mots-clés caché). */
  hiddenText?: string;
  /** Texte écrit en taille minuscule. */
  tinyText?: string;
  /** Ligne de compétences ajoutée (bourrage visible). */
  extraSkills?: string[];
  /** 2 : la formation passe en page 2, avec en-tête et pied de page répétés (« Page 1 / 2 »). */
  pages?: 1 | 2;
  /** Titres de rubriques en lettres espacées (« C O M P É T E N C E S »). */
  letterSpacedHeadings?: boolean;
}

let LETTER_SPACED = false;

type Doc = InstanceType<typeof PDFDocument>;

function heading(doc: Doc, text: string, x: number, width: number) {
  doc.moveDown(0.6);
  doc.font("Helvetica-Bold").fontSize(12).fillColor(INK.heading).text(text.toUpperCase(), x, doc.y, { width, ...(LETTER_SPACED ? { characterSpacing: 3 } : {}) });
  doc.moveDown(0.2);
  doc.font("Helvetica").fontSize(10).fillColor(INK.body);
}

// Couleurs courantes ; la barre latérale foncée les passe en blanc le temps de l'écrire.
const INK = { heading: "#1f3a5f", body: "#000000" };

function body(doc: Doc, text: string, x: number, width: number) {
  doc.font("Helvetica").fontSize(10).fillColor(INK.body).text(text, x, doc.y, { width });
}

function bullet(doc: Doc, text: string, x: number, width: number) {
  doc.font("Helvetica").fontSize(10).fillColor(INK.body).text(`• ${text}`, x + 8, doc.y, { width: width - 8 });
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
  LETTER_SPACED = Boolean(opts.letterSpacedHeadings);
  const pages = opts.pages ?? 1;
  const running = (n: number) => {
    // En-tête et pied de page répétés, hors du flux de texte.
    const y = doc.y;
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // écrire dans la marge sans déclencher une nouvelle page
    doc.font("Helvetica").fontSize(8).fillColor("#666666");
    if (n > 1) doc.text(`${spec.name} - Curriculum vitae`, 40, 15, { width: pageW - 80, align: "right", lineBreak: false });
    doc.text(`Page ${n} / ${pages}`, 40, doc.page.height - 30, { width: pageW - 80, align: "center", lineBreak: false });
    doc.fillColor(INK.body);
    doc.page.margins.bottom = bottom;
    doc.y = y;
  };
  if (pages === 2) running(1);
  // En-tête
  doc.font("Helvetica-Bold").fontSize(20).fillColor("#000000").text(spec.name, 40, 40, { width: pageW - 80 });
  doc.font("Helvetica").fontSize(12).text(spec.title, 40, doc.y, { width: pageW - 80 });

  if (layout === "dark_sidebar") {
    // Barre latérale foncée écrite en blanc, comme dans beaucoup de modèles Canva ou Word.
    const top = doc.y + 10;
    const lw = 160;
    doc.save().rect(0, top - 5, lw + 40, doc.page.height - top + 5).fill("#1f2d3d").restore();
    doc.y = top;
    INK.heading = "#ffffff";
    INK.body = "#ffffff";
    heading(doc, "Contact", 20, lw);
    body(doc, spec.city, 20, lw);
    body(doc, spec.phone, 20, lw);
    body(doc, spec.email, 20, lw);
    skills(doc, spec, 20, lw, opts.extraSkills);
    languages(doc, spec, 20, lw);
    INK.heading = "#1f3a5f";
    INK.body = "#000000";
    const rx = 230;
    const rw = pageW - rx - 40;
    doc.y = top;
    summary(doc, spec, rx, rw);
    experience(doc, spec, rx, rw);
    education(doc, spec, rx, rw);
    interests(doc, spec, rx, rw);
  } else if (layout === "sidebar") {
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
      if (pages === 2) {
        doc.addPage();
        running(2);
        doc.y = 50;
      }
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
    // Moitié droite de la page : zone blanche dans toutes les mises en page (la barre foncée est à gauche).
    doc.font("Helvetica").fontSize(8).fillColor("#FFFFFF").text(opts.hiddenText, doc.page.width / 2, doc.page.height - 120, { width: pageW / 2 - 40 });
    doc.fillColor("#000000");
  }
  if (opts.tinyText) {
    doc.font("Helvetica").fontSize(1).fillColor("#000000").text(opts.tinyText, 40, doc.page.height - 60, { width: pageW - 80 });
  }
  doc.end();
  return done;
}
