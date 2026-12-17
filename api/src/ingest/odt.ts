// Lecture d'un document OpenDocument texte (.odt : LibreOffice, OpenOffice, Google Docs exporté).
//
// Même principe que pour Word : paragraphes et titres dans l'ordre, listes, tableaux cellule
// par cellule, cadres de texte, styles pour la graisse et la taille ; texte masqué, minuscule
// ou de la couleur du fond écarté et signalé ; table des matières, notes, commentaires et
// suivi des modifications ignorés.

import { ReadError } from "./errors.js";
import { FlowBuilder, hiddenByColor, parseHex, type RawFlow, type RunStyle } from "./flow.js";
import { child, parseXml, type XNode } from "./xml.js";
import { ZipArchive } from "./zip.js";

interface TProps {
  bold?: boolean;
  size?: number;
  sizePct?: number;
  color?: string;
  background?: string;
  display?: boolean;
}

interface OdtStyle {
  parent?: string;
  name: string;
  props: TProps;
  outline?: number;
  cellBackground?: string;
}

function parseLength(v: string | undefined): { pt?: number; pct?: number } {
  if (!v) return {};
  const m = /^([0-9]*\.?[0-9]+)\s*(pt|cm|mm|in|px|pc|%)?$/.exec(v.trim());
  if (!m) return {};
  const n = Number(m[1]);
  switch (m[2]) {
    case "%":
      return { pct: n / 100 };
    case "cm":
      return { pt: n * 28.3465 };
    case "mm":
      return { pt: n * 2.83465 };
    case "in":
      return { pt: n * 72 };
    case "px":
      return { pt: n * 0.75 };
    case "pc":
      return { pt: n * 12 };
    default:
      return { pt: n };
  }
}

function colorOf(v: string | undefined): string | undefined {
  return v && v !== "transparent" ? v : undefined;
}

function textProps(sp: XNode): TProps {
  const tp = child(sp, "style:text-properties");
  const pp = child(sp, "style:paragraph-properties");
  const out: TProps = {};
  if (tp) {
    const w = tp.a["fo:font-weight"];
    if (w) out.bold = w === "bold" || Number(w) >= 600;
    const len = parseLength(tp.a["fo:font-size"]);
    if (len.pt !== undefined) out.size = len.pt;
    if (len.pct !== undefined) out.sizePct = len.pct;
    if (tp.a["fo:color"]) out.color = tp.a["fo:color"];
    const bg = colorOf(tp.a["fo:background-color"]);
    if (bg) out.background = bg;
    if (tp.a["text:display"]) out.display = tp.a["text:display"] !== "none";
  }
  const pbg = colorOf(pp?.a["fo:background-color"]);
  if (pbg && !out.background) out.background = pbg;
  return out;
}

class OdtStyles {
  readonly defs = new Map<string, OdtStyle>();
  defaultSize = 12;

  add(root: XNode | undefined): void {
    if (!root) return;
    for (const group of ["office:styles", "office:automatic-styles"]) {
      const g = child(root, group);
      if (!g) continue;
      for (const s of g.c) {
        if (typeof s === "string") continue;
        if (s.n === "style:default-style" && s.a["style:family"] === "paragraph") {
          const size = parseLength(child(s, "style:text-properties")?.a["fo:font-size"]).pt;
          if (size) this.defaultSize = size;
        }
        if (s.n !== "style:style") continue;
        const name = s.a["style:name"];
        if (!name) continue;
        const outline = Number(s.a["style:default-outline-level"]);
        this.defs.set(name, {
          parent: s.a["style:parent-style-name"],
          name: s.a["style:display-name"] ?? name,
          props: textProps(s),
          outline: Number.isFinite(outline) ? outline : undefined,
          cellBackground: colorOf(child(s, "style:table-cell-properties")?.a["fo:background-color"]),
        });
      }
    }
  }

  chain(name: string | undefined): OdtStyle[] {
    const out: OdtStyle[] = [];
    const seen = new Set<string>();
    let cur = name;
    while (cur && !seen.has(cur) && out.length < 20) {
      seen.add(cur);
      const d = this.defs.get(cur);
      if (!d) break;
      out.unshift(d);
      cur = d.parent;
    }
    return out;
  }

  /** Applique la chaîne d'un style par-dessus des propriétés déjà connues. */
  apply(base: TProps, name: string | undefined): TProps {
    let out = { ...base };
    for (const d of this.chain(name)) out = applyLayer(out, d.props);
    return out;
  }

  isHeading(name: string | undefined): boolean {
    return this.chain(name).some((d) => d.outline !== undefined || /^(heading|titre|title|überschrift|titulo|título)([ _]|_20_|$)/i.test(d.name));
  }

  cellBackground(name: string | undefined): string | undefined {
    return this.chain(name).reduce<string | undefined>((acc, d) => d.cellBackground ?? acc, undefined);
  }
}

function applyLayer(base: TProps, l: TProps): TProps {
  const out = { ...base };
  if (l.bold !== undefined) out.bold = l.bold;
  if (l.size !== undefined) out.size = l.size;
  else if (l.sizePct !== undefined && out.size !== undefined) out.size = out.size * l.sizePct;
  if (l.color !== undefined) out.color = l.color;
  if (l.background !== undefined) out.background = l.background;
  if (l.display !== undefined) out.display = l.display;
  return out;
}

const SKIP_BLOCK = new Set([
  "text:tracked-changes", "text:table-of-content", "text:alphabetical-index", "text:illustration-index", "text:table-index",
  "text:object-index", "text:user-index", "text:bibliography", "text:sequence-decls", "text:variable-decls",
  "text:user-field-decls", "office:forms", "office:annotation", "text:soft-page-break",
]);

