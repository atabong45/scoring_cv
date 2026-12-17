// Lecture d'un document Word (.docx, WordprocessingML).
//
// On lit le corps du document dans l'ordre : paragraphes, tableaux (cellule par cellule,
// ce qui rend une mise en page à deux colonnes faite avec un tableau dans le bon ordre),
// zones de texte (souvent la colonne latérale des modèles de CV) et en-têtes de page.
// Sont ignorés : le texte supprimé en mode révision, les codes de champ, les notes de bas
// de page, et la seconde copie des zones de texte que Word écrit pour les anciennes versions.
// Le texte masqué, minuscule ou de la couleur du fond est écarté et signalé, comme pour un PDF.

import { ReadError } from "./errors.js";
import { FlowBuilder, hiddenByColor, parseHex, type RawFlow, type RunStyle } from "./flow.js";
import { child, children, findAll, parseXml, type XNode } from "./xml.js";
import { ZipArchive } from "./zip.js";

interface RProps {
  bold?: boolean;
  size?: number;
  vanish?: boolean;
  color?: string;
  background?: string;
}

interface StyleDef {
  type: string;
  name: string;
  basedOn?: string;
  rPr: RProps;
  outline?: number;
  list: boolean;
}

const HIGHLIGHT: Record<string, string> = {
  black: "000000", white: "FFFFFF", yellow: "FFFF00", green: "00FF00", cyan: "00FFFF", magenta: "FF00FF",
  blue: "0000FF", red: "FF0000", darkBlue: "000080", darkCyan: "008080", darkGreen: "008000",
  darkMagenta: "800080", darkRed: "800000", darkYellow: "808000", darkGray: "808080", lightGray: "C0C0C0",
};

function onOff(node: XNode | undefined): boolean | undefined {
  if (!node) return undefined;
  const v = node.a["w:val"];
  return !(v === "0" || v === "false" || v === "off");
}

function fill(shd: XNode | undefined): string | undefined {
  const f = shd?.a["w:fill"];
  return f && f !== "auto" ? f : undefined;
}

function parseRPr(rPr: XNode | undefined): RProps {
  if (!rPr) return {};
  const out: RProps = {};
  const b = onOff(child(rPr, "w:b"));
  if (b !== undefined) out.bold = b;
  const sz = Number(child(rPr, "w:sz")?.a["w:val"]);
  if (Number.isFinite(sz) && sz > 0) out.size = sz / 2;
  const v = onOff(child(rPr, "w:vanish")) ?? onOff(child(rPr, "w:specVanish"));
  if (v !== undefined) out.vanish = v;
  const color = child(rPr, "w:color")?.a["w:val"];
  if (color && color !== "auto") out.color = color;
  const hl = child(rPr, "w:highlight")?.a["w:val"];
  const bg = fill(child(rPr, "w:shd")) ?? (hl && hl !== "none" ? HIGHLIGHT[hl] : undefined);
  if (bg) out.background = bg;
  return out;
}

function merge(...layers: RProps[]): RProps {
  const out: RProps = {};
  for (const l of layers) {
    for (const k of Object.keys(l) as (keyof RProps)[]) {
      if (l[k] !== undefined) (out as Record<string, unknown>)[k] = l[k];
    }
  }
  return out;
}

class Styles {
  readonly defs = new Map<string, StyleDef>();
  defaults: RProps = { size: 10 };
  defaultParagraph?: string;

  constructor(root: XNode | undefined) {
    if (!root) return;
    const dd = child(root, "w:docDefaults");
    const rd = dd && child(child(dd, "w:rPrDefault") ?? dd, "w:rPr");
    this.defaults = merge(this.defaults, parseRPr(rd));
    for (const s of children(root, "w:style")) {
      const id = s.a["w:styleId"];
      if (!id) continue;
      const pPr = child(s, "w:pPr");
      const outline = Number(child(pPr ?? s, "w:outlineLvl")?.a["w:val"]);
      this.defs.set(id, {
        type: s.a["w:type"] ?? "paragraph",
        name: child(s, "w:name")?.a["w:val"] ?? id,
        basedOn: child(s, "w:basedOn")?.a["w:val"],
        rPr: parseRPr(child(s, "w:rPr")),
        outline: Number.isFinite(outline) ? outline : undefined,
        list: Boolean(pPr && child(pPr, "w:numPr")),
      });
      if (s.a["w:type"] === "paragraph" && ["1", "true", "on"].includes(s.a["w:default"] ?? "")) {
        this.defaultParagraph = id;
      }
    }
  }

