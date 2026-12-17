// Lecture d'un PDF texte avec pdf.js : chaque fragment garde sa position, sa police,
// sa graisse et sa taille. La couleur de remplissage est suivie dans la liste des opérations
// pour repérer le texte blanc (mots-clés cachés).

import { createRequire } from "node:module";
import path from "node:path";
import type { TextItem, HiddenReason } from "../domain/types.js";

const require = createRequire(import.meta.url);

export interface RawPdf {
  pages: { width: number; height: number; items: TextItem[] }[];
  /** Pages abîmées qui n'ont pas pu être lues (numéros à partir de 1) ; le reste du document est gardé. */
  failedPages?: number[];
}

export class PdfReadError extends Error {
  constructor(
    message: string,
    readonly code: "chiffre" | "corrompu" | "trop_de_pages" | "delai_depasse" | "trop_lourd",
  ) {
    super(message);
  }
}

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjsPromise: Promise<PdfJs> | undefined;
function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjsPromise;
}

const STANDARD_FONTS = path.join(path.dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts") + path.sep;

export async function readPdf(data: Uint8Array, opts: { maxPages?: number } = {}): Promise<RawPdf> {
  const pdfjs = await loadPdfJs();
  const maxPages = opts.maxPages ?? 20;
  let doc: Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(data),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      standardFontDataUrl: STANDARD_FONTS,
      verbosity: 0,
    }).promise;
  } catch (err) {
    const name = (err as { name?: string }).name ?? "";
    if (name === "PasswordException") throw new PdfReadError("PDF protégé par mot de passe", "chiffre");
    throw new PdfReadError(`PDF illisible : ${(err as Error).message}`, "corrompu");
  }
  if (doc.numPages > maxPages) {
    await doc.destroy();
    throw new PdfReadError(`Le document a ${doc.numPages} pages, la limite est ${maxPages}`, "trop_de_pages");
  }

  const ops = pdfjs.OPS;
  const pages: RawPdf["pages"] = [];
  const failedPages: number[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      try {
        pages.push(await readPage(doc, n, ops));
      } catch {
        // Une page abîmée ne fait pas perdre les autres.
        failedPages.push(n);
        pages.push({ width: 0, height: 0, items: [] });
      }
    }
  } finally {
    await doc.destroy();
  }
  if (failedPages.length === pages.length) throw new PdfReadError("PDF illisible : aucune page n'a pu être lue", "corrompu");
  return failedPages.length ? { pages, failedPages } : { pages };
}

type PdfDoc = Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;

async function readPage(doc: PdfDoc, n: number, ops: PdfJs["OPS"]): Promise<RawPdf["pages"][number]> {
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale: 1 });
  const width = viewport.width;
  const height = viewport.height;
  // La liste des opérations charge les polices (graisse) et donne les couleurs.
  const opList = await page.getOperatorList();
  const paint = buildPaintStream(opList.fnArray, opList.argsArray, ops);
  const content = await page.getTextContent();

  const items: TextItem[] = [];
  let streamPos = 0;
  let aligned = paint.chars.length > 0;
  for (const raw of content.items) {
    if (!("str" in raw)) continue;
    const str = cleanGlyphs(raw.str.normalize("NFC"));
    const t = raw.transform as number[];
    const fontSize = Math.hypot(t[2] ?? 0, t[3] ?? 0) || Math.abs(t[3] ?? 0) || raw.height;
    // Couleurs des caractères de ce fragment, retrouvées dans la liste des opérations.
    let hiddenByColor: HiddenReason | undefined;
    const rawChars = [...raw.str.replace(/\s+/g, "")];
    if (aligned && rawChars.length > 0) {
      const span: PaintChar[] = [];
      for (const ch of rawChars) {
        const entry = paint.chars[streamPos];
        if (!entry || !sameChar(entry.ch, ch)) {
          aligned = false; // alignement perdu : on renonce à la couleur pour la suite de la page
          break;
        }
        span.push(entry);
        streamPos++;
      }
      if (aligned) hiddenByColor = judgeColor(span, paint.backgrounds, t[4] ?? 0, t[5] ?? 0, raw.width, fontSize);
    }
    if (str.length === 0) continue;
    const font = page.commonObjs.has(raw.fontName) ? (page.commonObjs.get(raw.fontName) as { name?: string; bold?: boolean; black?: boolean; italic?: boolean }) : undefined;
    const fontName = font?.name ?? raw.fontName;
    const bold = Boolean(font?.bold || font?.black || /bold|black|heavy|semibold|demi/i.test(fontName));
    const italic = Boolean(font?.italic || /italic|oblique/i.test(fontName));
    const x = t[4] ?? 0;
    const baseline = t[5] ?? 0;
    const y = height - baseline - fontSize;
    const item: TextItem = {
      text: str,
      page: n,
      x,
      y,
      width: raw.width,
      height: fontSize,
      fontSize,
      fontName,
      bold,
      italic,
    };
    const hidden = hiddenByColor ?? hiddenByGeometry(item, width, height);
    if (hidden) item.hidden = hidden;
    items.push(item);
  }
  page.cleanup();
  return { width, height, items };
}

