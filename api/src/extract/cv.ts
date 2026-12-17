// Extraction structurée d'un CV à partir du DocumentModel : postes, formation, langues,
// compétences, lieu, passages pour la sémantique. Chaque information garde son passage source.

import type { CvEducation, CvJob, CvLanguage, CvProfile, CvSkill, DocumentModel, Evidence, Line, Section, SectionKind } from "../domain/types.js";
import { detectSections, sectionAt } from "../ingest/sections.js";
import { SKILL_BY_ID } from "../knowledge/skills.js";
import { CITIES, COUNTRIES, DEGREE_RULES, SCOLARITE_MASTER_FALSE } from "../knowledge/tables.js";
import { findPeriods, findSingleDates, mergedYears, splitPeriod, subtractIntervals, type Period } from "./dates.js";
import { findLanguages } from "./languages.js";
import { maskDocument } from "./sensitive.js";
import { findSkillMentions } from "./skills.js";
import { detectLanguage, fold, sentences } from "./text.js";

export const CV_EXTRACTOR_VERSION = "cv-extract-1.1.0";

export const INTERNSHIP_RE = /\b(stage|stagiaire|intern|internship|alternance|alternant|apprenti|apprentissage|trainee|work-study|attache de recherche stagiaire)\b/;
const BULLET_RE = /^\s*[•▪●◦■\-–*>✓✔➢➤►]\s*/;
const TITLE_HINT =
  /\b(developpeur|developer|ingenieur|engineer|chef|responsable|assistant|analyste|analyst|consultant|directeur|director|technicien|comptable|accountant|commercial|charge|administrateur|administrator|architecte|architect|designer|stagiaire|intern|scientist|lead|head|officer|manager|specialiste|specialist|expert|gestionnaire|coordinateur|coordinator|auditeur|auditor|juriste|infirmier|nurse|enseignant|teacher|formateur|trainer|logisticien|data|devops|programmeur|programmer|webmaster|support|operateur|agent|conseiller|controleur|caissier|secretaire|vendeur|delegue|redacteur|community)\b/;

export interface CvExtraction {
  profile: CvProfile;
  maskedText: string;
}

export function extractCv(doc: DocumentModel, referenceDate: number): CvExtraction {
  const masked = maskDocument(doc);
  const mdoc = masked.doc;
  const text = mdoc.text;
  const sections = detectSections(mdoc.lines, text.length);
  const language = detectLanguage(text);

  const linesIn = (kinds: SectionKind[]) => mdoc.lines.filter((l) => kinds.includes(sectionAt(sections, l.start)?.kind ?? "other"));
  const hasKind = (k: SectionKind) => sections.some((s) => s.kind === k);

  // Postes : rubrique expérience (et bénévolat) ; à défaut, toute ligne datée hors formation.
  let jobLines = linesIn(["experience", "volunteer"]);
  if (!hasKind("experience")) jobLines = mdoc.lines.filter((l) => !["education", "certifications", "languages", "header", "personal"].includes(sectionAt(sections, l.start)?.kind ?? "other"));
  const jobs = extractJobs(jobLines, text, referenceDate, false);
  const projects = extractJobs(linesIn(["projects"]), text, referenceDate, true);
  for (const j of jobs) if (sectionAt(sections, j.evidence.start)?.kind === "volunteer") j.internship = true;

  const education = extractEducation(hasKind("education") ? linesIn(["education", "certifications"]) : mdoc.lines.filter((l) => !["experience", "projects"].includes(sectionAt(sections, l.start)?.kind ?? "other")), text);

  const langLines = hasKind("languages") ? linesIn(["languages"]) : mdoc.lines;
  const languages = findLanguages(langLines.map((l) => ({ text: l.text, start: l.start })), hasKind("languages"));
  const docLang = language === "fr" ? "fr" : language === "en" ? "en" : null;
  if (docLang && !languages.some((l) => l.code === docLang)) {
    // Le CV est rédigé dans cette langue : on suppose un bon niveau, sans le compter comme déclaré.
    languages.push({ code: docLang, level: "C1", levelStated: false });
  }

  const skills = aggregateSkills(text, sections, [...jobs, ...projects], referenceDate);

  // Expérience totale : emplois fusionnés, stages et bénévolat à 0,5 sur les périodes non déjà couvertes.
  const toInterval = (j: CvJob): [number, number] => [j.start, j.end ?? referenceDate];
  const full = jobs.filter((j) => !j.internship).map(toInterval);
  const interns = subtractIntervals(jobs.filter((j) => j.internship).map(toInterval), full);
  const totalExperienceYears = mergedYears(full) + 0.5 * mergedYears(interns);

  const mobility = /\b(mobilite (geographique|nationale|internationale|totale)|mobile|pret a demenager|prete a demenager|disponible pour (une )?(relocalisation|mutation|demenager)|willing to relocate|open to relocation|ouvert a la mobilite)\b/.test(fold(text));

  const passages = buildPassages(text, sections);

  return {
    maskedText: text,
    profile: {
      extractorVersion: CV_EXTRACTOR_VERSION,
      language,
      sections,
      skills,
      jobs: [...jobs, ...projects],
      education,
      languages,
      location: { city: masked.homeCity, country: masked.homeCountry, mobility },
      totalExperienceYears: Math.round(totalExperienceYears * 100) / 100,
      passages,
      masked: [...masked.counts.entries()].map(([kind, count]) => ({ kind, count })),
      hiddenText: doc.hiddenText,
      quality: doc.quality,
      referenceDate,
    },
  };
}

