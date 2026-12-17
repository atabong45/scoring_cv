// Langues et niveaux CECRL : noms de langues, mots de niveau, niveaux explicites et scores de tests.

import type { Cefr, CvLanguage } from "../domain/types.js";
import { cefrFromScore, LANGUAGE_NAMES, LEVEL_WORDS } from "../knowledge/tables.js";
import { fold } from "./text.js";

interface Hit {
  code: string;
  index: number;
  end: number;
}

function levelIn(segment: string): Cefr | null {
  const s = fold(segment);
  const explicit = /\b([abc][12])\b/.exec(s);
  if (explicit) return explicit[1]!.toUpperCase() as Cefr;
  const toeic = /\btoeic\b\D{0,12}(\d{3})/.exec(s);
  if (toeic) return cefrFromScore("toeic", Number(toeic[1]));
  const toefl = /\btoefl\b(?:\s*ibt)?\D{0,12}(\d{2,3})/.exec(s);
  if (toefl) return cefrFromScore("toefl", Number(toefl[1]));
  const ielts = /\bielts\b\D{0,12}(\d(?:[.,]\d)?)/.exec(s);
  if (ielts) return cefrFromScore("ielts", Number(ielts[1]!.replace(",", ".")));
  const delf = /\b(delf|dalf|tcf|tef|goethe|dele)\b\D{0,6}([abc][12])/.exec(s);
  if (delf) return delf[2]!.toUpperCase() as Cefr;
  for (const w of LEVEL_WORDS) if (w.re.test(s)) return w.level;
  return null;
}

/**
 * Cherche les langues ligne par ligne. Dans une rubrique « Langues », une langue sans niveau
 * est gardée avec un niveau supposé (B1). Ailleurs, une langue n'est retenue qu'avec un niveau écrit.
 */
export function findLanguages(lines: { text: string; start: number }[], inLanguageSection: boolean): CvLanguage[] {
  const found = new Map<string, CvLanguage>();
  for (const line of lines) {
    const f = fold(line.text);
    const hits: Hit[] = [];
    for (const ln of LANGUAGE_NAMES) {
      const re = new RegExp(ln.re.source, "g");
      for (const m of f.matchAll(re)) hits.push({ code: ln.code, index: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
    }
    hits.sort((a, b) => a.index - b.index);
    for (const [i, h] of hits.entries()) {
      const nextIdx = hits[i + 1]?.index ?? f.length;
      const prevEnd = hits[i - 1]?.end ?? 0;
      const after = line.text.slice(h.end, nextIdx);
      const before = line.text.slice(prevEnd, h.index);
      // « Bilingue français / anglais » : le niveau s'applique aux deux langues de la ligne.
      const lineLevel = /\b(bilingue|bilingual)\b/.test(f) ? "C2" : null;
      let level = levelIn(after) ?? lineLevel;
      if (!level && i === 0) level = levelIn(before);
      if (!level && !inLanguageSection) continue;
      const lang: CvLanguage = {
        code: h.code,
        level: level ?? "B1",
        levelStated: level !== null,
        evidence: { text: line.text, start: line.start, end: line.start + line.text.length, section: "languages" },
      };
      const prev = found.get(h.code);
      if (!prev || (lang.levelStated && (!prev.levelStated || rank(lang.level) > rank(prev.level)))) found.set(h.code, lang);
    }
  }
  return [...found.values()];
}

export function rank(c: Cefr): number {
  return ["A1", "A2", "B1", "B2", "C1", "C2"].indexOf(c);
}
