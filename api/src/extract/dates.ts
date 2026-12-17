// Dates et périodes en français et en anglais.
// Les dates sont des années décimales : 2023.0 = début janvier 2023, 2023.5 = début juillet 2023.

import { fold } from "./text.js";

const MONTHS: [RegExp, number][] = [
  [/^(janvier|janv|jan|january)$/, 1],
  [/^(fevrier|fevr|fev|feb|february|febr)$/, 2],
  [/^(mars|mar|march)$/, 3],
  [/^(avril|avr|apr|april)$/, 4],
  [/^(mai|may)$/, 5],
  [/^(juin|jun|june)$/, 6],
  [/^(juillet|juil|jul|july)$/, 7],
  [/^(aout|aou|aug|august)$/, 8],
  [/^(septembre|sept|sep|september)$/, 9],
  [/^(octobre|oct|october)$/, 10],
  [/^(novembre|nov|november)$/, 11],
  [/^(decembre|dec|december)$/, 12],
];

const MONTH_ALT =
  "janvier|janv|jan|january|fevrier|fevr|fev|febr|feb|february|mars|mar|march|avril|avr|apr|april|mai|may|juin|jun|june|juillet|juil|jul|july|aout|aou|aug|august|septembre|sept|sep|september|octobre|oct|october|novembre|nov|november|decembre|dec|december";
const YEAR = "(?:19[5-9]\\d|20[0-6]\\d)";
const ONE_DATE = `(?:(?:${MONTH_ALT})\\.?\\s*(?:de\\s+|')?${YEAR}|(?:0?[1-9]|1[0-2])\\s*[\\/.\\-]\\s*${YEAR}|${YEAR}\\s*[\\/\\-]\\s*(?:0[1-9]|1[0-2])(?!\\d)|${YEAR})`;
const PRESENT =
  "(?:present|aujourd'hui|a ce jour|ce jour|actuellement|actuel|en cours|maintenant|now|current|currently|today|date|to date|jusqu'a present|ongoing)";
const SEP = "\\s*(?:-|–|—|a|au|à|to|until|till|jusqu'(?:a|au|en)|>|→|\\/)\\s*";

const RANGE_RE = new RegExp(`(?:\\b(?:de|du|from|between|entre)\\s+)?\\b(${ONE_DATE})${SEP}(${ONE_DATE}|${PRESENT})(?![\\d])`, "g");
const SINCE_RE = new RegExp(`\\b(?:depuis|since|des|from)\\s+(?:le\\s+|l')?(${ONE_DATE})(?!\\s*${SEP.trim()})`, "g");
const SINGLE_RE = new RegExp(`\\b(${ONE_DATE})\\b`, "g");

export interface Period {
  start: number;
  /** null = en cours. */
  end: number | null;
  index: number;
  length: number;
  text: string;
  precision: "mois" | "annee";
}

function monthOf(word: string): number | undefined {
  const w = word.replace(/\.$/, "");
  for (const [re, m] of MONTHS) if (re.test(w)) return m;
  return undefined;
}

/** Convertit une date isolée ; `edge` dit s'il s'agit d'un début ou d'une fin de période. */
export function parseOneDate(raw: string, edge: "start" | "end"): { value: number; precision: "mois" | "annee" } | null {
  const s = fold(raw).trim();
  let m = /^([a-z]+)\.?\s*(?:de\s+|')?(\d{4})$/.exec(s);
  if (m) {
    const month = monthOf(m[1]!);
    if (!month) return null;
    const y = Number(m[2]);
    return { value: y + (edge === "start" ? month - 1 : month) / 12, precision: "mois" };
  }
  m = /^(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(s);
  if (m) {
    const month = Number(m[1]);
    const y = Number(m[2]);
    return { value: y + (edge === "start" ? month - 1 : month) / 12, precision: "mois" };
  }
  m = /^(\d{4})\s*[/-]\s*(\d{2})$/.exec(s);
  if (m) {
    const month = Number(m[2]);
    const y = Number(m[1]);
    return { value: y + (edge === "start" ? month - 1 : month) / 12, precision: "mois" };
  }
  m = /^(\d{4})$/.exec(s);
  if (m) {
    // Une année seule compte pour le milieu de l'année.
    return { value: Number(m[1]) + 0.5, precision: "annee" };
  }
  return null;
}

export function findPeriods(text: string): Period[] {
  const f = fold(text);
  const out: Period[] = [];
  const taken: [number, number][] = [];
  const overlaps = (a: number, b: number) => taken.some(([x, y]) => a < y && b > x);

  for (const m of f.matchAll(RANGE_RE)) {
    const idx = m.index ?? 0;
    const startRaw = m[1]!;
    const endRaw = m[2]!;
    const start = parseOneDate(startRaw, "start");
    if (!start) continue;
    const isPresent = new RegExp(`^${PRESENT}$`).test(endRaw.trim());
    const end = isPresent ? null : parseOneDate(endRaw, "end");
    if (!isPresent && !end) continue;
    // « 2019 - 2021 » avec deux années seules : la fin compte jusqu'au milieu de l'année aussi.
    if (end && end.value < start.value) continue;
    out.push({ start: start.value, end: end ? end.value : null, index: idx, length: m[0].length, text: text.slice(idx, idx + m[0].length), precision: start.precision });
    taken.push([idx, idx + m[0].length]);
  }
  for (const m of f.matchAll(SINCE_RE)) {
    const idx = m.index ?? 0;
    if (overlaps(idx, idx + m[0].length)) continue;
    const start = parseOneDate(m[1]!, "start");
    if (!start) continue;
    out.push({ start: start.value, end: null, index: idx, length: m[0].length, text: text.slice(idx, idx + m[0].length), precision: start.precision });
    taken.push([idx, idx + m[0].length]);
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Dates isolées (année d'obtention d'un diplôme par exemple). */
export function findSingleDates(text: string): { value: number; index: number; text: string }[] {
  const f = fold(text);
  const out: { value: number; index: number; text: string }[] = [];
  for (const m of f.matchAll(SINGLE_RE)) {
    const d = parseOneDate(m[1]!, "end");
    if (d) out.push({ value: d.value, index: m.index ?? 0, text: text.slice(m.index ?? 0, (m.index ?? 0) + m[0].length) });
  }
  return out;
}

export function toDecimalYear(d: Date): number {
  const y = d.getUTCFullYear();
  const startOfYear = Date.UTC(y, 0, 1);
  const startOfNext = Date.UTC(y + 1, 0, 1);
  return y + (d.getTime() - startOfYear) / (startOfNext - startOfYear);
}

/** Fusionne des intervalles qui se chevauchent et renvoie la durée totale en années. */
export function mergedYears(intervals: [number, number][]): number {
  const sorted = intervals.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const [a, b] of sorted) {
    if (!cur) cur = [a, b];
    else if (a <= cur[1]) cur[1] = Math.max(cur[1], b);
    else {
      total += cur[1] - cur[0];
      cur = [a, b];
    }
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

/** Retire d'une liste d'intervalles les parties déjà couvertes par une autre liste. */
export function subtractIntervals(from: [number, number][], covered: [number, number][]): [number, number][] {
  let pieces = from.filter(([a, b]) => b > a);
  for (const [ca, cb] of covered) {
    const next: [number, number][] = [];
    for (const [a, b] of pieces) {
      if (cb <= a || ca >= b) next.push([a, b]);
      else {
        if (ca > a) next.push([a, ca]);
        if (cb < b) next.push([cb, b]);
      }
    }
    pieces = next;
  }
  return pieces;
}
