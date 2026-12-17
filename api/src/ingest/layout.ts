// Reconstruction de la mise en page : lignes, colonnes, ordre de lecture et indice de qualité.

import type { DocumentModel, HiddenText, Line, ReadingQuality, TextItem } from "../domain/types.js";
import type { RawFlow } from "./flow.js";
import type { RawPdf } from "./pdf.js";

export const READER_VERSION = "pdf-layout-1.1.0";
/** Versions des lecteurs des formats à paragraphes (Word, OpenDocument, RTF). */
export const FLOW_READER_VERSIONS = { docx: "docx-1.0.0", odt: "odt-1.0.0", rtf: "rtf-1.0.0" } as const;
/** Toutes les versions de lecteur en cours, pour réutiliser une analyse déjà faite. */
export const CURRENT_READER_VERSIONS = [READER_VERSION, "text-1.0.0", ...Object.values(FLOW_READER_VERSIONS)];

export interface PageLines {
  width: number;
  height: number;
  columns: number;
  lines: Omit<Line, "start" | "end">[];
}

/**
 * Au-delà, le texte n'est pas analysé (un CV dense de 10 pages fait environ 40 000 caractères).
 * Borne le temps d'extraction quel que soit le document reçu.
 */
export const MAX_TEXT_CHARS = 120_000;
const TRUNCATED_REASON = `texte tronqué à ${MAX_TEXT_CHARS} caractères (document anormalement long)`;

export function buildDocumentModel(raw: RawPdf): DocumentModel {
  const hiddenText: HiddenText[] = [];
  const pages: PageLines[] = [];
  for (const [i, page] of raw.pages.entries()) {
    const visible: TextItem[] = [];
    for (const it of page.items) {
      if (it.hidden) {
        if (it.text.trim()) hiddenText.push({ text: it.text.trim(), page: i + 1, reason: it.hidden });
      } else if (it.text.trim().length > 0) {
        visible.push(it);
      }
    }
    pages.push(layoutPage(visible, page.width, page.height));
  }
  const removed = removeRunningLines(pages);

  const lines: Line[] = [];
  let text = "";
  let truncated = false;
  outer: for (const p of pages) {
    for (const l of p.lines) {
      if (text.length + l.text.length > MAX_TEXT_CHARS) {
        truncated = true;
        break outer;
      }
      const start = text.length;
      text += l.text;
      lines.push({ ...l, start, end: text.length });
      text += "\n";
    }
  }
  const quality = assessQuality(text, raw.pages.length, hiddenText);
  if (removed > 0) quality.reasons.push(`${removed} ligne(s) d'en-tête, de pied de page ou de numéro de page retirée(s)`);
  if (truncated) quality.reasons.push(TRUNCATED_REASON);
  if (raw.failedPages?.length) {
    quality.score = Math.max(0, quality.score - 0.3 * (raw.failedPages.length / raw.pages.length));
    quality.reasons.push(`page(s) abîmée(s) non lue(s) : ${raw.failedPages.join(", ")}`);
  }
  return {
    format: "pdf",
    pageCount: raw.pages.length,
    pages: pages.map((p) => ({ width: p.width, height: p.height, columns: p.columns })),
    lines,
    text,
    hiddenText: mergeHidden(hiddenText),
    quality,
    readerVersion: READER_VERSION,
  };
}

/**
 * Document à paragraphes (Word, OpenDocument, RTF) : une ligne par paragraphe ou saut de ligne,
 * avec la taille et la graisse qui aident à reconnaître les titres de rubrique.
 */
