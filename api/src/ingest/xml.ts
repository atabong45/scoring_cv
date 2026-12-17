// Analyseur XML minimal pour les parties des documents Office.
//
// Volontairement restreint, pour être sûr face à un fichier piégé :
// - aucune DTD : un <!DOCTYPE> est refusé, ce qui exclut les entités externes (XXE) et
//   l'expansion exponentielle d'entités (« billion laughs ») ;
// - seules les 5 entités prédéfinies et les références numériques sont décodées ;
// - profondeur et nombre de nœuds bornés ; parcours itératif (pas de récursion à la lecture).
//
// Les préfixes d'espaces de noms sont ramenés à un préfixe canonique d'après l'URI déclarée,
// pour qu'un document qui écrit <ns0:p> au lieu de <w:p> soit lu de la même façon.

import { ReadError } from "./errors.js";

export interface XNode {
  /** Nom qualifié canonique, par exemple « w:p » ou « text:h ». */
  n: string;
  a: Record<string, string>;
  c: (XNode | string)[];
}

const MAX_DEPTH = 256;
/** Un CV dense fait quelques dizaines de milliers d'éléments, un gros modèle de styles 100 000. */
const MAX_NODES = 500_000;

const CANONICAL: Record<string, string> = {
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main": "w",
  "http://purl.oclc.org/ooxml/wordprocessingml/main": "w",
  "http://schemas.openxmlformats.org/markup-compatibility/2006": "mc",
  "http://schemas.openxmlformats.org/package/2006/relationships": "rel",
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships": "r",
  "urn:oasis:names:tc:opendocument:xmlns:office:1.0": "office",
  "urn:oasis:names:tc:opendocument:xmlns:text:1.0": "text",
  "urn:oasis:names:tc:opendocument:xmlns:table:1.0": "table",
  "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0": "draw",
  "urn:oasis:names:tc:opendocument:xmlns:style:1.0": "style",
  "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0": "fo",
};

function bad(detail: string): ReadError {
  return new ReadError(`Document illisible : XML ${detail}`, "corrompu");
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,4});/g, (whole, e: string) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "";
      return String.fromCodePoint(cp);
    }
    return ENTITIES[e] ?? whole;
  });
}

interface Frame {
  node: XNode;
  /** Préfixes déclarés à ce niveau : préfixe d'origine vers préfixe canonique. */
  ns: Map<string, string> | null;
}

