// Repérage des compétences dans un texte : recherche des variantes du dictionnaire
// (arbre de jetons, équivalent à Aho-Corasick sur des mots), correspondance approchée
// pour les fautes de frappe, puis règles de négation et de niveau.

import { SKILLS, SKILL_BY_ID, type SkillConcept } from "../knowledge/skills.js";
import { editDistance, fold, tokenize, type Token } from "./text.js";

export interface SkillMention {
  conceptId: string;
  mention: string;
  start: number;
  end: number;
  method: "dictionnaire" | "approche";
  confidence: number;
  negated: boolean;
  level: "notions" | "normal";
}

interface TrieNode {
  next: Map<string, TrieNode>;
  concept?: string;
}

function newNode(): TrieNode {
  return { next: new Map() };
}

class SkillIndex {
  readonly root: TrieNode = newNode();
  readonly caseSensitive = new Map<string, string>();
  /** Variantes d'un seul mot assez longues pour la correspondance approchée, rangées par longueur. */
  readonly fuzzyByLength = new Map<number, { alias: string; concept: string }[]>();
  maxDepth = 1;

  add(alias: string, concept: string): void {
    const toks = tokenize(alias).map((t) => t.norm);
    if (toks.length === 0) return;
    let node = this.root;
    for (const tok of toks) {
      let n = node.next.get(tok);
      if (!n) {
        n = newNode();
        node.next.set(tok, n);
      }
      node = n;
    }
    // En cas de doublon, le premier concept déclaré garde la variante.
    node.concept ??= concept;
    this.maxDepth = Math.max(this.maxDepth, toks.length);
    if (toks.length === 1 && toks[0]!.length >= 6 && /^[a-z]+$/.test(toks[0]!)) {
      const len = toks[0]!.length;
      const arr = this.fuzzyByLength.get(len) ?? [];
      arr.push({ alias: toks[0]!, concept });
      this.fuzzyByLength.set(len, arr);
    }
  }
}

function buildIndex(concepts: readonly SkillConcept[]): SkillIndex {
  const idx = new SkillIndex();
  for (const c of concepts) {
    // Un libellé qui n'est qu'une forme sensible à la casse (« Go », « C », « R ») n'entre pas dans l'index insensible.
    const csFolded = new Set((c.caseSensitive ?? []).map((x) => fold(x)));
    const labels = [fold(c.fr), fold(c.en)].filter((l) => !csFolded.has(l));
    for (const a of [...c.aliases, ...labels]) idx.add(a, c.id);
    for (const cs of c.caseSensitive ?? []) idx.caseSensitive.set(cs, c.id);
  }
  return idx;
}

let INDEX = buildIndex(SKILLS);

/** Ajoute des variantes apprises (table des correspondances validées). */
export function registerAliases(pairs: { alias: string; conceptId: string }[]): void {
  for (const p of pairs) if (SKILL_BY_ID.has(p.conceptId)) INDEX.add(fold(p.alias), p.conceptId);
}

export function resetIndex(): void {
  INDEX = buildIndex(SKILLS);
}