function isBullet(l: Line): boolean {
  return BULLET_RE.test(l.text);
}

function words(t: string): number {
  return t.split(/\s+/).filter(Boolean).length;
}

function extractJobs(lines: Line[], text: string, ref: number, project: boolean): CvJob[] {
  if (lines.length === 0) return [];
  const periods: (Period | null)[] = lines.map((l) => {
    const ps = findPeriods(l.text).filter((p) => p.start <= ref + 0.1);
    return ps[0] ?? null;
  });
  // Période coupée sur deux lignes : la seconde ligne fait partie de la date, pas de l'intitulé.
  const consumed = new Set<number>();
  for (let i = 0; i + 1 < lines.length; i++) {
    if (periods[i] || periods[i + 1] || consumed.has(i)) continue;
    const p = splitPeriod(lines[i]!.text, lines[i + 1]!.text);
    if (p && p.start <= ref + 0.1) {
      periods[i] = p;
      consumed.add(i + 1);
    }
  }
  const anchors = periods.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  const jobs: CvJob[] = [];
  const blockStarts: number[] = [];
  for (const [k, a] of anchors.entries()) {
    const prevAnchor = k > 0 ? anchors[k - 1]! : -1;
    const header: number[] = [];
    const anchorLine = lines[a]!;
    const period = periods[a]!;
    const rest = (anchorLine.text.slice(0, period.index) + " " + anchorLine.text.slice(period.index + period.length)).replace(/[|()\-–—,:]+\s*$/g, "").trim();
    for (let i = a - 1; i > prevAnchor && header.length < 2; i--) {
      const l = lines[i]!;
      if (consumed.has(i) || isBullet(l) || periods[i] || words(l.text) > 12 || /[.;]$/.test(l.text.trim())) break;
      // Deux lignes appartiennent au même bloc si elles sont proches verticalement et sur la même page.
      if (l.page !== anchorLine.page || l.column !== anchorLine.column) break;
      header.unshift(i);
    }
    let forward: number[] = [];
    if (header.length === 0 && words(rest) < 2) {
      for (let i = a + 1; i < lines.length && forward.length < 2; i++) {
        if (consumed.has(i)) continue;
        const l = lines[i]!;
        if (isBullet(l) || periods[i] || words(l.text) > 12) break;
        forward.push(i);
      }
    }
    if (header.length === 0 && words(rest) >= 2) forward = [];
    blockStarts.push(header[0] ?? a);
    const headerTexts = [...header.map((i) => lines[i]!.text), rest, ...forward.map((i) => lines[i]!.text)].filter((t) => t.trim().length > 0);
    const { title, employer } = splitTitleEmployer(headerTexts);
    const headerFold = fold(headerTexts.join(" "));
    jobs.push({
      title,
      employer,
      start: period.start,
      end: period.end === null ? null : Math.min(period.end, ref),
      internship: INTERNSHIP_RE.test(headerFold),
      evidence: { text: "", start: 0, end: 0 },
      skillIds: [],
      project,
    });
  }
  for (const [k, job] of jobs.entries()) {
    const startLine = lines[blockStarts[k]!]!;
    const nextStart = blockStarts[k + 1];
    const endLine = nextStart !== undefined ? lines[nextStart - 1]! : lines[lines.length - 1]!;
    const start = startLine.start;
    const end = Math.max(endLine.end, startLine.end);
    job.evidence = { text: text.slice(start, end), start, end, section: project ? "projects" : "experience" };
  }
  return jobs;
}