  /** Chaîne d'héritage d'un style, du plus général au plus précis (bornée contre les boucles). */
  chain(id: string | undefined): StyleDef[] {
    const out: StyleDef[] = [];
    const seen = new Set<string>();
    let cur = id;
    while (cur && !seen.has(cur) && out.length < 20) {
      seen.add(cur);
      const d = this.defs.get(cur);
      if (!d) break;
      out.unshift(d);
      cur = d.basedOn;
    }
    return out;
  }

  rProps(id: string | undefined): RProps {
    return merge(...this.chain(id).map((d) => d.rPr));
  }

  paragraphInfo(id: string | undefined): { heading: boolean; list: boolean } {
    const chain = this.chain(id ?? this.defaultParagraph);
    const heading = chain.some((d) => d.outline !== undefined && d.outline >= 0 && d.outline <= 8) || chain.some((d) => /^(heading|titre|title|titel|titulo|título)\b/i.test(d.name));
    return { heading, list: chain.some((d) => d.list) };
  }
}

function relTargets(zip: ZipArchive, relsPath: string, typeSuffix: string): string[] {
  const xml = zip.readText(relsPath, 2 * 1024 * 1024);
  if (!xml) return [];
  const root = parseXml(xml);
  const out: string[] = [];
  for (const r of root.c) {
    if (typeof r === "string") continue;
    const type = r.a["Type"] ?? "";
    const target = r.a["Target"];
    if (target && type.endsWith(typeSuffix) && r.a["TargetMode"] !== "External") out.push(target);
  }
  return out;
}

function joinPath(dir: string, target: string): string {
  const parts = (target.startsWith("/") ? target.slice(1) : `${dir}${target}`).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}