const NEGATION = /(?:^|[\s(,])(?:pas d'|pas de\s+|aucune?\s+|sans\s+|jamais\s+|ni\s+|no\s+|not\s+|without\s+|never\s+)(?:(?:experience|connaissances?|maitrise|pratique|notion|knowledge|exposure|skills?)\s*(?:en|de|du|des|d'|avec|with|in|of|to)?\s*)?$/;
const NOTIONS_BEFORE = /\b(notions?|debutant|bases?|connaissances? de base|initiation|familiarise|familiarite|basic|beginner|basics of|introduction a|elementary)\s*(?:en|de|d'|du|des|a|with|of|in)?\s*(?:\S+\s+){0,2}$/;
const NOTIONS_AFTER = /^\s*[(\[-]?\s*(notions?|debutant|bases?|basic|beginner|scolaire|elementaire)\b/;
const STOP_WORDS_FOR_FUZZY = new Set(["gestion", "service", "services", "projet", "projets", "client", "clients", "systeme", "systemes", "travail", "analyse", "control", "controle", "production", "developpement", "formation", "general", "generale", "solide", "solides", "sociale", "sociales", "solution", "solutions", "standard", "standards", "methode", "methodes", "modele", "modeles", "reseau", "reseaux", "rapport", "rapports", "secteur", "support", "supports", "langage", "langages", "outils", "logiciel", "logiciels", "donnees", "conception", "communes", "commune"]);

export function findSkillMentions(text: string): SkillMention[] {
  const toks = tokenize(text);
  const folded = fold(text);
  const out: SkillMention[] = [];
  const used = new Array<boolean>(toks.length).fill(false);

  for (let i = 0; i < toks.length; i++) {
    let node: TrieNode | undefined = INDEX.root;
    let best: { len: number; concept: string } | null = null;
    for (let j = i; j < toks.length && j - i < INDEX.maxDepth; j++) {
      // Les jetons d'une même variante doivent être proches (pas de saut de ligne au milieu).
      if (j > i && toks[j]!.start - toks[j - 1]!.end > 3) break;
      node = node.next.get(toks[j]!.norm);
      if (!node) break;
      if (node.concept) best = { len: j - i + 1, concept: node.concept };
    }
    if (best) {
      const first = toks[i]!;
      const last = toks[i + best.len - 1]!;
      out.push(makeMention(text, folded, best.concept, first, last, "dictionnaire", 1));
      for (let k = i; k < i + best.len; k++) used[k] = true;
      i += best.len - 1;
      continue;
    }
    const tok = toks[i]!;
    const cs = INDEX.caseSensitive.get(tok.raw);
    if (cs) {
      out.push(makeMention(text, folded, cs, tok, tok, "dictionnaire", 0.85));
      used[i] = true;
    }
  }

  // Correspondance approchée sur les mots restés sans correspondance.
  for (let i = 0; i < toks.length; i++) {
    if (used[i]) continue;
    const tok = toks[i]!;
    const w = tok.norm;
    if (w.length < 6 || !/^[a-z]+$/.test(w) || STOP_WORDS_FOR_FUZZY.has(w)) continue;
    const maxDist = w.length >= 9 ? 2 : 1;
    let hit: { concept: string; d: number } | null = null;
    for (let len = w.length - maxDist; len <= w.length + maxDist; len++) {
      for (const cand of INDEX.fuzzyByLength.get(len) ?? []) {
        if (cand.alias[0] !== w[0]) continue;
        const d = editDistance(w, cand.alias, maxDist);
        if (d > 0 && d <= maxDist && (!hit || d < hit.d)) hit = { concept: cand.concept, d };
      }
    }
    if (hit) out.push(makeMention(text, folded, hit.concept, tok, tok, "approche", hit.d === 1 ? 0.75 : 0.6));
  }
  return out.sort((a, b) => a.start - b.start);
}

function makeMention(text: string, folded: string, conceptId: string, first: Token, last: Token, method: SkillMention["method"], confidence: number): SkillMention {
  const lineStart = folded.lastIndexOf("\n", first.start - 1) + 1;
  const clauseStart = Math.max(lineStart, folded.lastIndexOf(".", first.start - 1) + 1, folded.lastIndexOf(";", first.start - 1) + 1);
  const before = folded.slice(clauseStart, first.start);
  const after = folded.slice(last.end, Math.min(folded.length, last.end + 20));
  const negated = NEGATION.test(before);
  const notions = NOTIONS_BEFORE.test(before) || NOTIONS_AFTER.test(after);
  return {
    conceptId,
    mention: text.slice(first.start, last.end),
    start: first.start,
    end: last.end,
    method,
    confidence,
    negated,
    level: notions ? "notions" : "normal",
  };
}

export function conceptLabel(id: string, lang: "fr" | "en" = "fr"): string {
  const c = SKILL_BY_ID.get(id);
  return c ? (lang === "fr" ? c.fr : c.en) : id;
}