function sameChar(a: string, b: string): boolean {
  if (a === b) return true;
  return a.normalize("NFKC") === b.normalize("NFKC");
}

function hiddenByGeometry(item: TextItem, width: number, height: number): HiddenReason | undefined {
  if (item.text.trim().length === 0) return undefined;
  if (item.fontSize < 3) return "taille_minuscule";
  if (item.x > width || item.x + item.width < 0 || item.y > height || item.y + item.fontSize < 0) return "hors_page";
  return undefined;
}

export interface PaintChar {
  ch: string;
  /** Couleur de remplissage (0 à 255). */
  rgb: [number, number, number];
  invisible: boolean;
  /** Nombre de fonds peints avant ce caractère (seuls ceux-là peuvent être dessous). */
  bgCount: number;
}

export interface Background {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Luminance relative (0 noir, 1 blanc) ; null pour une image, dont on ne connaît pas la couleur. */
  lum: number | null;
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function mul(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function box(m: Matrix, x0: number, y0: number, x1: number, y1: number): { x0: number; y0: number; x1: number; y1: number } {
  const pts = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ].map(([x, y]) => [m[0] * x! + m[2] * y! + m[4], m[1] * x! + m[3] * y! + m[5]]);
  const xs = pts.map((p) => p[0]!);
  const ys = pts.map((p) => p[1]!);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Rapport de contraste WCAG entre deux luminances (1 = identiques, 21 = noir sur blanc). */
function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const MAX_BACKGROUNDS = 5000;

/**
 * Parcourt la liste des opérations de la page : couleur de remplissage, mode de rendu, matrice
 * de transformation et surfaces peintes (rectangles remplis, images). Renvoie, pour chaque
 * caractère non blanc affiché, sa couleur et les fonds déjà peints à ce moment-là.
 *
 * C'est ce qui permet de lire le texte blanc d'une barre latérale foncée (très courant dans
 * les modèles de CV) tout en écartant le texte blanc sur fond blanc (mots-clés cachés).
 */
export function buildPaintStream(fnArray: number[], argsArray: unknown[], OPS: Record<string, number>): { chars: PaintChar[]; backgrounds: Background[] } {
  const chars: PaintChar[] = [];
  const backgrounds: Background[] = [];
  let fill: [number, number, number] = [0, 0, 0];
  let renderMode = 0;
  let ctm: Matrix = IDENTITY;
  let path: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const stack: { fill: [number, number, number]; renderMode: number; ctm: Matrix }[] = [];
  const formStack: Matrix[] = [];
  const fillOps = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].filter((x) => x !== undefined));
  const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObject].filter((x) => x !== undefined));
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]!;
    const args = argsArray[i] as unknown[] | null;
    if (fn === OPS.save) {
      stack.push({ fill: [...fill], renderMode, ctm });
    } else if (fn === OPS.restore) {
      const s = stack.pop();
      if (s) {
        fill = s.fill;
        renderMode = s.renderMode;
        ctm = s.ctm;
      }
    } else if (fn === OPS.transform) {
      const a = (args ?? []).map(Number);
      if (a.length === 6 && a.every(Number.isFinite)) ctm = mul(ctm, a as Matrix);
    } else if (fn === OPS.paintFormXObjectBegin) {
      formStack.push(ctm);
      const m = args?.[0] as ArrayLike<number> | null | undefined;
      if (m && m.length === 6) ctm = mul(ctm, Array.from(m, Number) as Matrix);
    } else if (fn === OPS.paintFormXObjectEnd) {
      ctm = formStack.pop() ?? ctm;
    } else if (fn === OPS.setFillRGBColor) {
      const a = args?.[0] as ArrayLike<number> | undefined;
      const c = args && args.length >= 3 ? (args as number[]) : a;
      if (c && c.length >= 3) fill = [Number(c[0]), Number(c[1]), Number(c[2])];
    } else if (fn === OPS.setTextRenderingMode) {
      renderMode = Number(args?.[0] ?? 0);
    } else if (fn === OPS.constructPath) {
      const mm = args?.[2] as ArrayLike<number> | undefined;
      path = mm && mm.length === 4 && Number.isFinite(mm[0]) ? box(ctm, mm[0]!, mm[1]!, mm[2]!, mm[3]!) : null;
    } else if (fillOps.has(fn)) {
      if (path && backgrounds.length < MAX_BACKGROUNDS && path.x1 - path.x0 > 2 && path.y1 - path.y0 > 2) backgrounds.push({ ...path, lum: luminance(fill) });
      path = null;
    } else if (imageOps.has(fn)) {
      if (backgrounds.length < MAX_BACKGROUNDS) backgrounds.push({ ...box(ctm, 0, 0, 1, 1), lum: null });
    } else if (fn === OPS.showText || fn === OPS.showSpacedText) {
      const glyphs = (args?.[0] ?? []) as unknown[];
      const invisible = renderMode === 3 || renderMode === 7;
      for (const g of glyphs) {
        if (g && typeof g === "object" && "unicode" in g) {
          const u = String((g as { unicode: string }).unicode);
          for (const ch of u.replace(/\s+/g, "")) chars.push({ ch, rgb: fill, invisible, bgCount: backgrounds.length });
        }
      }
    }
  }
  return { chars, backgrounds };
}

