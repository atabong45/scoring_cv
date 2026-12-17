// Lecture d'un document RTF (Word, WordPad, TextEdit, exports de logiciels RH).
//
// Lecteur à pile sans récursion : groupes, mots de contrôle, caractères \'hh selon la page de
// code du document, \uN pour l'Unicode. Les « destinations » sans texte utile (polices, styles,
// images, champs, en-têtes et pieds de page, métadonnées) sont sautées ; les zones de texte
// (\shptxt) et le résultat des champs (\fldrslt) sont gardés.

import { ReadError } from "./errors.js";
import { FlowBuilder, hiddenByColor, type RawFlow, type RunStyle } from "./flow.js";

const MAX_DEPTH = 300;

const SKIP_DEST = new Set([
  "fonttbl", "stylesheet", "info", "pict", "object", "header", "headerl", "headerr", "headerf", "footer", "footerl",
  "footerr", "footerf", "footnote", "fldinst", "listtable", "listoverridetable", "rsidtbl", "generator", "xmlnstbl",
  "themedata", "colorschememapping", "latentstyles", "datastore", "filetbl", "revtbl", "pgdsctbl", "mmathPr",
  "nonshppict", "shprslt", "listtext", "pntext", "pnseclvl", "txe", "xe", "tc", "bkmkstart", "bkmkend", "annotation",
  "atnid", "atnauthor", "atrfstart", "atrfend", "docvar", "userprops", "wgrffmtfilter", "comment", "author",
  "operator", "title", "subject", "keywords", "doccomm", "company", "category", "hlinkbase", "fchars", "lchars",
  "panose", "falt", "fname", "objdata", "objclass", "blipuid", "sp", "sn", "sv", "shpinst", "do", "background",
]);

const SYMBOLS: Record<string, string> = {
  emdash: "\u2014", endash: "\u2013", bullet: "\u2022", lquote: "\u2018", rquote: "\u2019", ldblquote: "\u201c",
  rdblquote: "\u201d", emspace: " ", enspace: " ", qmspace: " ", zwj: "", zwnj: "", zwbo: "", zwnbo: "",
};

const CODEPAGES: Record<number, string> = {
  437: "ibm437", 850: "ibm850", 874: "windows-874", 932: "shift_jis", 936: "gbk", 949: "euc-kr", 950: "big5",
  1250: "windows-1250", 1251: "windows-1251", 1252: "windows-1252", 1253: "windows-1253", 1254: "windows-1254",
  1255: "windows-1255", 1256: "windows-1256", 1257: "windows-1257", 1258: "windows-1258", 10000: "macintosh",
};

interface State {
  skip: boolean;
  colortbl: boolean;
  bold: boolean;
  fs: number;
  hidden: boolean;
  cf: number;
  cb: number;
  uc: number;
  list: boolean;
  heading: boolean;
}

function decoderFor(cp: number): TextDecoder {
  try {
    return new TextDecoder(CODEPAGES[cp] ?? "windows-1252");
  } catch {
    return new TextDecoder("windows-1252");
  }
}