export function documentFromFlow(flow: RawFlow): DocumentModel {
  const lines: Line[] = [];
  let text = "";
  let truncated = false;
  for (const p of flow.paragraphs) {
    const t = collapseLetterSpacing(p.text);
    if (text.length + t.length > MAX_TEXT_CHARS) {
      truncated = true;
      break;
    }
    const start = text.length;
    text += t;
    lines.push({ page: 1, y: lines.length, x0: 0, x1: 0, text: t, fontSize: p.fontSize, bold: p.bold, column: 0, start, end: text.length });
    text += "\n";
  }
  const hiddenText: HiddenText[] = flow.hidden.map((h) => ({ text: h.text.slice(0, 2000), page: 1, reason: h.reason }));
  const quality = assessQuality(text, 1, hiddenText);
  if (quality.unreadable && flow.images > 0) quality.reasons.push(`${flow.images} image(s) dans le document : le CV est sans doute une image collée dans le fichier`);
  if (truncated) quality.reasons.push(TRUNCATED_REASON);
  return {
    format: flow.format,
    pageCount: 1,
    pages: [{ width: 0, height: 0, columns: 1 }],
    lines,
    text,
    hiddenText: mergeHidden(hiddenText),
    quality,
    readerVersion: FLOW_READER_VERSIONS[flow.format],
  };
}

/** Document déjà en texte (offre collée, fichier .txt) : une ligne par ligne du texte. */
export function documentFromText(input: string): DocumentModel {
  const full = input.normalize("NFC").replace(/\r\n?/g, "\n");
  const truncated = full.length > MAX_TEXT_CHARS;
  const text = truncated ? full.slice(0, MAX_TEXT_CHARS) : full;
  const lines: Line[] = [];
  let pos = 0;
  for (const raw of text.split("\n")) {
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (t) lines.push({ page: 1, y: lines.length, x0: 0, x1: 0, text: t, fontSize: 0, bold: false, column: 0, start: pos + lead, end: pos + lead + t.length });
    pos += raw.length + 1;
  }
  return {
    format: "text",
    pageCount: 1,
    pages: [{ width: 0, height: 0, columns: 1 }],
    lines,
    text,
    hiddenText: [],
    quality: {
      score: text.trim().length > 50 ? 1 : 0.3,
      reasons: [...(text.trim().length > 50 ? [] : ["texte très court"]), ...(truncated ? [TRUNCATED_REASON] : [])],
      unreadable: text.trim().length === 0,
    },
    readerVersion: "text-1.0.0",
  };
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function layoutPage(items: TextItem[], width: number, height: number): PageLines {
  if (items.length === 0) return { width, height, columns: 1, lines: [] };
  const split = findColumnSplit(items, width, height);
  if (!split) {
    return { width, height, columns: 1, lines: groupLines(items, 0) };
  }
  const band = items.filter((it) => it.y + it.height <= split.bandBottom + 0.5);
  const rest = items.filter((it) => it.y + it.height > split.bandBottom + 0.5);
  const left = rest.filter((it) => it.x + it.width / 2 < split.x);
  const right = rest.filter((it) => it.x + it.width / 2 >= split.x);
  return {
    width,
    height,
    columns: 2,
    lines: [...groupLines(band, 0), ...groupLines(left, 1), ...groupLines(right, 2)],
  };
}

/**
 * Cherche une ligne verticale que presque aucun fragment ne traverse, avec assez de texte des deux côtés.
 * Un bandeau en haut de page (nom, titre) peut traverser la séparation : il est lu en premier.
 */
function findColumnSplit(items: TextItem[], width: number, height: number): { x: number; bandBottom: number } | null {
  const totalChars = items.reduce((n, it) => n + it.text.length, 0);
  if (totalChars < 200) return null;
  let best: { x: number; bandBottom: number; balance: number } | null = null;
  for (let fx = 0.2; fx <= 0.8001; fx += 0.01) {
    const x = fx * width;
    const crossing = items.filter((it) => it.x < x - 1 && it.x + it.width > x + 1);
    let bandBottom = 0;
    if (crossing.length > 0) {
      bandBottom = Math.max(...crossing.map((it) => it.y + it.height));
      if (bandBottom > height * 0.3) continue;
    }
    const below = items.filter((it) => it.y + it.height > bandBottom + 0.5);
    let l = 0;
    let r = 0;
    for (const it of below) {
      if (it.x + it.width / 2 < x) l += it.text.length;
      else r += it.text.length;
    }
    const belowChars = l + r;
    if (belowChars < totalChars * 0.6) continue;
    const balance = Math.min(l, r) / belowChars;
    if (balance < 0.15) continue;
    // Les deux côtés doivent avoir des lignes à la même hauteur, sinon c'est une simple indentation.
    const leftYs = new Set(below.filter((it) => it.x + it.width / 2 < x).map((it) => Math.round(it.y / 4)));
    const overlap = below.filter((it) => it.x + it.width / 2 >= x && leftYs.has(Math.round(it.y / 4))).length;
    if (overlap < 3) continue;
    // La gouttière doit être vide sur une certaine largeur.
    const gap = gutterWidth(below, x);
    if (gap < 8) continue;
    if (!best || balance > best.balance + 0.02) best = { x, bandBottom, balance };
  }
  return best ? { x: best.x, bandBottom: best.bandBottom } : null;
}

function gutterWidth(items: TextItem[], x: number): number {
  let leftEdge = -Infinity;
  let rightEdge = Infinity;
  for (const it of items) {
    const mid = it.x + it.width / 2;
    if (mid < x) leftEdge = Math.max(leftEdge, Math.min(it.x + it.width, x));
    else rightEdge = Math.min(rightEdge, Math.max(it.x, x));
  }
  return rightEdge - leftEdge;
}

function groupLines(items: TextItem[], column: number): Omit<Line, "start" | "end">[] {
  const sorted = [...items].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const rows: TextItem[][] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    const ref = row?.[0];
    const tol = Math.max(2, 0.5 * Math.min(it.fontSize, ref?.fontSize ?? it.fontSize));
    if (row && ref && ref.page === it.page && Math.abs(baselineOf(ref) - baselineOf(it)) <= tol) row.push(it);
    else rows.push([it]);
  }
  const out: Omit<Line, "start" | "end">[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    // Un grand écart horizontal dans une même rangée (date alignée à droite) reste sur la même ligne,
    // séparé par plusieurs espaces pour garder la frontière visible.
    let text = "";
    let prevEnd = -Infinity;
    const sizes: number[] = [];
    let boldChars = 0;
    let chars = 0;
    for (const it of row) {
      const gap = it.x - prevEnd;
      if (text.length > 0) {
        if (gap > it.fontSize * 2.5) text = text.trimEnd() + "   ";
        else if (gap > it.fontSize * 0.15 && !text.endsWith(" ") && !it.text.startsWith(" ")) text += " ";
      }
      text += it.text;
      prevEnd = it.x + it.width;
      sizes.push(it.fontSize);
      const n = it.text.trim().length;
      chars += n;
      if (it.bold) boldChars += n;
    }
    const clean = collapseLetterSpacing(text.replace(/[ \t]+$/g, "").replace(/^\s+/, ""));
    if (!clean) continue;
    const first = row[0]!;
    out.push({
      page: first.page,
      y: first.y,
      x0: first.x,
      x1: Math.max(...row.map((r) => r.x + r.width)),
      text: clean,
      fontSize: median(sizes),
      bold: chars > 0 && boldChars / chars > 0.6,
      column,
    });
  }
  return out;
}