export function readDocx(data: Uint8Array): RawFlow {
  const zip = new ZipArchive(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  const main = joinPath("", relTargets(zip, "_rels/.rels", "/officeDocument")[0] ?? "word/document.xml");
  const dir = main.includes("/") ? main.slice(0, main.lastIndexOf("/") + 1) : "";
  const xml = zip.readText(main);
  if (xml === undefined) throw new ReadError("Document Word illisible : contenu principal absent", "corrompu");
  const doc = parseXml(xml);
  const relsPath = `${dir}_rels/${main.slice(dir.length)}.rels`;
  const stylesTarget = relTargets(zip, relsPath, "/styles")[0];
  const stylesXml = zip.readText(stylesTarget ? joinPath(dir, stylesTarget) : `${dir}styles.xml`);
  const styles = new Styles(stylesXml ? parseXml(stylesXml) : undefined);

  const out = new FlowBuilder("docx");
  const pageBg = child(doc, "w:background")?.a["w:color"];
  const reader = new DocxReader(styles, out, pageBg && pageBg !== "auto" ? pageBg : undefined);

  // En-têtes de page (souvent les coordonnées) : une seule fois, sans doublons entre en-têtes.
  const seenHeader = new Set<string>();
  for (const target of relTargets(zip, relsPath, "/header").slice(0, 6)) {
    const hx = zip.readText(joinPath(dir, target), 4 * 1024 * 1024);
    if (!hx) continue;
    const tmp = new FlowBuilder("docx");
    new DocxReader(styles, tmp, undefined).block(parseXml(hx), undefined);
    for (const p of tmp.flow.paragraphs) {
      if (seenHeader.has(p.text)) continue;
      seenHeader.add(p.text);
      out.flow.paragraphs.push(p);
    }
    out.flow.hidden.push(...tmp.flow.hidden);
  }

  const body = child(doc, "w:body");
  if (!body) throw new ReadError("Document Word illisible : corps du document absent", "corrompu");
  reader.block(body, undefined);
  return out.flow;
}

class DocxReader {
  constructor(
    private readonly styles: Styles,
    private readonly out: FlowBuilder,
    private readonly pageBg: string | undefined,
  ) {}

  /** Contenu de niveau bloc : paragraphes, tableaux, contrôles de contenu. */
  block(node: XNode, bg: string | undefined): void {
    for (const x of node.c) {
      if (typeof x === "string" || this.out.full) continue;
      switch (x.n) {
        case "w:p":
          this.paragraph(x, bg);
          break;
        case "w:tbl":
          this.table(x, bg);
          break;
        case "w:sdt":
          this.block(child(x, "w:sdtContent") ?? x, bg);
          break;
        case "w:customXml":
        case "w:ins":
        case "w:moveTo":
        case "w:sdtContent":
          this.block(x, bg);
          break;
        case "mc:AlternateContent":
          this.block(pickAlternate(x), bg);
          break;
        default:
          break;
      }
    }
  }

  private table(tbl: XNode, bg: string | undefined): void {
    for (const tr of rows(tbl)) {
      for (const tc of children(tr, "w:tc")) {
        const cellBg = fill(child(child(tc, "w:tcPr") ?? tc, "w:shd")) ?? bg;
        this.block(tc, cellBg);
      }
    }
  }

  private paragraph(p: XNode, bg: string | undefined): void {
    const pPr = child(p, "w:pPr");
    const styleId = child(pPr ?? p, "w:pStyle")?.a["w:val"];
    const info = this.styles.paragraphInfo(styleId);
    const outline = Number(child(pPr ?? p, "w:outlineLvl")?.a["w:val"]);
    const numId = child(child(pPr ?? p, "w:numPr") ?? p, "w:numId")?.a["w:val"];
    const heading = info.heading || (Number.isFinite(outline) && outline >= 0 && outline <= 8);
    const list = numId !== undefined ? numId !== "0" : info.list;
    const paraBg = fill(child(pPr ?? p, "w:shd")) ?? bg;
    const base = merge(this.styles.defaults, this.styles.rProps(styleId ?? this.styles.defaultParagraph));
    const boxes: XNode[] = [];
    this.inline(p, base, paraBg, boxes);
    this.out.endParagraph({ heading, list });
    for (const box of boxes) this.block(box, undefined);
  }

  private inline(node: XNode, base: RProps, bg: string | undefined, boxes: XNode[]): void {
    for (const x of node.c) {
      if (typeof x === "string") continue;
      switch (x.n) {
        case "w:r":
          this.run(x, base, bg, boxes);
          break;
        case "w:hyperlink":
        case "w:ins":
        case "w:moveTo":
        case "w:smartTag":
        case "w:customXml":
        case "w:fldSimple":
        case "w:sdtContent":
        case "w:dir":
        case "w:bdo":
          this.inline(x, base, bg, boxes);
          break;
        case "w:sdt":
          this.inline(child(x, "w:sdtContent") ?? x, base, bg, boxes);
          break;
        case "mc:AlternateContent":
          this.inline(pickAlternate(x), base, bg, boxes);
          break;
        default:
          break;
      }
    }
  }

  private run(r: XNode, base: RProps, bg: string | undefined, boxes: XNode[]): void {
    const rPr = child(r, "w:rPr");
    const props = merge(base, this.styles.rProps(child(rPr ?? r, "w:rStyle")?.a["w:val"]), parseRPr(rPr));
    const style = this.style(props, bg);
    for (const x of r.c) {
      if (typeof x === "string") continue;
      switch (x.n) {
        case "w:t":
          this.out.add(x.c.filter((y): y is string => typeof y === "string").join(""), style);
          break;
        case "w:tab":
        case "w:ptab":
          this.out.add("\t", style);
          break;
        case "w:br":
        case "w:cr":
          this.out.lineBreak();
          break;
        case "w:noBreakHyphen":
          this.out.add("-", style);
          break;
        case "w:drawing":
        case "w:pict":
        case "w:object":
        case "mc:AlternateContent":
          this.collectBoxes(x, boxes);
          break;
        default:
          break;
      }
    }
  }

  /** Zones de texte d'un dessin ; une seule des deux versions d'un contenu alternatif. */
  private collectBoxes(node: XNode, boxes: XNode[]): void {
    const todo: XNode[] = [node];
    let images = 0;
    while (todo.length) {
      const x = todo.pop()!;
      if (x.n === "mc:AlternateContent") {
        todo.push(pickAlternate(x));
        continue;
      }
      if (x.n === "w:txbxContent") {
        boxes.push(x);
        continue;
      }
      if (x.n === "pic:pic" || x.n === "v:imagedata" || x.n.endsWith(":blip")) images++;
      for (let k = x.c.length - 1; k >= 0; k--) {
        const y = x.c[k]!;
        if (typeof y !== "string") todo.push(y);
      }
    }
    this.out.flow.images += images;
  }

  private style(p: RProps, bg: string | undefined): RunStyle {
    const size = p.size ?? 10;
    let hidden: RunStyle["hidden"];
    if (p.vanish) hidden = "rendu_invisible";
    else if (size < 3) hidden = "taille_minuscule";
    else hidden = hiddenByColor(parseHex(p.color), parseHex(p.background ?? bg ?? this.pageBg));
    return { size, bold: Boolean(p.bold), hidden };
  }
}

function rows(tbl: XNode): XNode[] {
  const out: XNode[] = [];
  for (const x of tbl.c) {
    if (typeof x === "string") continue;
    if (x.n === "w:tr") out.push(x);
    else if (x.n === "w:sdt" || x.n === "w:customXml") out.push(...findAll(x, "w:tr"));
  }
  return out;
}

/** Contenu alternatif : la première variante (la plus récente), sinon la version de repli. */
function pickAlternate(x: XNode): XNode {
  return child(x, "mc:Choice") ?? child(x, "mc:Fallback") ?? { n: "#vide", a: {}, c: [] };
}