export function readRtf(data: Uint8Array): RawFlow {
  const src = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (src.subarray(0, 5).toString("latin1") !== "{\\rtf") throw new ReadError("Document RTF illisible : en-tête absent", "corrompu");
  const out = new FlowBuilder("rtf");
  const colors: ([number, number, number] | undefined)[] = [];
  let cur: number[] = [-1, -1, -1];
  let decoder = decoderFor(1252);

  const stack: State[] = [];
  let st: State = { skip: false, colortbl: false, bold: false, fs: 24, hidden: false, cf: 0, cb: 0, uc: 1, list: false, heading: false };
  let pendingSkip = 0;
  let bytes: number[] = [];
  let text = "";
  let textStyle: RunStyle | null = null;
  let groupStart = false;
  let ignorable = false;

  const style = (): RunStyle => {
    const size = st.fs / 2;
    let hidden: RunStyle["hidden"];
    if (st.hidden) hidden = "rendu_invisible";
    else if (size < 3) hidden = "taille_minuscule";
    else hidden = hiddenByColor(st.cf > 0 ? colors[st.cf] : undefined, st.cb > 0 ? colors[st.cb] : undefined);
    return { size, bold: st.bold, hidden };
  };
  const flushBytes = () => {
    if (!bytes.length) return;
    const s = decoder.decode(Uint8Array.from(bytes));
    bytes = [];
    emit(s);
  };
  const emit = (s: string) => {
    if (st.skip || !s) return;
    const sty = style();
    if (textStyle && (sty.bold !== textStyle.bold || sty.size !== textStyle.size || sty.hidden !== textStyle.hidden)) flushText();
    textStyle = sty;
    text += s;
  };
  const flushText = () => {
    if (text && textStyle) out.add(text, textStyle);
    text = "";
    textStyle = null;
  };
  const flushAll = () => {
    flushBytes();
    flushText();
  };
  const endPara = () => {
    flushAll();
    if (!st.skip) out.endParagraph({ list: st.list, heading: st.heading });
  };

  let i = 0;
  const n = src.length;
  while (i < n && !out.full) {
    const c = src[i]!;
    if (c === 0x7b /* { */) {
      flushAll();
      if (stack.length >= MAX_DEPTH) throw new ReadError(`Document RTF illisible : plus de ${MAX_DEPTH} groupes imbriqués`, "corrompu");
      stack.push(st);
      st = { ...st, colortbl: false };
      groupStart = true;
      ignorable = false;
      pendingSkip = 0;
      i++;
      continue;
    }
    if (c === 0x7d /* } */) {
      flushAll();
      st = stack.pop() ?? st;
      groupStart = false;
      pendingSkip = 0;
      i++;
      continue;
    }
    if (c === 0x5c /* \ */) {
      const d = src[i + 1];
      if (d === undefined) break;
      // Caractère en hexadécimal selon la page de code.
      if (d === 0x27 /* ' */) {
        const hex = src.subarray(i + 2, i + 4).toString("latin1");
        i += 4;
        groupStart = false;
        if (pendingSkip > 0) {
          pendingSkip--;
          continue;
        }
        const b = parseInt(hex, 16);
        if (Number.isFinite(b) && !st.skip) bytes.push(b);
        continue;
      }
      const isLetter = (x: number | undefined) => x !== undefined && ((x >= 0x41 && x <= 0x5a) || (x >= 0x61 && x <= 0x7a));
      if (!isLetter(d)) {
        i += 2;
        const sym = String.fromCharCode(d);
        if (sym === "*") {
          ignorable = groupStart;
          continue;
        }
        groupStart = false;
        if (sym === "\\" || sym === "{" || sym === "}") {
          flushBytes();
          emit(sym);
        } else if (sym === "~") {
          flushBytes();
          emit(" ");
        } else if (sym === "_") {
          flushBytes();
          emit("-");
        } else if (sym === "\n" || sym === "\r") endPara();
        continue;
      }
      // Mot de contrôle : lettres, paramètre numérique éventuel, espace de fin facultative.
      let j = i + 1;
      while (j < n && isLetter(src[j]) && j - i < 33) j++;
      const word = src.subarray(i + 1, j).toString("latin1");
      let k = j;
      if (src[k] === 0x2d /* - */) k++;
      while (k < n && src[k]! >= 0x30 && src[k]! <= 0x39 && k - j < 11) k++;
      const hasParam = k > j && !(k === j + 1 && src[j] === 0x2d);
      const param = hasParam ? Number(src.subarray(j, k).toString("latin1")) : NaN;
      i = src[k] === 0x20 ? k + 1 : k;
      const atStart = groupStart;
      groupStart = false;

      if (word === "bin") {
        // Données binaires brutes : on les saute sans les interpréter.
        i += Math.max(0, Math.min(Number.isFinite(param) ? param : 0, n - i));
        continue;
      }
      if (word === "u") {
        flushBytes();
        if (Number.isFinite(param)) emit(String.fromCharCode(param < 0 ? param + 65536 : param & 0xffff));
        pendingSkip = st.uc;
        continue;
      }
      pendingSkip = 0;
      if (word === "shptxt") {
        st.skip = false;
        continue;
      }
      if (word === "colortbl") {
        st.skip = true;
        st.colortbl = true;
        continue;
      }
      if (st.colortbl) {
        if (word === "red") cur[0] = param;
        else if (word === "green") cur[1] = param;
        else if (word === "blue") cur[2] = param;
        continue;
      }
      if (SKIP_DEST.has(word) || (atStart && ignorable)) {
        if (word === "pict") out.flow.images++;
        flushAll();
        st.skip = true;
        continue;
      }
      switch (word) {
        case "ansicpg":
          if (Number.isFinite(param)) decoder = decoderFor(param);
          break;
        case "mac":
          decoder = decoderFor(10000);
          break;
        case "par":
        case "sect":
        case "page":
        case "cell":
        case "nestcell":
        case "row":
        case "nestrow":
          endPara();
          break;
        case "line":
          flushAll();
          out.lineBreak();
          break;
        case "tab":
          flushBytes();
          emit("\t");
          break;
        case "pard":
          flushAll();
          st.list = false;
          st.heading = false;
          break;
        case "plain":
          flushAll();
          st.bold = false;
          st.fs = 24;
          st.hidden = false;
          st.cf = 0;
          st.cb = 0;
          break;
        case "b":
          flushBytes();
          st.bold = !(hasParam && param === 0);
          break;
        case "fs":
          flushBytes();
          if (Number.isFinite(param) && param > 0) st.fs = Math.min(param, 2000);
          break;
        case "v":
          flushBytes();
          st.hidden = !(hasParam && param === 0);
          break;
        case "cf":
          flushBytes();
          st.cf = Number.isFinite(param) ? param : 0;
          break;
        case "cb":
        case "highlight":
        case "chcbpat":
          flushBytes();
          st.cb = Number.isFinite(param) ? param : 0;
          break;
        case "uc":
          if (Number.isFinite(param) && param >= 0 && param <= 10) st.uc = param;
          break;
        case "ls":
          if (param > 0) st.list = true;
          break;
        case "ilvl":
        case "pnlvlblt":
        case "pnlvlbody":
          st.list = true;
          break;
        case "outlinelevel":
          if (param >= 0 && param <= 8) st.heading = true;
          break;
        default:
          if (word in SYMBOLS) {
            flushBytes();
            emit(SYMBOLS[word]!);
          }
          break;
      }
      continue;
    }
    // Caractère ordinaire.
    i++;
    if (c === 0x0d || c === 0x0a) continue;
    groupStart = false;
    if (st.colortbl) {
      if (c === 0x3b /* ; */) {
        colors.push(cur[0]! >= 0 ? [cur[0]!, Math.max(0, cur[1]!), Math.max(0, cur[2]!)] : undefined);
        cur = [-1, -1, -1];
      }
      continue;
    }
    if (pendingSkip > 0) {
      pendingSkip--;
      continue;
    }
    if (!st.skip) bytes.push(c);
  }
  endPara();
  return out.flow;
}
