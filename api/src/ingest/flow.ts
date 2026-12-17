// Texte « en flux » des formats à paragraphes (Word, OpenDocument, RTF).
//
// Contrairement au PDF, ces formats donnent directement les paragraphes dans l'ordre de
// lecture, avec leur style. Chaque lecteur remplit un FlowBuilder ; la mise en page commune
// (layout.ts) en fait ensuite le même modèle de document que pour un PDF.

import type { HiddenReason } from "../domain/types.js";
import { cleanGlyphs, contrast, luminance } from "./pdf.js";

export interface FlowPara {
  text: string;
  /** Taille de police en points (0 si inconnue). */
  fontSize: number;
  bold: boolean;
  /** Paragraphe de style titre (Titre 1, Heading 2, niveau de plan...). */
  heading: boolean;
  /** Élément de liste à puces ou numérotée. */
  list: boolean;
}

export interface RawFlow {
  format: "docx" | "odt" | "rtf";
  paragraphs: FlowPara[];
  hidden: { text: string; reason: HiddenReason }[];
  /** Images rencontrées (un document fait seulement d'images est probablement un scan). */
  images: number;
}

export interface RunStyle {
  size: number;
  bold: boolean;
  hidden?: HiddenReason;
}

/** Au-delà, la lecture s'arrête : la mise en page tronquera de toute façon à 120 000 caractères. */
const MAX_FLOW_CHARS = 400_000;

export class FlowBuilder {
  readonly flow: RawFlow;
  private lines: { text: string; size: number; bold: boolean }[][] = [[]];
  private hiddenBuf: { text: string; reason: HiddenReason } | null = null;
  private chars = 0;

  constructor(format: RawFlow["format"]) {
    this.flow = { format, paragraphs: [], hidden: [], images: 0 };
  }

  get full(): boolean {
    return this.chars > MAX_FLOW_CHARS;
  }

  add(text: string, style: RunStyle): void {
    if (!text || this.full) return;
    this.chars += text.length;
    if (style.hidden) {
      if (this.hiddenBuf && this.hiddenBuf.reason === style.hidden) this.hiddenBuf.text += text;
      else {
        this.flushHidden();
        this.hiddenBuf = { text, reason: style.hidden };
      }
      return;
    }
    this.lines[this.lines.length - 1]!.push({ text, size: style.size, bold: style.bold });
  }

  lineBreak(): void {
    if (this.lines[this.lines.length - 1]!.length) this.lines.push([]);
  }

  /** Termine le paragraphe en cours (une ligne par saut de ligne manuel). */
  endParagraph(opts: { heading?: boolean; list?: boolean } = {}): void {
    this.flushHidden();
    let first = true;
    for (const segs of this.lines) {
      const text = normalizeFlowText(segs.map((s) => s.text).join(""));
      if (!text) continue;
      let letters = 0;
      let boldLetters = 0;
      const bySize = new Map<number, number>();
      for (const s of segs) {
        const n = (s.text.match(/\p{L}/gu) ?? []).length;
        letters += n;
        if (s.bold) boldLetters += n;
        bySize.set(s.size, (bySize.get(s.size) ?? 0) + n);
      }
      let fontSize = 0;
      let best = -1;
      for (const [size, n] of bySize) if (n > best) [fontSize, best] = [size, n];
      const list = Boolean(opts.list) && first;
      this.flow.paragraphs.push({
        text: list && !/^[•▪●◦■\-–*]\s/.test(text) ? `• ${text}` : text,
        fontSize,
        bold: Boolean(opts.heading) || (letters > 0 && boldLetters === letters),
        heading: Boolean(opts.heading),
        list,
      });
      first = false;
    }
    this.lines = [[]];
  }

  private flushHidden(): void {
    if (!this.hiddenBuf) return;
    const t = normalizeFlowText(this.hiddenBuf.text);
    if (t) this.flow.hidden.push({ text: t, reason: this.hiddenBuf.reason });
    this.hiddenBuf = null;
  }
}

export function normalizeFlowText(s: string): string {
  return cleanGlyphs(s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "").normalize("NFC"))
    .replace(/\t/g, "  ")
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000\r\n\v\f]/g, " ")
    .replace(/ {3,}/g, "  ")
    .trim();
}

/** Couleur « RRGGBB » vers composantes, ou undefined (auto, thème, valeur invalide). */
export function parseHex(v: string | undefined): [number, number, number] | undefined {
  if (!v) return undefined;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(v.trim());
  if (!m) return undefined;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Texte invisible d'après sa couleur et celle du fond (blanc si inconnu). */
export function hiddenByColor(text: [number, number, number] | undefined, background: [number, number, number] | undefined): HiddenReason | undefined {
  if (!text) return undefined;
  const bg = background ?? [255, 255, 255];
  if (contrast(luminance(text), luminance(bg)) >= 1.25) return undefined;
  return luminance(text) > 0.9 ? "couleur_blanche" : "couleur_du_fond";
}