/**
 * Le texte est-il lisible à l'œil ? On compare sa couleur à celle du fond le plus récent
 * peint sous lui (la page blanche à défaut). Un contraste quasi nul signale un texte caché.
 * Sur une image, on ne sait pas : le texte est gardé.
 */
export function judgeColor(span: PaintChar[], backgrounds: Background[], x: number, baseline: number, width: number, fontSize: number): HiddenReason | undefined {
  if (span.length === 0) return undefined;
  const invisible = span.filter((c) => c.invisible).length;
  if (invisible * 2 > span.length) return "rendu_invisible";
  const ref = span[Math.floor(span.length / 2)]!;
  const textLum = luminance(ref.rgb);
  const cx = x + Math.max(0, width) / 2;
  const cy = baseline + fontSize * 0.3;
  let bgLum = 1; // page blanche
  for (let i = Math.min(ref.bgCount, backgrounds.length) - 1; i >= 0; i--) {
    const b = backgrounds[i]!;
    if (cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1) {
      if (b.lum === null) return undefined;
      bgLum = b.lum;
      break;
    }
  }
  if (contrast(textLum, bgLum) >= 1.25) return undefined;
  return bgLum > 0.9 && textLum > 0.9 ? "couleur_blanche" : "couleur_du_fond";
}

/**
 * Nettoie les glyphes : ligatures (ﬁ, ﬂ) développées, icônes des polices de pictogrammes
 * (zone Unicode privée, Font Awesome...) remplacées par une espace, caractères de contrôle retirés.
 */
export function cleanGlyphs(s: string): string {
  return s
    .replace(/[\ufb00-\ufb06]/g, (c) => c.normalize("NFKC"))
    .replace(/[\ue000-\uf8ff]|[\u{f0000}-\u{ffffd}]|[\u{100000}-\u{10fffd}]/gu, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b-\u200d\u2060\ufeff]/g, "");
}
