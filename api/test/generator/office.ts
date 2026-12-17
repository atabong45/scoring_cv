// Rend un CvSpec en Word (.docx), OpenDocument (.odt) ou RTF, avec plusieurs mises en page
// et pièges, pour vérifier que ces formats donnent la même note que le PDF.

import type { CvSpec } from "./profiles.js";
import { writeZip } from "./zipwrite.js";

export interface OfficeOptions {
  /** classic : une colonne ; table : tableau à deux colonnes ; textbox : colonne latérale dans une zone de texte. */
  layout?: "classic" | "table" | "textbox";
  /** Colonne latérale du tableau sur fond foncé, écrite en blanc (doit rester lisible). */
  darkSidebar?: boolean;
  /** Titres par style « Titre 1 » (style) ou par mise en forme directe (gras, plus grand). */
  headings?: "style" | "bold";
  /** Texte masqué (attribut « masqué » de Word / affichage « none » en ODT / \v en RTF). */
  hiddenText?: string;
  /** Texte blanc sur fond blanc. */
  whiteText?: string;
  /** Coordonnées dans l'en-tête de page (Word). */
  contactInHeader?: boolean;
  /** Ajoute un passage supprimé en mode révision et un code de champ (ne doivent pas compter). */
  revisions?: string;
}

interface Block {
  kind: "name" | "title" | "heading" | "text" | "strong" | "em" | "bullet";
  text: string;
}

function blocksMain(spec: CvSpec): Block[] {
  return [
    { kind: "heading", text: "Profil" },
    { kind: "text", text: spec.summary },
    { kind: "heading", text: "Expérience professionnelle" },
    ...spec.jobs.flatMap((j): Block[] => [
      { kind: "strong", text: `${j.title} - ${j.employer}` },
      { kind: "em", text: j.period + (j.city ? `, ${j.city}` : "") },
      ...j.bullets.map((b): Block => ({ kind: "bullet", text: b })),
    ]),
    { kind: "heading", text: "Formation" },
    ...spec.education.flatMap((e): Block[] => [
      { kind: "strong", text: `${e.year}  ${e.degree}` },
      { kind: "text", text: e.school },
    ]),
  ];
}