function baselineOf(it: TextItem): number {
  return it.y + it.fontSize;
}

function assessQuality(text: string, pages: number, hidden: HiddenText[]): ReadingQuality {
  const reasons: string[] = [];
  const visible = text.replace(/\s+/g, "");
  const n = visible.length;
  if (n < 150) {
    return {
      score: 0,
      reasons: ["presque aucun texte lisible : probablement un scan ou une image (lecture OCR prévue en phase 3)"],
      unreadable: true,
    };
  }
  let score = 1;
  const replacement = (visible.match(/[\ufffd\u0000-\u0008]/g) ?? []).length + (text.match(/\(cid:\d+\)/g) ?? []).length * 5;
  if (replacement / n > 0.01) {
    score -= Math.min(0.6, (replacement / n) * 10);
    reasons.push("caractères illisibles (encodage de police cassé)");
  }
  const perPage = n / Math.max(1, pages);
  if (perPage < 400) {
    score -= 0.2;
    reasons.push("peu de texte par page");
  }
  const tokens = text.split(/\s+/).filter(Boolean);
  const weird = tokens.filter((t) => t.length > 30 || (/^[\p{L}]+$/u.test(t) && t.length > 4 && !/[aeiouyàâäéèêëîïôöùûü]/i.test(t))).length;
  if (tokens.length > 0 && weird / tokens.length > 0.08) {
    score -= 0.3;
    reasons.push("mots collés ou découpés de façon inhabituelle");
  }
  const single = tokens.filter((t) => t.length === 1 && /\p{L}/u.test(t)).length;
  if (tokens.length > 0 && single / tokens.length > 0.25) {
    score -= 0.3;
    reasons.push("lettres espacées une par une");
  }
  if (hidden.length > 0) reasons.push(`${hidden.length} fragment(s) de texte invisible ignoré(s)`);
  score = Math.max(0, Math.min(1, score));
  return { score, reasons, unreadable: score < 0.25 };
}

