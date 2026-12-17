// Structuration d'une offre d'emploi à partir de son texte intégral, sans LLM :
// rubriques, marqueurs d'obligation, dictionnaire de compétences, règles pour l'expérience,
// le diplôme, les langues, le lieu, le contrat, le salaire et les dates.
// Chaque champ garde le passage qui le justifie et la méthode qui l'a produit.

import { SKILL_BY_ID } from "../knowledge/skills.js";
import { DEGREE_RULES, LANGUAGE_NAMES } from "../knowledge/tables.js";
import { OFFER_SCHEMA_VERSION, StructuredOfferSchema, type Provenance, type Requirement, type StructuredOffer } from "../schemas/offer.js";
import type { Cefr } from "../domain/types.js";
import { findLanguages } from "./languages.js";
import { findPlace } from "./sensitive.js";
import { findSkillMentions } from "./skills.js";
import { detectLanguage, fold, sentences, type Span } from "./text.js";

export const OFFER_EXTRACTOR_VERSION = "offer-extract-1.1.0";

type Rubric = "titre" | "obligatoire" | "souhaitee" | "profil" | "missions" | "infos" | "hors_sujet";

const RUBRICS: { kind: Rubric; keys: string[] }[] = [
  {
    kind: "obligatoire",
    keys: ["profil requis", "competences requises", "exigences", "requirements", "must have", "must-have", "qualifications requises", "prerequis", "pre-requis", "conditions requises", "competences obligatoires", "required skills", "minimum qualifications", "required qualifications", "conditions d'acces", "criteres obligatoires", "conditions de candidature", "conditions"],
  },
  {
    kind: "souhaitee",
    keys: ["atouts", "atout", "un plus", "souhaite", "souhaites", "competences souhaitees", "nice to have", "nice-to-have", "bonus", "preferred qualifications", "serait un plus", "seraient un plus", "pluses", "desirable", "competences appreciees", "ce qui fera la difference", "les plus"],
  },
  {
    kind: "profil",
    keys: ["profil recherche", "profil", "votre profil", "competences", "qualifications", "skills", "what you bring", "who you are", "profil du candidat", "connaissances", "savoir-faire", "competences techniques", "formation", "experience", "profil souhaite", "votre experience", "your profile", "about you", "qualifications et experience", "competences et qualites", "qualites requises", "savoir-etre", "qualites", "environnement technique", "stack technique", "technologies"],
  },
  {
    kind: "missions",
    keys: ["missions", "vos missions", "mission", "responsabilites", "taches", "description du poste", "le poste", "role", "responsibilities", "what you'll do", "what you will do", "activites principales", "attributions", "principales missions", "vos responsabilites", "description", "your role", "descriptif du poste", "missions principales", "activites"],
  },
  {
    kind: "infos",
    keys: ["avantages", "nous offrons", "nous vous offrons", "benefits", "remuneration", "salaire", "lieu", "localisation", "lieu de travail", "type de contrat", "contrat", "conditions de travail", "informations", "details", "infos pratiques", "date limite", "date de prise de poste", "package"],
  },
  {
    kind: "hors_sujet",
    keys: ["a propos", "qui sommes-nous", "qui sommes nous", "l'entreprise", "about us", "notre entreprise", "presentation de l'entreprise", "le groupe", "comment postuler", "dossier de candidature", "candidature", "how to apply", "pour postuler", "modalites de candidature", "contact", "about the company", "notre client"],
  },
];
const RUBRIC_INDEX = RUBRICS.flatMap((r) => r.keys.map((k) => ({ key: k, kind: r.kind }))).sort((a, b) => b.key.length - a.key.length);