function blocksSide(spec: CvSpec, contact: boolean): Block[] {
  return [
    ...(contact ? [{ kind: "heading", text: "Contact" } as Block, { kind: "text", text: spec.city } as Block, { kind: "text", text: spec.phone } as Block, { kind: "text", text: spec.email } as Block] : []),
    { kind: "heading", text: "Compétences" },
    ...spec.skills.map((s): Block => ({ kind: "bullet", text: s })),
    { kind: "heading", text: "Langues" },
    ...spec.languages.map((l): Block => ({ kind: "text", text: l })),
    { kind: "heading", text: "Centres d'intérêt" },
    { kind: "text", text: spec.interests.join(", ") },
  ];
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------- Word

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const NS_DOC = `${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" mc:Ignorable="wps"`;

function wRun(text: string, rPr = ""): string {
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function wPara(b: Block, o: OfficeOptions, white = false): string {
  const color = white ? '<w:color w:val="FFFFFF"/>' : "";
  switch (b.kind) {
    case "name":
      return `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${wRun(b.text, `<w:b/><w:sz w:val="40"/>${color}`)}</w:p>`;
    case "title":
      return `<w:p>${wRun(b.text, `<w:sz w:val="24"/>${color}`)}</w:p>`;
    case "heading":
      return o.headings === "bold"
        ? `<w:p>${wRun(b.text.toUpperCase(), `<w:b/><w:sz w:val="24"/>${color}`)}</w:p>`
        : `<w:p><w:pPr><w:pStyle w:val="Titre1"/></w:pPr>${wRun(b.text, color)}</w:p>`;
    case "strong":
      return `<w:p>${wRun(b.text, `<w:b/>${color}`)}</w:p>`;
    case "em":
      return `<w:p>${wRun(b.text, `<w:i/>${color}`)}</w:p>`;
    case "bullet":
      return `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${wRun(b.text, color)}</w:p>`;
    default:
      // Texte coupé en plusieurs morceaux, comme Word le fait souvent (révisions, correcteur).
      return `<w:p>${splitRuns(b.text).map((t) => wRun(t, color)).join("")}</w:p>`;
  }
}

function splitRuns(text: string): string[] {
  if (text.length < 12) return [text];
  const a = Math.floor(text.length / 3);
  const b = Math.floor((2 * text.length) / 3);
  return [text.slice(0, a), text.slice(a, b), text.slice(b)];
}

const STYLES_DOCX = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="1F3A5F"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/></w:style>
</w:styles>`;

export function renderCvDocx(spec: CvSpec, o: OfficeOptions = {}): Uint8Array {
  const layout = o.layout ?? "classic";
  const contactLine = `${spec.city} | ${spec.phone} | ${spec.email}`;
  const head: Block[] = [
    { kind: "name", text: spec.name },
    { kind: "title", text: spec.title },
  ];
  let body = head.map((b) => wPara(b, o)).join("");
  if (layout === "classic") {
    if (!o.contactInHeader) body += wPara({ kind: "text", text: contactLine }, o);
    if (spec.birth) body += wPara({ kind: "text", text: spec.birth }, o);
    body += [...blocksMain(spec), ...blocksSide(spec, false)].map((b) => wPara(b, o)).join("");
  } else if (layout === "table") {
    const left = blocksSide(spec, !o.contactInHeader).map((b) => wPara(b, o, Boolean(o.darkSidebar))).join("");
    const right = blocksMain(spec).map((b) => wPara(b, o)).join("");
    const shd = o.darkSidebar ? '<w:shd w:val="clear" w:color="auto" w:fill="1F2D3D"/>' : "";
    body += `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tr><w:tc><w:tcPr><w:tcW w:w="1800" w:type="pct"/>${shd}</w:tcPr>${left}</w:tc><w:tc><w:tcPr><w:tcW w:w="3200" w:type="pct"/></w:tcPr>${right}</w:tc></w:tr></w:tbl><w:p/>`;
  } else {
    // Zone de texte ancrée dans le premier paragraphe, écrite deux fois (version moderne et
    // version de repli VML), comme le fait Word.
    const side = blocksSide(spec, !o.contactInHeader).map((b) => wPara(b, o)).join("");
    const box = `<w:txbxContent>${side}</w:txbxContent>`;
    const drawing = `<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx>${box}</wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox>${box}</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent>`;
    body += `<w:p><w:r>${drawing}</w:r></w:p>`;
    body += blocksMain(spec).map((b) => wPara(b, o)).join("");
  }
  if (o.revisions) {
    body += `<w:p><w:del w:id="1" w:author="x"><w:r><w:delText>${esc(o.revisions)}</w:delText></w:r></w:del><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPERLINK "https://exemple.invalid/${esc(o.revisions)}" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${wRun("Mon site")}<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
  }
  if (o.hiddenText) body += `<w:p>${wRun(o.hiddenText, '<w:vanish/>')}</w:p>`;
  if (o.whiteText) body += `<w:p>${wRun(o.whiteText, '<w:color w:val="FFFFFF"/><w:sz w:val="16"/>')}</w:p>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS_DOC}><w:body>${body}<w:sectPr/></w:body></w:document>`;

  const rels = [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`];
  const files = [
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    },
    { name: "word/document.xml", data: document },
    { name: "word/styles.xml", data: STYLES_DOCX },
  ];
  if (o.contactInHeader) {
    rels.push(`<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>`);
    rels.push(`<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/>`);
    const hdr = `<?xml version="1.0" encoding="UTF-8"?><w:hdr ${W}>${wPara({ kind: "text", text: contactLine }, o)}</w:hdr>`;
    files.push({ name: "word/header1.xml", data: hdr }, { name: "word/header2.xml", data: hdr });
  }
  files.push({
    name: "word/_rels/document.xml.rels",
    data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
  });
  return writeZip(files);
}

// ---------------------------------------------------------------- OpenDocument

const ODT_NS = `xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" office:version="1.3"`;

function odtText(s: string): string {
  // Espaces multiples : <text:s/> comme le fait LibreOffice.
  return esc(s).replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`);
}

function odtBlocks(blocks: Block[], o: OfficeOptions): string {
  let out = "";
  let inList = false;
  for (const b of blocks) {
    if (b.kind !== "bullet" && inList) {
      out += "</text:list>";
      inList = false;
    }
    switch (b.kind) {
      case "name":
        out += `<text:p text:style-name="PNom">${odtText(b.text)}</text:p>`;
        break;
      case "heading":
        out += o.headings === "bold" ? `<text:p text:style-name="PTitreGras">${odtText(b.text.toUpperCase())}</text:p>` : `<text:h text:style-name="Heading_20_1" text:outline-level="1">${odtText(b.text)}</text:h>`;
        break;
      case "strong":
        out += `<text:p text:style-name="Standard"><text:span text:style-name="TGras">${odtText(b.text)}</text:span></text:p>`;
        break;
      case "bullet":
        if (!inList) {
          out += "<text:list>";
          inList = true;
        }
        out += `<text:list-item><text:p text:style-name="Standard">${odtText(b.text)}</text:p></text:list-item>`;
        break;
      default:
        out += `<text:p text:style-name="Standard">${odtText(b.text)}</text:p>`;
    }
  }
  if (inList) out += "</text:list>";
  return out;
}

export function renderCvOdt(spec: CvSpec, o: OfficeOptions = {}): Uint8Array {
  const layout = o.layout ?? "classic";
  const head = odtBlocks([{ kind: "name", text: spec.name }, { kind: "title", text: spec.title }], o);
  let body = head;
  if (layout === "table") {
    body += `<table:table table:name="T1"><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell>${odtBlocks(blocksSide(spec, true), o)}</table:table-cell><table:table-cell>${odtBlocks(blocksMain(spec), o)}</table:table-cell></table:table-row></table:table>`;
  } else if (layout === "textbox") {
    body += `<text:p text:style-name="Standard"><draw:frame draw:name="F1"><draw:text-box>${odtBlocks(blocksSide(spec, true), o)}</draw:text-box></draw:frame></text:p>`;
    body += odtBlocks(blocksMain(spec), o);
  } else {
    body += odtBlocks([{ kind: "text", text: `${spec.city} | ${spec.phone} | ${spec.email}` }, ...(spec.birth ? [{ kind: "text", text: spec.birth } as Block] : []), ...blocksMain(spec), ...blocksSide(spec, false)], o);
  }
  if (o.hiddenText) body += `<text:p text:style-name="Standard"><text:span text:style-name="TCache">${odtText(o.hiddenText)}</text:span></text:p>`;
  if (o.whiteText) body += `<text:p text:style-name="Standard"><text:span text:style-name="TBlanc">${odtText(o.whiteText)}</text:span></text:p>`;
  if (o.revisions) body += `<text:tracked-changes><text:changed-region text:id="c1"><text:deletion><text:p>${odtText(o.revisions)}</text:p></text:deletion></text:changed-region></text:tracked-changes>`;

  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${ODT_NS}>
<office:automatic-styles>
<style:style style:name="PNom" style:family="paragraph"><style:text-properties fo:font-size="20pt" fo:font-weight="bold"/></style:style>
<style:style style:name="PTitreGras" style:family="paragraph"><style:text-properties fo:font-size="12pt" fo:font-weight="bold"/></style:style>
<style:style style:name="TGras" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="TCache" style:family="text"><style:text-properties text:display="none"/></style:style>
<style:style style:name="TBlanc" style:family="text"><style:text-properties fo:color="#ffffff"/></style:style>
</office:automatic-styles>
<office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${ODT_NS}><office:styles>
<style:default-style style:family="paragraph"><style:text-properties fo:font-size="10pt"/></style:default-style>
<style:style style:name="Standard" style:family="paragraph"/>
<style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:default-outline-level="1"><style:text-properties fo:font-size="130%" fo:font-weight="bold"/></style:style>
</office:styles></office:document-styles>`;
  return writeZip([
    { name: "mimetype", data: "application/vnd.oasis.opendocument.text", store: true },
    { name: "content.xml", data: content },
    { name: "styles.xml", data: styles },
    { name: "META-INF/manifest.xml", data: `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>` },
  ]);
}

// ---------------------------------------------------------------- RTF

/** Texte RTF : accents en \'hh (page 1252) ou \uN pour le reste, comme Word. */
function rtfText(s: string): string {
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (ch === "\\" || ch === "{" || ch === "}") out += `\\${ch}`;
    else if (cp < 128) out += ch;
    else if (cp < 256) out += `\\'${cp.toString(16).padStart(2, "0")}`;
    else if (cp < 0x10000) out += `\\u${cp > 32767 ? cp - 65536 : cp}?`;
    else {
      const hi = Math.floor((cp - 0x10000) / 0x400) + 0xd800;
      const lo = ((cp - 0x10000) % 0x400) + 0xdc00;
      out += `\\u${hi - 65536}?\\u${lo - 65536}?`;
    }
  }
  return out;
}

export function renderCvRtf(spec: CvSpec, o: OfficeOptions = {}): Uint8Array {
  const para = (b: Block): string => {
    switch (b.kind) {
      case "name":
        return `\\pard\\plain\\b\\fs40 ${rtfText(b.text)}\\par`;
      case "heading":
        return o.headings === "style" ? `\\pard\\plain\\outlinelevel0\\b\\fs26\\cf1 ${rtfText(b.text)}\\par` : `\\pard\\plain\\b\\fs24 ${rtfText(b.text.toUpperCase())}\\par`;
      case "strong":
        return `\\pard\\plain\\fs20\\b ${rtfText(b.text)}\\b0\\par`;
      case "em":
        return `\\pard\\plain\\fs20\\i ${rtfText(b.text)}\\par`;
      case "bullet":
        return `\\pard\\plain\\ls1\\ilvl0\\fs20 {\\listtext\\f1 \\'b7\\tab}${rtfText(b.text)}\\par`;
      default:
        return `\\pard\\plain\\fs20 ${rtfText(b.text)}\\par`;
    }
  };
  const blocks: Block[] = [
    { kind: "name", text: spec.name },
    { kind: "title", text: spec.title },
    { kind: "text", text: `${spec.city} | ${spec.phone} | ${spec.email}` },
    ...(spec.birth ? [{ kind: "text", text: spec.birth } as Block] : []),
    ...blocksMain(spec),
    ...blocksSide(spec, false),
  ];
  let body = blocks.map(para).join("\r\n");
  if (o.hiddenText) body += `\\pard\\plain\\fs20{\\v ${rtfText(o.hiddenText)}}\\par`;
  if (o.whiteText) body += `\\pard\\plain\\fs20{\\cf2 ${rtfText(o.whiteText)}}\\par`;
  if (o.revisions) body += `\\pard\\plain{\\field{\\*\\fldinst HYPERLINK "https://exemple.invalid/${rtfText(o.revisions)}"}{\\fldrslt Mon site}}\\par{\\*\\bkmkstart ${rtfText(o.revisions)}}`;
  const doc = `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Arial;}{\\f1\\fnil\\fcharset2 Symbol;}}{\\colortbl;\\red31\\green58\\blue95;\\red255\\green255\\blue255;}{\\*\\generator Tests;}{\\info{\\title CV ${rtfText(spec.name)}}}\r\n${body}\r\n}`;
  return new Uint8Array(Buffer.from(doc, "latin1"));
}