function mergeHidden(h: HiddenText[]): HiddenText[] {
  const out: HiddenText[] = [];
  for (const x of h) {
    const last = out[out.length - 1];
    if (last && last.page === x.page && last.reason === x.reason) last.text += " " + x.text;
    else out.push({ ...x });
  }
  return out;
}

const PAGE_NUMBER_RE = /^(?:page|p\.?|pg)?\s*\d{1,3}\s*(?:\/|sur|of|de)\s*\d{1,3}$|^(?:page|p\.)\s*\d{1,3}$|^[-–—]?\s*\d{1,3}\s*[-–—]?$/i;

/**
 * Retire les lignes répétées en haut ou en bas des pages (nom et téléphone en en-tête,
 * « CV - Jean Dupont » en pied de page) et les numéros de page. Elles se glissaient au
 * milieu des rubriques et pouvaient couper un poste en deux.
 */
export function removeRunningLines(pages: PageLines[]): number {
  const band = (p: PageLines, l: Omit<Line, "start" | "end">) => p.height > 0 && (l.y < p.height * 0.08 || l.y > p.height * 0.9);
  const key = (t: string) => t.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const seen = new Map<string, Set<number>>();
  if (pages.length >= 2) {
    for (const [i, p] of pages.entries())
      for (const l of p.lines) {
        if (!band(p, l)) continue;
        const k = key(l.text);
        if (k.length < 2) continue;
        const set = seen.get(k) ?? new Set<number>();
        set.add(i);
        seen.set(k, set);
      }
  }
  // Nom du candidat : première ligne de la page 1 ; repris en en-tête des pages suivantes.
  const firstLine = key(pages[0]?.lines[0]?.text ?? "");
  const sizes = pages.flatMap((p) => p.lines.map((l) => l.fontSize)).filter((x) => x > 0).sort((a, b) => a - b);
  const bodySize = sizes[Math.floor(sizes.length / 2)] ?? 0;
  let removed = 0;
  for (const [i, p] of pages.entries()) {
    const before = p.lines.length;
    p.lines = p.lines.filter((l) => {
      if (!band(p, l)) return true;
      if (PAGE_NUMBER_RE.test(l.text.trim())) return false;
      if (i > 0) {
        // En-tête des pages suivantes : reprend le nom, ou petite ligne isolée sans date.
        if (firstLine.split(" ").length >= 2 && key(l.text).includes(firstLine)) return false;
        if (bodySize > 0 && l.fontSize < bodySize * 0.85 && l.text.split(/\s+/).length <= 10 && !/\b(19|20)\d\d\b/.test(l.text)) return false;
      }
      // La première occurrence reste (le nom et les coordonnées en tête de la page 1 servent).
      const where = seen.get(key(l.text));
      return !where || where.size < 2 || Math.min(...where) === i;
    });
    removed += before - p.lines.length;
  }
  return removed;
}

/**
 * « C O M P É T E N C E S » ou « E X P E R I E N C E   P R O » (lettres espacées par le
 * modèle de CV) redevient « COMPÉTENCES », « EXPERIENCE PRO ». Ne touche pas une ligne
 * normale qui contient quelques lettres isolées.
 */
export function collapseLetterSpacing(text: string): string {
  const C = "(?:\\p{L}|[&'’-])";
  if (!new RegExp(`^${C} ${C}(?: ${C})+(?: {2,}${C}(?: ${C})*)*$`, "u").test(text)) return text;
  return text
    .split(/ {2,}/)
    .map((w) => w.replace(/ /g, ""))
    .join(" ");
}