const REQ_MARKERS = /\b(imperatif|imperative|exigee?s?|obligatoires?|indispensables?|requise?s?|necessaires?|maitrise (?:de|du|des|d')|maitriser|parfaite connaissance|excellente connaissance|solides? (?:connaissances?|competences|experience|maitrise)|expertise (?:en|de|dans)|must|required|mandatory|essential|proven|strong|titulaire d|au moins|minimum|at least|doit|devez|vous maitrisez|vous avez|vous disposez)\b/;
const PREF_MARKERS = /\b(un plus|un atout|atout|idealement|serait apprecie|seraient apprecies|appreciee?s?|souhaitee?s?|souhaitable|nice to have|is a plus|a plus|preferred|preferably|bonus|would be|optionnel|eventuellement|de preference|desirable|est un plus|sont un plus|serait un plus)\b/;
const ELIMINATORY_MARKERS = /\b(imperatif|exige|exigee|obligatoire|indispensable|mandatory|required|eliminatoire)\b/;

const WORD_NUMBERS: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10 };

interface Block {
  rubric: Rubric;
  start: number;
  end: number;
}

export interface OfferExtraction {
  offer: StructuredOffer;
  /** Problèmes de validation : la version est alors enregistrée « à revoir ». */
  issues: string[];
  normalizedText: string;
}

function normHeading(line: string): string {
  return fold(line)
    .replace(/^[\s\d.)•▪●◦■\-–—*#|]+/, "")
    .replace(/[:.\s|_\-–—!?]+$/g, "")
    .replace(/\(.*?\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function rubricOf(line: string): Rubric | null {
  // « Expérience : 2 ans minimum » est une exigence écrite sur une ligne, pas un titre de rubrique.
  const body = line.replace(/^[\s\d.)•▪●◦■\-–—*#|]+/, "");
  if (/:\s*\S{2,}/.test(body) || /\d/.test(body) || (/[.;]\s*$/.test(body) && body.split(/\s+/).length > 3)) return null;
  const n = normHeading(line);
  if (!n || n.split(" ").length > 7) return null;
  for (const { key, kind } of RUBRIC_INDEX) if (n === key) return kind;
  // « Profil recherché (H/F) », « Vos missions principales seront : »
  for (const { key, kind } of RUBRIC_INDEX) if (key.length >= 5 && n.startsWith(key + " ") && n.split(" ").length <= 5) return kind;
  return null;
}

function splitBlocks(text: string): { blocks: Block[]; headingLines: Set<number> } {
  const blocks: Block[] = [];
  const headingLines = new Set<number>();
  let cur: Block = { rubric: "titre", start: 0, end: text.length };
  let pos = 0;
  let firstContent = true;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const kind = line ? rubricOf(line) : null;
    if (kind) {
      cur.end = pos;
      blocks.push(cur);
      headingLines.add(pos);
      cur = { rubric: kind, start: pos + raw.length + 1, end: text.length };
    } else if (line && firstContent && cur.rubric === "titre") {
      firstContent = false;
    }
    pos += raw.length + 1;
  }
  cur.end = text.length;
  blocks.push(cur);
  // Sans aucune rubrique, tout le texte est traité comme un profil.
  if (blocks.length === 1) blocks[0] = { rubric: "profil", start: 0, end: text.length };
  return { blocks: blocks.filter((b) => b.end > b.start), headingLines };
}

function blockAt(blocks: Block[], pos: number): Block | undefined {
  return blocks.find((b) => pos >= b.start && pos < b.end);
}

function sentenceAt(spans: Span[], pos: number): Span | undefined {
  return spans.find((s) => pos >= s.start && pos < s.end);
}

function prov(method: Provenance["method"], confidence: number, start?: number, end?: number): Provenance {
  return { method, confidence: Math.round(confidence * 100) / 100, extractor: OFFER_EXTRACTOR_VERSION, ...(start !== undefined ? { start, end } : {}) };
}

function importanceFor(sentence: string, rubric: Rubric): { importance: "obligatoire" | "souhaitee"; confidence: number } {
  const f = fold(sentence);
  if (PREF_MARKERS.test(f)) return { importance: "souhaitee", confidence: 0.85 };
  if (REQ_MARKERS.test(f)) return { importance: "obligatoire", confidence: 0.8 };
  if (rubric === "obligatoire") return { importance: "obligatoire", confidence: 0.75 };
  if (rubric === "souhaitee") return { importance: "souhaitee", confidence: 0.8 };
  // Sans marqueur, l'exigence est souhaitée par défaut ; le recruteur peut la passer en obligatoire.
  return { importance: "souhaitee", confidence: 0.5 };
}

export function cleanTitle(t: string): string {
  return t
    .replace(/\(?\s*\b(h\s*\/\s*f|f\s*\/\s*h|m\s*\/\s*f|f\s*\/\s*m|h-f|m\/w|w\/m)\b\s*\)?/gi, "")
    .replace(/^(offre d'emploi|recrutement|avis de recrutement|we are hiring|job offer|nous recrutons|recrute)\s*[:\-–]?\s*/i, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s:\-–|]+$/g, "")
    .trim();
}

function findTitle(text: string, headingLines: Set<number>): { raw: string; start: number; end: number; confidence: number } {
  const explicit = /(?:^|\n)\s*(?:intitul[ée] du poste|intitul[ée]|poste|titre du poste|job title|position|role|fonction)\s*:\s*([^\n]{3,150})/i.exec(text);
  if (explicit) {
    const raw = cleanTitle(explicit[1]!);
    const start = text.indexOf(explicit[1]!, explicit.index);
    return { raw, start, end: start + explicit[1]!.length, confidence: 0.9 };
  }
  let pos = 0;
  for (const raw of text.split("\n")) {
    const t = raw.trim();
    if (t && !headingLines.has(pos) && t.split(/\s+/).length <= 14 && !/^(offre d'emploi|recrutement|avis de recrutement|nous recrutons|we are hiring|job offer)\s*:?$/i.test(t)) {
      const start = pos + raw.indexOf(t);
      return { raw: cleanTitle(t) || t, start, end: start + t.length, confidence: 0.6 };
    }
    pos += raw.length + 1;
  }
  return { raw: "Offre sans intitulé", start: 0, end: 0, confidence: 0.1 };
}

function seniorityFrom(title: string, minYears?: number): StructuredOffer["seniority"] {
  const f = fold(title);
  if (/\b(stagiaire|stage|intern|internship|alternance|alternant|apprenti)\b/.test(f)) return "stage";
  if (/\b(directeur|directrice|director|dg|cto|cfo|ceo|coo|vp|vice-president)\b/.test(f)) return "direction";
  if (/\b(lead|principal|chef|head|manager|responsable|team leader)\b/.test(f)) return "lead";
  if (/\b(senior|sr|experimente|expert)\b/.test(f)) return "senior";
  if (/\b(confirme|intermediate|mid-level)\b/.test(f)) return "confirme";
  if (/\b(junior|jr|debutant|entry level|entry-level|graduate)\b/.test(f)) return "junior";
  if (minYears === undefined) return undefined;
  if (minYears < 2) return "junior";
  if (minYears < 5) return "confirme";
  if (minYears < 8) return "senior";
  return "lead";
}

const YEARS_PATTERNS: RegExp[] = [
  /(\d{1,2}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s*(?:a|-|to)\s*(\d{1,2}|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s*(?:ans?|annees?|years?)/,
  /(?:au moins|minimum|min\.?|plus de|at least|over|more than)\s*(\d{1,2}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|one|two|three|four|five|seven|eight|nine|ten)\s*\(?\d*\)?\s*(?:ans?|annees?|years?)/,
  /(\d{1,2}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|one|two|three|four|five|seven|eight|nine|ten)\s*\(?\d*\)?\s*\+?\s*(?:ans?|annees?|years?)\s*(?:minimum|au moins|ou plus|or more|\+)?\s*(?:d'|of|en|de)?\s*(?:experience|exp\b|pratique)/,
  /(?:experience|exp\.?)\s*(?:professionnelle\s*)?(?:de|d'au moins|minimum|of|:)\s*(\d{1,2}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s*(?:ans?|annees?|years?)/,
  // « Expérience confirmée (plus de 7 ans) », « Expérience : 2 ans minimum ».
  /(?:experience|exp\.?)[^.;\d]{0,40}?(?:plus de|au moins|minimum|>|\+)?\s*(\d{1,2}|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s*\+?\s*(?:ans?|annees?|years?)/,
];

/** Retire les puces et tirets de début de ligne d'un libellé. */
function cleanLabel(s: string): string {
  // Puce ou numérotation de liste (« - », « • », « 1. », « 2) ») ; un nombre suivi d'un mot est gardé.
  return s.replace(/^\s*(?:[•▪●◦■\-–—*>]+|\d{1,2}[.)](?=\s))\s*/, "").trim().slice(0, 300) || s.slice(0, 300);
}

function num(s: string): number {
  return /^\d+$/.test(s) ? Number(s) : (WORD_NUMBERS[s] ?? NaN);
}

function parseYears(sentence: string): { min: number; max?: number } | null {
  const f = fold(sentence);
  if (!/(experience|exp\b|ans minimum|years|pratique)/.test(f)) return null;
  const range = YEARS_PATTERNS[0]!.exec(f);
  if (range) {
    const a = num(range[1]!);
    const b = num(range[2]!);
    if (Number.isFinite(a) && Number.isFinite(b) && a <= b && b <= 40) return { min: a, max: b };
  }
  for (const re of YEARS_PATTERNS.slice(1)) {
    const m = re.exec(f);
    if (m) {
      const a = num(m[1]!);
      if (Number.isFinite(a) && a <= 40) return { min: a };
    }
  }
  if (/\b(debutants? acceptes?|sans experience|premiere experience|jeune diplome|no experience required|entry level)\b/.test(f)) return { min: 0 };
  return null;
}

function parseFullDate(s: string): string | undefined {
  const f = fold(s);
  let m = /(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})/.exec(f);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const months = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
  const en = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  m = /(\d{1,2})(?:er)?\s+([a-z]+)\s+(\d{4})/.exec(f);
  if (m) {
    let mo = months.indexOf(m[2]!);
    if (mo < 0) mo = en.indexOf(m[2]!);
    if (mo >= 0) return `${m[3]}-${String(mo + 1).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
  }
  return undefined;
}

export interface ExtractOfferOptions {
  /** Champs déjà structurés fournis par l'API : ils remplacent ceux de l'extracteur (méthode « fourni »). */
  provided?: Partial<StructuredOffer>;
}

export function extractOffer(fullText: string, opts: ExtractOfferOptions = {}): OfferExtraction {
  const text = fullText.normalize("NFC").replace(/\r\n?/g, "\n");
  const folded = fold(text);
  const { blocks, headingLines } = splitBlocks(text);
  const spans = sentences(text);
  const usable = (pos: number) => {
    const b = blockAt(blocks, pos);
    return b !== undefined && b.rubric !== "hors_sujet" && b.rubric !== "infos";
  };
  const provenance: Record<string, Provenance> = {};
  const requirements: Requirement[] = [];

  const title = findTitle(text, headingLines);
  provenance["title"] = prov("regle", title.confidence, title.start, title.end);

  const degreeSentences = spans.filter((s) => {
    const f = fold(s.text);
    return !/\bscrum master\b/.test(f) && DEGREE_RULES.some((r) => r.re.test(f));
  });

  // Compétences
  const bySkill = new Map<string, Requirement>();
  // « Power BI ou Tableau », « Salesforce, HubSpot ou Zoho » : une seule exigence, plusieurs réponses possibles.
  const mentions = findSkillMentions(text).filter((m) => !m.negated);
  const alternativesOf = new Map<number, string[]>();
  const absorbed = new Set<number>();
  for (let i = 0; i < mentions.length; i++) {
    if (absorbed.has(i)) continue;
    const group = [i];
    let hasOr = false;
    for (let j = i + 1; j < mentions.length; j++) {
      const between = fold(text.slice(mentions[group[group.length - 1]!]!.end, mentions[j]!.start));
      if (!/^\s*(?:,|,?\s*(?:ou|or|ou bien)|\/)\s*$/.test(between)) break;
      if (/\b(ou|or)\b|\//.test(between)) hasOr = true;
      group.push(j);
    }
    if (hasOr && group.length > 1) {
      const ids = [...new Set(group.map((g) => mentions[g]!.conceptId))];
      if (ids.length > 1) {
        alternativesOf.set(i, ids.slice(1));
        for (const g of group.slice(1)) absorbed.add(g);
      }
    }
  }
  for (const [mi, m] of mentions.entries()) {
    if (absorbed.has(mi)) continue;
    const inTitle = m.start >= title.start && m.end <= title.end;
    if (!inTitle && !usable(m.start)) continue;
    // Dans une phrase qui cite un diplôme, les domaines (« Bac+3 en commerce ou marketing ») décrivent la formation.
    if (!inTitle && degreeSentences.some((s) => m.start >= s.start && m.end <= s.end)) continue;
    const concept = SKILL_BY_ID.get(m.conceptId);
    if (!concept) continue;
    const block = blockAt(blocks, m.start);
    const sent = sentenceAt(spans, m.start) ?? { text: text.slice(m.start, m.end), start: m.start, end: m.end };
    let { importance, confidence } = inTitle ? { importance: "obligatoire" as const, confidence: 0.6 } : importanceFor(sent.text, block?.rubric ?? "profil");
    if (block?.rubric === "missions" && importance === "souhaitee") confidence = Math.min(confidence, 0.5);
    const soft = concept.category === "soft";
    const weight = (importance === "obligatoire" ? 3 : 1) * (soft ? 0.5 : 1);
    const years = parseYears(sent.text);
    const eliminatory = Boolean(concept.credential && ELIMINATORY_MARKERS.test(fold(sent.text)));
    const req: Requirement = {
      key: `competence:${concept.id}`,
      type: "competence",
      label: alternativesOf.has(mi) ? [concept.fr, ...alternativesOf.get(mi)!.map((a) => SKILL_BY_ID.get(a)?.fr ?? a)].join(" ou ") : concept.fr,
      conceptId: concept.id,
      ...(alternativesOf.has(mi) ? { alternatives: alternativesOf.get(mi) } : {}),
      importance,
      eliminatory,
      weight,
      ...(years && years.min > 0 ? { minYears: years.min } : {}),
      provenance: prov(m.method, Math.min(confidence, m.confidence), sent.start, sent.end),
    };
    const prev = bySkill.get(concept.id);
    if (!prev || rankReq(req) > rankReq(prev)) bySkill.set(concept.id, prev ? { ...req, minYears: req.minYears ?? prev.minYears } : req);
    else if (req.minYears && !prev.minYears) prev.minYears = req.minYears;
  }
  requirements.push(...bySkill.values());

  // Expérience globale : une phrase avec un nombre d'années et sans compétence nommée.
  let experience: StructuredOffer["experience"];
  for (const s of spans) {
    if (!usable(s.start) && !(s.start >= title.start && s.end <= title.end)) continue;
    const y = parseYears(s.text);
    if (!y) continue;
    // « 4 ans d'expérience en comptabilité » fixe aussi l'expérience globale attendue pour le poste.
    if (experience?.minYears !== undefined && experience.minYears >= y.min) continue;
    experience = { minYears: y.min, ...(y.max !== undefined ? { maxYears: y.max } : {}) };
    provenance["experience"] = prov("regle", 0.85, s.start, s.end);
    if (y.min > 0) {
      const imp = importanceFor(s.text, blockAt(blocks, s.start)?.rubric ?? "profil");
      const existing = requirements.findIndex((r) => r.key === "experience:globale");
      const req: Requirement = {
        key: "experience:globale",
        type: "experience",
        label: cleanLabel(s.text),
        importance: imp.importance,
        eliminatory: false,
        weight: imp.importance === "obligatoire" ? 3 : 1,
        minYears: y.min,
        provenance: prov("regle", Math.min(0.85, imp.confidence + 0.1), s.start, s.end),
      };
      if (existing >= 0) requirements[existing] = req;
      else requirements.push(req);
    }
  }

  // Formation
  let education: StructuredOffer["education"];
  for (const s of spans) {
    if (!usable(s.start)) continue;
    const f = fold(s.text);
    if (/\bscrum master\b/.test(f)) continue;
    const levels: { eqf: number; idx: number; len: number }[] = [];
    for (const r of DEGREE_RULES) {
      const re = new RegExp(r.re.source, "g");
      for (const m of f.matchAll(re)) levels.push({ eqf: r.eqf, idx: m.index ?? 0, len: m[0].length });
    }
    if (levels.length === 0) continue;
    // Plusieurs diplômes cités (« Bac+3 à Bac+5 ») : le plus bas est le minimum demandé.
    const min = levels.reduce((a, b) => (b.eqf < a.eqf ? b : a));
    // La première phrase qui cite un diplôme fait foi ; dans une phrase, le niveau le plus bas est le minimum.
    if (education) continue;
    const last = levels.reduce((a, b) => (b.idx > a.idx ? b : a));
    const fieldM = /^\s*(?:\d\s*)?(?:,\s*)?(?:ou equivalent\s*)?(?:en|in|de|d'|of|dans le domaine (?:de|du|des)|option|specialite|filiere)\s+([^,;.()]{3,80})/.exec(f.slice(last.idx + last.len));
    const field = fieldM ? s.text.slice(last.idx + last.len).slice(fieldM.index + fieldM[0].indexOf(fieldM[1]!), fieldM.index + fieldM[0].indexOf(fieldM[1]!) + fieldM[1]!.length).trim() : undefined;
    education = { eqfLevel: min.eqf, ...(field ? { field } : {}) };
    provenance["education"] = prov("regle", 0.85, s.start, s.end);
    const imp = importanceFor(s.text, blockAt(blocks, s.start)?.rubric ?? "profil");
    const req: Requirement = {
      key: "formation",
      type: "formation",
      label: cleanLabel(s.text),
      importance: imp.importance,
      eliminatory: false,
      weight: imp.importance === "obligatoire" ? 3 : 1,
      eqfLevel: min.eqf,
      ...(field ? { field } : {}),
      provenance: prov("regle", Math.min(0.85, imp.confidence + 0.1), s.start, s.end),
    };
    const existing = requirements.findIndex((r) => r.key === "formation");
    if (existing >= 0) requirements[existing] = req;
    else requirements.push(req);
  }

  // Langues demandées (la langue dans laquelle l'offre est écrite n'est retenue que si elle est citée).
  const langLines = spans.filter((s) => usable(s.start));
  const langs = findLanguages(langLines.map((s) => ({ text: s.text, start: s.start })), true);
  for (const l of langs) {
    const s = langLines.find((x) => l.evidence && x.start === l.evidence.start);
    if (!s) continue;
    const f = fold(s.text);
    // « Bilingue » dans une offre : niveau C1 exigé dans chaque langue.
    let level: Cefr = l.levelStated ? (l.level === "C2" && /\bbilingue|bilingual\b/.test(f) ? "C1" : l.level) : "B2";
    if (l.levelStated && l.level === "C2" && /\b(maternelle|native|natif)\b/.test(f)) level = "C2";
    const imp = importanceFor(s.text, blockAt(blocks, s.start)?.rubric ?? "profil");
    const name = LANGUAGE_NAMES.find((n) => n.code === l.code)?.fr ?? l.code;
    requirements.push({
      key: `langue:${l.code}`,
      type: "langue",
      label: `${name} (${level})`,
      languageCode: l.code,
      cefr: level,
      importance: imp.importance,
      eliminatory: false,
      weight: imp.importance === "obligatoire" ? 3 : 1,
      provenance: prov("regle", l.levelStated ? 0.85 : 0.6, s.start, s.end),
    });
  }

  // Lieu et mode de travail
  let location: StructuredOffer["location"];
  {
    const lieu = /(?:^|\n)\s*(?:lieu(?: de travail)?|localisation|location|ville|poste bas[ée] [àa]|bas[ée] [àa]|based in|lieu d'affectation)\s*:?\s*([^\n]{2,120})/i.exec(text);
    const place = lieu ? findPlace(lieu[1]!) : findPlace(text.slice(0, Math.min(text.length, 1500)));
    const finalPlace = place.city || place.country ? place : findPlace(text);
    let mode: "sur_site" | "hybride" | "teletravail" = "sur_site";
    let remoteShare: number | undefined;
    if (/\b(hybride|hybrid|teletravail partiel|partiellement en teletravail)\b/.test(folded)) mode = "hybride";
    const days = /(\d)\s*jours?\s*(?:de\s*)?(?:teletravail|remote)/.exec(folded);
    if (days) {
      mode = "hybride";
      remoteShare = Math.min(100, Number(days[1]) * 20);
    }
    if (/\b(full remote|100\s*%\s*(?:teletravail|remote|a distance)|teletravail (?:complet|total|integral)|entierement a distance|fully remote|remote only|poste a distance|travail a distance)\b/.test(folded)) mode = "teletravail";
    if (finalPlace.city || finalPlace.country || mode !== "sur_site") {
      location = { ...(finalPlace.city ? { city: finalPlace.city } : {}), ...(finalPlace.country ? { country: finalPlace.country } : {}), mode, ...(remoteShare !== undefined ? { remoteShare } : {}) };
      const ps = lieu ? lieu.index : undefined;
      provenance["location"] = prov("regle", lieu ? 0.85 : 0.6, ps, ps !== undefined ? ps + lieu![0].length : undefined);
      if (mode !== "teletravail" && (finalPlace.city || finalPlace.country)) {
        requirements.push({
          key: "localisation",
          type: "localisation",
          label: [finalPlace.city, finalPlace.country].filter(Boolean).join(", ") + (mode === "hybride" ? " (hybride)" : ""),
          importance: "souhaitee",
          eliminatory: false,
          weight: 1,
          provenance: provenance["location"]!,
        });
      }
    }
  }

  // Contrat
  let contract: StructuredOffer["contract"];
  {
    const map: [RegExp, NonNullable<StructuredOffer["contract"]>["type"]][] = [
      [/\bcdi\b|contrat a duree indeterminee|permanent contract|full-time permanent/, "CDI"],
      [/\bcdd\b|contrat a duree determinee|fixed-term/, "CDD"],
      [/\b(alternance|apprentissage|contrat de professionnalisation)\b/, "alternance"],
      [/\b(stage|internship|stagiaire)\b/, "stage"],
      [/\b(freelance|independant|mission freelance|portage salarial)\b/, "freelance"],
      [/\b(interim|interimaire|temporary agency)\b/, "interim"],
    ];
    for (const [re, type] of map) {
      const m = re.exec(folded);
      if (m) {
        const dur = /(\d{1,2})\s*mois/.exec(folded.slice(Math.max(0, (m.index ?? 0) - 80), (m.index ?? 0) + 120));
        contract = { type, ...(dur && (type === "CDD" || type === "stage" || type === "alternance" || type === "interim") ? { durationMonths: Number(dur[1]) } : {}) };
        provenance["contract"] = prov("regle", 0.8, m.index, (m.index ?? 0) + m[0].length);
        break;
      }
    }
  }

  // Salaire
  let salary: StructuredOffer["salary"];
  {
    const cur = "(fcfa|f\\s?cfa|xaf|cfa|€|eur|euros?|usd|\\$|k€)";
    const amount = "(\\d{1,3}(?:[\\s.\\u202f]\\d{3})+|\\d+(?:[.,]\\d+)?\\s*k?)";
    const re = new RegExp(`${amount}\\s*${cur}?\\s*(?:-|a|à|to|et)\\s*${amount}\\s*${cur}|${amount}\\s*${cur}`, "g");
    for (const line of text.split("\n")) {
      const fl = fold(line);
      if (!/(salaire|remuneration|salary|package|brut|net|fcfa|xaf|€|\$|euros?)/.test(fl)) continue;
      const m = re.exec(fl);
      re.lastIndex = 0;
      if (!m) continue;
      const parse = (s?: string) => {
        if (!s) return undefined;
        const k = /k$/.test(s.trim());
        const n = Number(s.replace(/[\s.\u202f]/g, "").replace(",", ".").replace(/k$/, ""));
        return Number.isFinite(n) ? (k ? n * 1000 : n) : undefined;
      };
      const min = parse(m[1] ?? m[5]);
      const max = parse(m[3]);
      const c = (m[4] ?? m[2] ?? m[6] ?? "").trim();
      const currency = /fcfa|f\s?cfa|xaf|cfa/.test(c) ? "XAF" : /€|eur|k€/.test(c) ? "EUR" : /usd|\$/.test(c) ? "USD" : undefined;
      if (!currency || min === undefined || min < 10) continue;
      const period = /\b(par an|annuel|annuelle|\/an|per year|yearly|per annum|k€)\b/.test(fl) ? "an" : /\b(par jour|\/jour|tjm|daily)\b/.test(fl) ? "jour" : /\b(heure|hourly|\/h)\b/.test(fl) ? "heure" : "mois";
      const basis = /\bbrut|gross\b/.test(fl) ? "brut" : /\bnet\b/.test(fl) ? "net" : undefined;
      salary = { min, ...(max !== undefined && max >= min ? { max } : {}), currency, period, ...(basis ? { basis } : {}) };
      const idx = text.indexOf(line);
      provenance["salary"] = prov("regle", 0.8, idx, idx + line.length);
      break;
    }
  }

  // Dates
  let dates: StructuredOffer["dates"];
  {
    const closes = /(?:date limite(?: de (?:depot|candidature|reception))?|avant le|au plus tard le|deadline|closing date|cloture)\s*:?\s*([^\n]{6,40})/.exec(folded);
    const published = /(?:publiee? le|date de publication|posted on)\s*:?\s*([^\n]{6,40})/.exec(folded);
    const starts = /(?:prise de (?:poste|fonction)|date de debut|start date|demarrage)\s*:?\s*([^\n]{6,40})/.exec(folded);
    const d = {
      ...(published && parseFullDate(published[1]!) ? { published: parseFullDate(published[1]!) } : {}),
      ...(closes && parseFullDate(closes[1]!) ? { closes: parseFullDate(closes[1]!) } : {}),
      ...(starts && parseFullDate(starts[1]!) ? { starts: parseFullDate(starts[1]!) } : {}),
    };
    if (Object.keys(d).length) {
      dates = d;
      provenance["dates"] = prov("regle", 0.8);
    }
  }

  // Exigences en texte libre : lignes des rubriques d'exigences qui ne citent rien de connu.
  let freeIdx = 0;
  for (const b of blocks) {
    if (b.rubric !== "obligatoire" && b.rubric !== "souhaitee" && b.rubric !== "profil") continue;
    for (const s of spans) {
      if (s.start < b.start || s.end > b.end) continue;
      if (s.text.length < 15 || s.text.length > 220) continue;
      const covered = requirements.some((r) => r.provenance.start !== undefined && r.provenance.start <= s.start && (r.provenance.end ?? 0) >= s.end);
      if (covered) continue;
      const f = fold(s.text);
      if (findSkillMentions(s.text).length > 0) continue;
      if (/(salaire|remuneration|avantages|\bcv\b|lettre de motivation|candidature|postuler|envoyer|email|contact|contrat|\bcdi\b|\bcdd\b|lieu|localisation|date limite|prise de poste)/.test(f)) continue;
      const imp = importanceFor(s.text, b.rubric);
      requirements.push({
        key: `autre:${++freeIdx}`,
        type: "autre",
        label: cleanLabel(s.text),
        importance: imp.importance,
        eliminatory: false,
        weight: imp.importance === "obligatoire" ? 2 : 0.5,
        provenance: prov("regle", 0.5, s.start, s.end),
      });
      if (freeIdx >= 12) break;
    }
  }

  const seniority = seniorityFrom(title.raw, experience?.minYears);
  if (seniority) provenance["seniority"] = prov("regle", 0.6, title.start, title.end);

  let offer: StructuredOffer = {
    schemaVersion: OFFER_SCHEMA_VERSION,
    language: detectLanguage(text),
    title: { raw: title.raw },
    ...(seniority ? { seniority } : {}),
    ...(experience ? { experience } : {}),
    ...(education ? { education } : {}),
    ...(location ? { location } : {}),
    ...(contract ? { contract } : {}),
    ...(salary ? { salary } : {}),
    ...(dates ? { dates } : {}),
    requirements,
    provenance,
  };
  if (opts.provided) offer = applyProvided(offer, opts.provided);

  const parsed = StructuredOfferSchema.safeParse(offer);
  const issues = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".") || "offre"} : ${i.message}`);
  return { offer: parsed.success ? parsed.data : offer, issues, normalizedText: text };
}

function rankReq(r: Requirement): number {
  return (r.importance === "obligatoire" ? 10 : 0) + r.provenance.confidence;
}

/** Les champs fournis par l'API remplacent ceux de l'extracteur ; leur provenance devient « fourni ». */
function applyProvided(offer: StructuredOffer, provided: Partial<StructuredOffer>): StructuredOffer {
  const out: StructuredOffer = { ...offer, provenance: { ...offer.provenance } };
  const fields = ["title", "seniority", "experience", "education", "location", "contract", "salary", "dates"] as const;
  for (const f of fields) {
    if (provided[f] !== undefined) {
      (out as Record<string, unknown>)[f] = provided[f];
      out.provenance[f] = { method: "fourni", confidence: 1, extractor: "api" };
    }
  }
  if (provided.requirements) {
    const byKey = new Map(out.requirements.map((r) => [r.key, r]));
    for (const r of provided.requirements) byKey.set(r.key, { ...r, provenance: { method: "fourni", confidence: 1, extractor: "api" } });
    out.requirements = [...byKey.values()];
  }
  return out;
}