function splitTitleEmployer(parts: string[]): { title?: string; employer?: string } {
  const pieces = parts
    .flatMap((p) => p.split(/\s{3,}|\s+[|@–—-]\s+|\s*\|\s*|,\s+|\s+chez\s+|\s+at\s+/i))
    .map((p) => p.replace(/^[\s:–—-]+|[\s:–—-]+$/g, "").trim())
    .filter((p) => p.length > 1 && !/^\[[A-Z_]+\]$/.test(p));
  if (pieces.length === 0) return {};
  const titleIdx = pieces.findIndex((p) => TITLE_HINT.test(fold(p)));
  const ti = titleIdx >= 0 ? titleIdx : 0;
  const title = pieces[ti];
  const employer = pieces.find((p, i) => i !== ti && p.split(/\s+/).length <= 8 && !TITLE_HINT.test(fold(p)));
  return { title, employer };
}

function extractEducation(lines: Line[], text: string): CvEducation[] {
  const out: CvEducation[] = [];
  for (const [i, l] of lines.entries()) {
    const f = fold(l.text);
    if (SCOLARITE_MASTER_FALSE.test(f)) continue;
    let best: { eqf: number; label: string; idx: number; len: number } | null = null;
    for (const r of DEGREE_RULES) {
      const m = r.re.exec(f);
      if (m && (!best || r.eqf > best.eqf)) best = { eqf: r.eqf, label: r.label, idx: m.index, len: m[0].length };
    }
    if (!best) continue;
    const after = l.text.slice(best.idx + best.len);
    let field = /^\s*(?:\d\s*)?(?:en|in|de|d'|of|option|sp[ée]cialit[ée]|fili[èe]re|:|-|–)\s*([^,;|()\d]{3,70})/i.exec(after)?.[1]?.trim();
    const next = lines[i + 1];
    if (!field && next && !DEGREE_RULES.some((r) => r.re.test(fold(next.text))) && findSingleDates(next.text).length === 0 && next.text.split(/\s+/).length <= 10) {
      const m = /^(?:en|in|option|sp[ée]cialit[ée]|fili[èe]re)?\s*:?\s*([^,;|()\d]{3,70})/i.exec(next.text);
      if (m && /^(en|in|option|sp[ée]cialit[ée]|fili[èe]re)\b/i.test(next.text)) field = m[1]!.trim();
    }
    const years = [...findSingleDates(l.text), ...(next ? findSingleDates(next.text) : [])].map((d) => Math.floor(d.value));
    out.push({
      label: l.text.trim(),
      eqfLevel: best.eqf,
      field: field?.replace(/\s+/g, " "),
      year: years.length ? Math.max(...years) : undefined,
      evidence: { text: l.text, start: l.start, end: l.end, section: "education" },
    });
  }
  return out;
}

function aggregateSkills(text: string, sections: Section[], jobs: CvJob[], ref: number): CvSkill[] {
  const ignore = new Set<SectionKind>(["interests", "references", "personal"]);
  const byConcept = new Map<string, CvSkill>();
  const jobIntervals = new Map<string, [number, number][]>();
  for (const m of findSkillMentions(text)) {
    const sec = sectionAt(sections, m.start);
    if (sec && ignore.has(sec.kind)) continue;
    if (m.negated) continue;
    const concept = SKILL_BY_ID.get(m.conceptId);
    if (!concept) continue;
    const ev: Evidence = { text: lineAround(text, m.start, m.end), start: m.start, end: m.end, section: sec?.kind };
    const job = jobs.find((j) => m.start >= j.evidence.start && m.end <= j.evidence.end);
    let s = byConcept.get(m.conceptId);
    if (!s) {
      s = {
        conceptId: m.conceptId,
        label: concept.fr,
        mention: m.mention,
        method: m.method,
        confidence: m.confidence,
        evidence: [],
        inExperience: false,
        level: m.level,
      };
      byConcept.set(m.conceptId, s);
    } else {
      if (m.confidence > s.confidence) {
        s.confidence = m.confidence;
        s.method = m.method;
        s.mention = m.mention;
      }
      if (m.level === "normal") s.level = "normal";
    }
    if (s.evidence.length < 5) s.evidence.push(ev);
    if (job) {
      s.inExperience = true;
      if (!job.skillIds.includes(m.conceptId)) job.skillIds.push(m.conceptId);
      const end = job.end ?? ref;
      s.lastUsed = Math.max(s.lastUsed ?? -Infinity, end);
      if (!job.project) {
        const arr = jobIntervals.get(m.conceptId) ?? [];
        arr.push([job.start, end]);
        jobIntervals.set(m.conceptId, arr);
      }
    }
  }
  // Les preuves tirées d'une expérience passent en premier.
  for (const s of byConcept.values()) {
    s.evidence.sort((a, b) => Number(b.section === "experience" || b.section === "projects") - Number(a.section === "experience" || a.section === "projects"));
    const iv = jobIntervals.get(s.conceptId);
    if (iv) s.years = Math.round(mergedYears(iv) * 100) / 100;
  }
  return [...byConcept.values()];
}

function lineAround(text: string, start: number, end: number): string {
  const ls = text.lastIndexOf("\n", start - 1) + 1;
  let le = text.indexOf("\n", end);
  if (le === -1) le = text.length;
  return text.slice(ls, le).trim().slice(0, 300);
}

const PASSAGE_KINDS = new Set<SectionKind>(["summary", "experience", "projects", "skills", "education", "certifications", "header", "volunteer", "other"]);

const PLACE_WORDS = new Set([...CITIES, ...COUNTRIES].flatMap((p) => p.aliases));

/**
 * En-tête du CV : seul le titre (« Data Analyst ») sert à la proximité de contenu. Le lieu, les
 * coordonnées masquées et l'état civil n'y ont pas leur place : sinon un CV dont l'en-tête porte
 * la ville de l'offre gagnerait des points de « contenu » qu'un autre, même ville en colonne, n'a pas.
 */
function headerTitleLines(text: string, sec: Section): Evidence[] {
  const out: Evidence[] = [];
  let pos = sec.start;
  for (const raw of text.slice(sec.start, sec.end).split("\n")) {
    const start = pos;
    pos += raw.length + 1;
    const pieces = raw.split(/\s*[|·•]\s*/).map((t) => t.trim()).filter(Boolean);
    const kept = pieces.filter((t) => {
      const f = fold(t);
      // Un chiffre isolé reste permis (« Commercial B2B », « Développeur Web 3 ») ; une suite de chiffres
      // signale une date, un téléphone ou une adresse.
      if (/\d{3,}|\d[\/.-]\d|\[[A-Z_]+\]|@/.test(t) || t.split(/\s+/).length > 8) return false;
      const words = f.split(/[^a-z'-]+/).filter(Boolean);
      return words.length > 0 && !words.every((w) => PLACE_WORDS.has(w) || w.length <= 2);
    });
    if (kept.length) out.push({ text: kept.join(" "), start, end: start + raw.length, section: "header" });
  }
  return out.slice(0, 3);
}

function buildPassages(text: string, sections: Section[]): Evidence[] {
  const out: Evidence[] = [];
  for (const sec of sections) {
    if (sec.kind === "header") {
      out.push(...headerTitleLines(text, sec));
      continue;
    }
    if (!PASSAGE_KINDS.has(sec.kind)) continue;
    const body = text.slice(sec.start, sec.end);
    // Les lignes courtes successives (listes de compétences) sont regroupées pour garder du contexte.
    let buf: Evidence | null = null;
    for (const s of sentences(body)) {
      const ev: Evidence = { text: s.text, start: sec.start + s.start, end: sec.start + s.end, section: sec.kind };
      if (/^\[[A-Z_]+\]$/.test(ev.text.trim())) continue;
      if (buf && buf.text.length < 60) {
        buf = { text: buf.text + " " + ev.text, start: buf.start, end: ev.end, section: sec.kind };
      } else {
        if (buf) out.push(buf);
        buf = ev;
      }
    }
    if (buf) out.push(buf);
  }
  // Le titre du CV (« Data Analyst ») est court mais très parlant : on le garde même seul.
  return out.filter((p) => p.text.trim().length >= (p.section === "header" ? 5 : 15)).slice(0, 200);
}