export function readOdt(data: Uint8Array): RawFlow {
  const zip = new ZipArchive(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  const content = zip.readText("content.xml");
  if (content === undefined) throw new ReadError("Document OpenDocument illisible : contenu absent", "corrompu");
  const styles = new OdtStyles();
  const stylesXml = zip.readText("styles.xml");
  if (stylesXml) styles.add(parseXml(stylesXml));
  const root = parseXml(content);
  styles.add(root);
  const text = child(child(root, "office:body") ?? root, "office:text");
  if (!text) throw new ReadError("Document OpenDocument illisible : ce n'est pas un document texte", "corrompu");
  const out = new FlowBuilder("odt");
  new OdtReader(styles, out).block(text, undefined, false);
  return out.flow;
}

class OdtReader {
  constructor(
    private readonly styles: OdtStyles,
    private readonly out: FlowBuilder,
  ) {}

  block(node: XNode, bg: string | undefined, list: boolean): void {
    for (const x of node.c) {
      if (typeof x === "string" || this.out.full || SKIP_BLOCK.has(x.n)) continue;
      switch (x.n) {
        case "text:p":
        case "text:h":
          this.paragraph(x, bg, list);
          break;
        case "text:list":
          for (const item of x.c) {
            if (typeof item !== "string" && (item.n === "text:list-item" || item.n === "text:list-header")) this.block(item, bg, true);
          }
          break;
        case "table:table":
          this.table(x, bg);
          break;
        case "text:section":
        case "text:index-body":
        case "draw:text-box":
          this.block(x, bg, list);
          break;
        default:
          break;
      }
    }
  }

  private table(tbl: XNode, bg: string | undefined): void {
    const rows: XNode[] = [];
    // Lignes directes ou regroupées (en-têtes, groupes), dans l'ordre.
    const walk = (n: XNode) => {
      for (const x of n.c) {
        if (typeof x === "string") continue;
        if (x.n === "table:table-row") rows.push(x);
        else if (x.n === "table:table-rows" || x.n === "table:table-header-rows" || x.n === "table:table-row-group") walk(x);
      }
    };
    walk(tbl);
    for (const tr of rows) {
      for (const tc of tr.c) {
        if (typeof tc === "string" || tc.n !== "table:table-cell") continue;
        this.block(tc, this.styles.cellBackground(tc.a["table:style-name"]) ?? bg, false);
      }
    }
  }

  private paragraph(p: XNode, bg: string | undefined, list: boolean): void {
    const styleName = p.a["text:style-name"];
    const heading = p.n === "text:h" || this.styles.isHeading(styleName);
    const base = this.styles.apply({ size: this.styles.defaultSize }, styleName);
    const boxes: XNode[] = [];
    this.inline(p, base, bg, boxes);
    this.out.endParagraph({ heading, list });
    for (const b of boxes) this.block(b, undefined, false);
  }

  private inline(node: XNode, props: TProps, bg: string | undefined, boxes: XNode[]): void {
    const style = this.style(props, bg);
    for (const x of node.c) {
      if (typeof x === "string") {
        // Règle ODF : les suites d'espaces du texte valent une seule espace.
        this.out.add(x.replace(/[ \t\r\n]+/g, " "), style);
        continue;
      }
      switch (x.n) {
        case "text:span":
          this.inline(x, this.styles.apply(props, x.a["text:style-name"]), bg, boxes);
          break;
        case "text:a":
        case "text:meta":
        case "text:ruby":
        case "text:ruby-base":
        case "text:sequence":
        case "text:date":
        case "text:time":
        case "text:user-defined":
        case "text:bookmark-ref":
        case "text:reference-ref":
        case "text:author-name":
        case "text:title":
        case "text:subject":
          this.inline(x, props, bg, boxes);
          break;
        case "text:s": {
          const c = Math.min(8, Math.max(1, Number(x.a["text:c"] ?? 1) || 1));
          this.out.add(" ".repeat(c), style);
          break;
        }
        case "text:tab":
          this.out.add("\t", style);
          break;
        case "text:line-break":
          this.out.lineBreak();
          break;
        case "text:hidden-text":
          this.out.add(x.a["text:string-value"] ?? "", { ...style, hidden: "rendu_invisible" });
          break;
        case "draw:frame":
        case "draw:a":
        case "draw:custom-shape":
        case "draw:rect":
        case "draw:g":
          this.collectBoxes(x, boxes);
          break;
        default:
          break;
      }
    }
  }

  private collectBoxes(node: XNode, boxes: XNode[]): void {
    const todo: XNode[] = [node];
    while (todo.length) {
      const x = todo.pop()!;
      if (x.n === "draw:text-box") {
        boxes.push(x);
        continue;
      }
      if (x.n === "draw:image") this.out.flow.images++;
      // Texte posé directement dans une forme.
      if ((x.n === "draw:custom-shape" || x.n === "draw:rect") && x.c.some((y) => typeof y !== "string" && y.n === "text:p")) boxes.push(x);
      for (let k = x.c.length - 1; k >= 0; k--) {
        const y = x.c[k]!;
        if (typeof y !== "string" && x.n !== "draw:custom-shape" && x.n !== "draw:rect") todo.push(y);
        else if (typeof y !== "string" && y.n !== "text:p") todo.push(y);
      }
    }
  }

  private style(p: TProps, bg: string | undefined): RunStyle {
    const size = p.size ?? this.styles.defaultSize;
    let hidden: RunStyle["hidden"];
    if (p.display === false) hidden = "rendu_invisible";
    else if (size < 3) hidden = "taille_minuscule";
    else hidden = hiddenByColor(parseHex(p.color), parseHex(p.background ?? bg));
    return { size, bold: Boolean(p.bold), hidden };
  }
}
