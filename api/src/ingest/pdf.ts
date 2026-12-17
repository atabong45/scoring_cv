// Lecture d'un PDF texte avec pdf.js : chaque fragment garde sa position, sa police,
// sa graisse et sa taille. La couleur de remplissage est suivie dans la liste des opérations
// pour repérer le texte blanc (mots-clés cachés).

import { createRequire } from "node:module";
import path from "node:path";
import type { TextItem, HiddenReason } from "../domain/types.js";

const require = createRequire(import.meta.url);

export interface RawPdf {
  pages: { width: number; height: number; items: TextItem[] }[];
}

export class PdfReadError extends Error {
  constructor(
    message: string,
    readonly code: "chiffre" | "corrompu" | "trop_de_pages",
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
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const width = viewport.width;
      const height = viewport.height;
      // La liste des opérations charge les polices (graisse) et donne les couleurs.
      const opList = await page.getOperatorList();
      const colorStream = buildColorStream(opList.fnArray, opList.argsArray, ops);
      const content = await page.getTextContent();

      const items: TextItem[] = [];
      let streamPos = 0;
      let aligned = colorStream !== null;
      for (const raw of content.items) {
        if (!("str" in raw)) continue;
        const str = raw.str.normalize("NFC");
        const t = raw.transform as number[];
        const fontSize = Math.hypot(t[2] ?? 0, t[3] ?? 0) || Math.abs(t[3] ?? 0) || raw.height;
        let hiddenByColor: HiddenReason | undefined;
        if (aligned && colorStream) {
          const chars = [...str.replace(/\s+/g, "")];
          let hiddenCount = 0;
          let reason: HiddenReason | undefined;
          for (const ch of chars) {
            const entry = colorStream[streamPos];
            if (!entry || !sameChar(entry.ch, ch)) {
              aligned = false; // alignement perdu : on renonce à la couleur pour la suite de la page
              break;
            }
            if (entry.hidden) {
              hiddenCount++;
              reason = entry.hidden;
            }
            streamPos++;
          }
          if (aligned && chars.length > 0 && hiddenCount * 2 > chars.length) hiddenByColor = reason;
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
      pages.push({ width, height, items });
      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }
  return { pages };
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

interface ColorChar {
  ch: string;
  hidden?: HiddenReason;
}

/**
 * Suit la couleur de remplissage et le mode de rendu du texte opération par opération,
 * et renvoie, pour chaque caractère non blanc affiché, s'il est invisible.
 */
function buildColorStream(fnArray: number[], argsArray: unknown[], OPS: Record<string, number>): ColorChar[] | null {
  const out: ColorChar[] = [];
  let fill: [number, number, number] = [0, 0, 0];
  let renderMode = 0;
  const stack: { fill: [number, number, number]; renderMode: number }[] = [];
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i] as unknown[] | null;
    switch (fn) {
      case OPS.save:
        stack.push({ fill: [...fill], renderMode });
        break;
      case OPS.restore: {
        const s = stack.pop();
        if (s) {
          fill = s.fill;
          renderMode = s.renderMode;
        }
        break;
      }
      case OPS.setFillRGBColor: {
        const a = args?.[0] as ArrayLike<number> | undefined;
        const c = args && args.length >= 3 ? (args as number[]) : a;
        if (c && c.length >= 3) fill = [Number(c[0]), Number(c[1]), Number(c[2])];
        break;
      }
      case OPS.setTextRenderingMode:
        renderMode = Number(args?.[0] ?? 0);
        break;
      case OPS.showText:
      case OPS.showSpacedText: {
        const glyphs = (args?.[0] ?? []) as unknown[];
        const white = fill[0] >= 245 && fill[1] >= 245 && fill[2] >= 245;
        const invisible = renderMode === 3 || renderMode === 7;
        const hidden: HiddenReason | undefined = invisible ? "rendu_invisible" : white ? "couleur_blanche" : undefined;
        for (const g of glyphs) {
          if (g && typeof g === "object" && "unicode" in g) {
            const u = String((g as { unicode: string }).unicode);
            for (const ch of u.replace(/\s+/g, "")) out.push(hidden ? { ch, hidden } : { ch });
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return out;
}