export function parseXml(src: string): XNode {
  const root: XNode = { n: "#root", a: {}, c: [] };
  const stack: Frame[] = [{ node: root, ns: null }];
  let nodes = 0;
  let i = 0;
  const len = src.length;

  const lookup = (prefix: string): string | undefined => {
    for (let k = stack.length - 1; k >= 0; k--) {
      const canon = stack[k]!.ns?.get(prefix);
      if (canon !== undefined) return canon;
    }
    return undefined;
  };
  /** Nom canonique ; un attribut sans préfixe n'a pas d'espace de noms, un élément prend celui par défaut. */
  const resolve = (qname: string, isAttr: boolean): string => {
    const colon = qname.indexOf(":");
    if (colon < 0) {
      if (isAttr) return qname;
      const def = lookup("");
      return def !== undefined ? `${def}:${qname}` : qname;
    }
    const prefix = qname.slice(0, colon);
    if (prefix === "xml") return qname;
    const canon = lookup(prefix);
    return canon !== undefined ? `${canon}:${qname.slice(colon + 1)}` : qname;
  };

  while (i < len) {
    const lt = src.indexOf("<", i);
    const textEnd = lt < 0 ? len : lt;
    if (textEnd > i) {
      const text = src.slice(i, textEnd);
      if (stack.length > 1 && text.length > 0) stack[stack.length - 1]!.node.c.push(decodeEntities(text));
    }
    if (lt < 0) break;
    i = lt;
    if (src.startsWith("<?", i)) {
      const e = src.indexOf("?>", i + 2);
      if (e < 0) throw bad("instruction non fermée");
      i = e + 2;
      continue;
    }
    if (src.startsWith("<!--", i)) {
      const e = src.indexOf("-->", i + 4);
      if (e < 0) throw bad("commentaire non fermé");
      i = e + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", i)) {
      const e = src.indexOf("]]>", i + 9);
      if (e < 0) throw bad("section CDATA non fermée");
      if (stack.length > 1) stack[stack.length - 1]!.node.c.push(src.slice(i + 9, e));
      i = e + 3;
      continue;
    }
    if (src.startsWith("<!", i)) {
      // <!DOCTYPE> et déclarations d'entités : jamais présents dans un document Office légitime.
      throw bad("avec une DTD (refusée par sécurité)");
    }
    if (src[i + 1] === "/") {
      const e = src.indexOf(">", i + 2);
      if (e < 0) throw bad("balise fermante non terminée");
      const name = src.slice(i + 2, e).trim();
      const top = stack[stack.length - 1]!;
      if (stack.length <= 1) throw bad(`fermeture inattendue </${name.slice(0, 40)}>`);
      if (resolve(name, false) !== top.node.n) throw bad(`balises mal imbriquées (<${top.node.n.slice(0, 40)}> fermée par </${name.slice(0, 40)}>)`);
      stack.pop();
      i = e + 1;
      continue;
    }
    // Balise ouvrante : nom, attributs, éventuellement « /> ».
    let j = i + 1;
    while (j < len && !isSpace(src.charCodeAt(j)) && src[j] !== ">" && src[j] !== "/") j++;
    const rawName = src.slice(i + 1, j);
    if (!rawName) throw bad("balise sans nom");
    const rawAttrs: [string, string][] = [];
    let selfClosing = false;
    for (;;) {
      while (j < len && isSpace(src.charCodeAt(j))) j++;
      if (j >= len) throw bad("balise non terminée");
      if (src[j] === ">") {
        j++;
        break;
      }
      if (src[j] === "/" && src[j + 1] === ">") {
        selfClosing = true;
        j += 2;
        break;
      }
      const eq = src.indexOf("=", j);
      if (eq < 0) throw bad("attribut sans valeur");
      const an = src.slice(j, eq).trim();
      let q = eq + 1;
      while (q < len && isSpace(src.charCodeAt(q))) q++;
      const quote = src[q];
      if (quote !== '"' && quote !== "'") throw bad("valeur d'attribut sans guillemets");
      const close = src.indexOf(quote, q + 1);
      if (close < 0) throw bad("valeur d'attribut non fermée");
      rawAttrs.push([an, decodeEntities(src.slice(q + 1, close))]);
      j = close + 1;
    }
    let ns: Map<string, string> | null = null;
    for (const [an, v] of rawAttrs) {
      if (an === "xmlns" || an.startsWith("xmlns:")) {
        ns ??= new Map();
        ns.set(an === "xmlns" ? "" : an.slice(6), CANONICAL[v] ?? `ns{${v}}`);
      }
    }
    if (++nodes > MAX_NODES) throw bad("trop volumineux (nombre d'éléments)");
    const frame: Frame = { node: { n: "", a: {}, c: [] }, ns };
    stack.push(frame);
    frame.node.n = resolve(rawName, false);
    for (const [an, v] of rawAttrs) if (!an.startsWith("xmlns")) frame.node.a[resolve(an, true)] = v;
    stack[stack.length - 2]!.node.c.push(frame.node);
    if (selfClosing) stack.pop();
    else if (stack.length > MAX_DEPTH) throw bad(`trop profond (plus de ${MAX_DEPTH} niveaux)`);
    i = j;
  }
  if (stack.length > 1) throw bad(`non terminé (<${stack[stack.length - 1]!.node.n.slice(0, 40)}> jamais fermé)`);
  const top = root.c.find((x): x is XNode => typeof x !== "string");
  if (!top) throw bad("vide");
  return top;
}

function isSpace(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 13;
}

/** Premier enfant élément de ce nom. */
export function child(node: XNode, name: string): XNode | undefined {
  for (const x of node.c) if (typeof x !== "string" && x.n === name) return x;
  return undefined;
}

export function children(node: XNode, name: string): XNode[] {
  const out: XNode[] = [];
  for (const x of node.c) if (typeof x !== "string" && x.n === name) out.push(x);
  return out;
}

/** Recherche en profondeur dans l'ordre du document, sans récursion (l'arbre peut être profond). */
export function findAll(node: XNode, name: string): XNode[] {
  const out: XNode[] = [];
  const todo: XNode[] = [node];
  while (todo.length) {
    const x = todo.pop()!;
    if (x.n === name) out.push(x);
    for (let k = x.c.length - 1; k >= 0; k--) {
      const y = x.c[k]!;
      if (typeof y !== "string") todo.push(y);
    }
  }
  return out;
}
