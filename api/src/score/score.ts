// Note d'adéquation CV / offre sur 100, déterministe et expliquée critère par critère.
// Formules de l'étude (V1 réglée à la main) :
//   m_r = max_c sim(r, c) · f_preuve · f_récence · f_niveau
//   Score = 100 · G · Σ W_k S_k / Σ W_k   (critères sans information exclus, poids renormalisés)
//   G = min(1, 0,4 + 0,6 · C_oblig / 0,8)
// Aucun modèle génératif : le sens vient du référentiel de compétences et, quand le service
// d'inférence répond, de la similarité entre plongements (embeddings).

import type { CvJob, CvProfile, CvSkill, Evidence } from "../domain/types.js";
import { rank } from "../extract/languages.js";
import { fold, sentences, STOPWORDS, words } from "../extract/text.js";
import { mergedYears, subtractIntervals } from "../extract/dates.js";
import { findSkillMentions } from "../extract/skills.js";
import { SKILL_BY_ID } from "../knowledge/skills.js";
import type { Requirement, StructuredOffer } from "../schemas/offer.js";
import { SCORE_CONFIG, SCORE_CONFIG_VERSION, type CriterionKey } from "./config.js";

export type SemanticFn = (queries: string[], passages: string[]) => Promise<{ matrix: number[][]; calibration?: { lo: number; hi: number }; model?: string } | null>;

export interface ScoreInput {
  offer: StructuredOffer;
  offerText: string;
  cv: CvProfile;
  /** Texte du CV après masquage. */
  cvText: string;
  semantic?: SemanticFn | null;
}

export interface RequirementResult {
  key: string;
  type: Requirement["type"];
  label: string;
  importance: Requirement["importance"];
  eliminatory: boolean;
  weight: number;
  criterion: CriterionKey;
  /** Couverture de l'exigence entre 0 et 1. */
  match: number;
  /** La réponse du CV est nette (présente et prouvée, ou clairement absente). */
  clear: boolean;
  matchedBy?: { conceptId: string; label: string; relation: string };
  factors?: { similarity: number; proof: number; recency: number; level: number };
  evidence: Evidence[];
  note: string;
  pointsLost: number;
}

export interface CriterionResult {
  key: CriterionKey;
  label: string;
  /** Poids après exclusion des critères sans information. */
  weight: number;
  score: number | null;
  points: number;
  pointsMax: number;
  note: string;
}

export interface ScoreResult {
  configVersion: string;
  status: "ok" | "non_eligible" | "illisible";
  score: number | null;
  scoreBeforeGate: number | null;
  band: string | null;
  bandIsProvisional: true;
  gate: { value: number; requiredCovered: number; requiredTotal: number; pointsLost: number };
  eligibility: { eligible: boolean; reasons: string[] };
  confidence: { value: number; label: "haute" | "moyenne" | "faible"; reasons: string[] };
  criteria: CriterionResult[];
  requirements: RequirementResult[];
  strengths: string[];
  gaps: string[];
  semanticUsed: boolean;
  semanticModel?: string;
  /**
   * Départage entre notes égales (0 à 1) : années d'expérience en rapport avec le poste et
   * années de pratique des compétences demandées, au-delà de ce que l'offre exige. Ne change
   * pas la note : sert seulement à ordonner deux CV de même note dans un classement.
   */
  tieBreak: { value: number; note: string };
}

const C = SCORE_CONFIG;
const LABELS: Record<CriterionKey, string> = {
  competences: "Compétences",
  experience: "Expérience",
  semantique: "Proximité du contenu",
  formation: "Formation",
  langues: "Langues",
  localisation: "Localisation",
};

const r2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

// ---------- Similarité entre concepts du référentiel ----------

function ancestors(id: string): string[] {
  const out: string[] = [];
  let cur = SKILL_BY_ID.get(id)?.parent;
  while (cur && out.length < 5 && !out.includes(cur)) {
    out.push(cur);
    cur = SKILL_BY_ID.get(cur)?.parent;
  }
  return out;
}

function implied(id: string): Set<string> {
  const out = new Set<string>();
  const stack = [...(SKILL_BY_ID.get(id)?.implies ?? [])];
  while (stack.length && out.size < 20) {
    const x = stack.pop()!;
    if (out.has(x)) continue;
    out.add(x);
    stack.push(...(SKILL_BY_ID.get(x)?.implies ?? []));
  }
  return out;
}

export function conceptSimilarity(requiredId: string, cvId: string): { sim: number; relation: string } {
  if (requiredId === cvId) return { sim: C.conceptSim.same, relation: "même compétence" };
  if (ancestors(cvId).includes(requiredId)) return { sim: C.conceptSim.childOfRequired, relation: "compétence plus précise" };
  if (implied(cvId).has(requiredId)) return { sim: C.conceptSim.impliesRequired, relation: "compétence qui l'inclut" };
  if (ancestors(requiredId).includes(cvId)) return { sim: C.conceptSim.parentOfRequired, relation: "compétence plus générale" };
  const rq = SKILL_BY_ID.get(requiredId);
  const cv = SKILL_BY_ID.get(cvId);
  if (rq?.related?.includes(cvId) || cv?.related?.includes(requiredId)) return { sim: C.conceptSim.related, relation: "compétence voisine" };
  return { sim: 0, relation: "" };
}

// ---------- Compétences ----------

function skillMatch(req: Requirement, cv: CvProfile): Omit<RequirementResult, "criterion" | "pointsLost"> {
  const base = { key: req.key, type: req.type, label: req.label, importance: req.importance, eliminatory: req.eliminatory, weight: req.weight };
  let best: { m: number; skill: CvSkill; rel: string; f: RequirementResult["factors"] } | null = null;
  const targets = [req.conceptId!, ...(req.alternatives ?? [])];
  for (const s of cv.skills) {
    const { sim, relation } = targets.map((t) => conceptSimilarity(t, s.conceptId)).reduce((a, b) => (b.sim > a.sim ? b : a));
    if (sim <= 0) continue;
    const proof = s.inExperience ? C.proof.inExperience : C.proof.listedOnly;
    let recency = s.lastUsed !== undefined ? Math.max(C.recency.floor, Math.exp(-Math.max(0, cv.referenceDate - s.lastUsed) / C.recency.halfLifeYears)) : 1;
    // Une compétence encore listée dans la rubrique « Compétences » n'est pas considérée comme ancienne.
    if (s.evidence.some((e) => e.section === "skills")) recency = Math.max(recency, C.recency.stillListed);
    let level = 1;
    if (req.minYears && req.minYears > 0) level = s.years !== undefined && s.years > 0 ? Math.min(1, s.years / req.minYears) : C.levelUnknownYears;
    if (s.level === "notions") level *= C.notionsFactor;
    const m = sim * proof * recency * level * Math.min(1, s.confidence + 0.15);
    if (!best || m > best.m) best = { m, skill: s, rel: relation, f: { similarity: r2(sim), proof, recency: r2(recency), level: r2(level) } };
  }
  if (!best) {
    return { ...base, match: 0, clear: true, evidence: [], note: "Absente du CV." };
  }
  const s = best.skill;
  const parts: string[] = [];
  if (best.rel !== "même compétence") parts.push(`trouvée via « ${s.label} » (${best.rel})`);
  else parts.push(s.inExperience ? "citée dans une expérience" : "seulement listée");
  if (s.years) parts.push(`${r1(s.years)} an(s) sur les postes qui la citent`);
  if (req.minYears) parts.push(`${req.minYears} an(s) demandé(s)`);
  if (best.f!.recency < 0.95 && s.lastUsed) parts.push(`dernier usage vers ${Math.floor(s.lastUsed)}`);
  if (s.level === "notions") parts.push("présentée comme des notions");
  const m = clamp01(best.m);
  return {
    ...base,
    match: r2(m),
    clear: (m >= 0.7 || m <= 0.2) && s.confidence >= 0.8,
    matchedBy: { conceptId: s.conceptId, label: s.label, relation: best.rel },
    factors: best.f,
    evidence: s.evidence.slice(0, 2),
    note: parts.join(", ") + ".",
  };
}

// ---------- Recouvrement lexical saturé (type BM25) ----------

function stem(w: string): string {
  return w.length > 4 ? w.replace(/(?:es|s|x)$/, "") : w;
}

function contentWords(text: string): string[] {
  return words(text)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
    .map(stem);
}

/** Part pondérée des termes de la requête présents dans le texte : un terme répété ne compte pas plus. */
export function lexicalCoverage(query: string, docTerms: Map<string, number>): number {
  const q = new Map<string, number>();
  for (const w of contentWords(query)) q.set(w, Math.min(3, (q.get(w) ?? 0) + 1));
  let num = 0;
  let den = 0;
  for (const [t, qt] of q) {
    const tf = docTerms.get(t) ?? 0;
    const sat = Math.min(1, (tf * (C.semantic.bm25k + 1)) / (tf + C.semantic.bm25k));
    num += qt * sat;
    den += qt;
  }
  return den === 0 ? 0 : num / den;
}

function termCounts(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of contentWords(text)) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
}

const APPLY_RE = /(postuler|candidature|envoyer|adresser|cv et lettre|lettre de motivation|how to apply|send your|email|e-mail|@|date limite|deadline|qui sommes|about us|nous sommes|notre entreprise|leader|fonde en|founded)/;

function offerUnits(offerText: string): string[] {
  return sentences(offerText)
    .map((s) => s.text.replace(/^[•▪●◦■\-–*\d.)\s]+/, "").trim())
    .filter((t) => t.length >= 25 && t.length <= 300 && !APPLY_RE.test(fold(t)))
    .slice(0, 40);
}

// ---------- Calcul principal ----------

export async function scoreMatch(input: ScoreInput): Promise<ScoreResult> {
  const { offer, cv } = input;
  const reqs = offer.requirements;
  const emptyGate = { value: 1, requiredCovered: 0, requiredTotal: 0, pointsLost: 0 };

  if (cv.quality.unreadable) {
    return {
      configVersion: SCORE_CONFIG_VERSION,
      status: "illisible",
      score: null,
      scoreBeforeGate: null,
      band: null,
      bandIsProvisional: true,
      gate: emptyGate,
      eligibility: { eligible: false, reasons: ["Le texte du CV n'a pas pu être lu (scan ou image ?) : la lecture par OCR est prévue plus tard."] },
      confidence: { value: 0, label: "faible", reasons: cv.quality.reasons },
      criteria: [],
      requirements: [],
      strengths: [],
      gaps: [],
      semanticUsed: false,
      tieBreak: { value: 0, note: "CV illisible." },
    };
  }

  // Une seule demande de similarité pour tout le calcul.
  const units = offerUnits(input.offerText);
  const cvUnits = cv.passages.map((p) => p.text).slice(0, 150);
  const freeReqs = reqs.filter((r) => r.type === "autre");
  const formationReq = reqs.find((r) => r.type === "formation");
  const eduTexts = cv.education.map((e) => [e.label, e.field].filter(Boolean).join(" "));
  const queries = [...units, ...freeReqs.map((r) => r.label), ...(formationReq?.field ? [formationReq.field] : [])];
  const passages = [...cvUnits, ...eduTexts];
  let sem: Awaited<ReturnType<SemanticFn>> = null;
  if (input.semantic && queries.length && passages.length) {
    try {
      sem = await input.semantic(queries, passages);
    } catch {
      sem = null;
    }
  }
  const lo = sem?.calibration?.lo ?? C.cosine.lo;
  const hi = sem?.calibration?.hi ?? C.cosine.hi;
  const recal = (cos: number) => clamp01((cos - lo) / (hi - lo));
  const semRow = (qi: number, from: number, to: number): { v: number; j: number } => {
    let v = 0;
    let j = -1;
    const row = sem?.matrix[qi];
    if (!row) return { v, j };
    for (let k = from; k < to; k++) {
      const x = recal(row[k] ?? 0);
      if (x > v) {
        v = x;
        j = k;
      }
    }
    return { v, j };
  };

  const results: RequirementResult[] = [];
  const add = (r: Omit<RequirementResult, "criterion" | "pointsLost">, criterion: CriterionKey) => results.push({ ...r, criterion, pointsLost: 0 });
  const baseOf = (req: Requirement) => ({ key: req.key, type: req.type, label: req.label, importance: req.importance, eliminatory: req.eliminatory, weight: req.weight });

  let relevantYears: number | undefined;
  for (const req of reqs) {
    switch (req.type) {
      case "competence": {
        if (req.conceptId && SKILL_BY_ID.has(req.conceptId)) add(skillMatch(req, cv), "competences");
        else freeReqs.push(req);
        break;
      }
      case "experience": {
        const need = req.minYears ?? offer.experience?.minYears ?? 0;
        if (need <= 0) break;
        const rel = relevantExperience(req, offer, cv);
        const y = rel.years;
        relevantYears = Math.max(relevantYears ?? 0, y);
        const m = y >= need ? 1 : Math.pow(y / need, C.experienceExponent);
        const jobsEv = rel.jobs.slice(0, 3).map((j) => j.evidence);
        const other = cv.totalExperienceYears - y;
        add(
          {
            ...baseOf(req),
            match: r2(m),
            clear: cv.jobs.length > 0 || cv.totalExperienceYears === 0,
            evidence: jobsEv,
            note:
              `${r1(y)} an(s) d'expérience en rapport avec le poste pour ${need} demandé(s)` +
              (other >= 0.5 ? ` (${r1(other)} an(s) d'autres expériences comptent peu).` : ".") +
              " Chevauchements fusionnés, stages à moitié.",
          },
          "experience",
        );
        break;
      }
      case "formation": {
        const need = req.eqfLevel ?? offer.education?.eqfLevel;
        if (!need) break;
        const best = cv.education.reduce<(typeof cv.education)[number] | null>((a, e) => (!a || e.eqfLevel > a.eqfLevel ? e : a), null);
        if (!best) {
          add({ ...baseOf(req), match: 0, clear: false, evidence: [], note: "Aucun diplôme reconnu dans le CV." }, "formation");
          break;
        }
        const gap = need - best.eqfLevel;
        const levelScore = gap <= 0 ? 1 : gap === 1 ? C.education.oneBelow : gap === 2 ? C.education.twoBelow : 0;
        let prox = 1;
        let proxNote = "";
        if (req.field) {
          const qi = queries.length - 1;
          const s = sem ? semRow(qi, cvUnits.length, passages.length).v : 0;
          const lex = Math.max(0, ...eduTexts.map((t) => clamp01(lexicalCoverage(req.field!, termCounts(t)) * 2)));
          prox = Math.max(s, lex);
          proxNote = prox >= 0.8 ? ", domaine proche" : prox >= 0.4 ? ", domaine en partie proche" : ", domaine différent ou non reconnu";
        }
        const m = levelScore * (C.education.fieldBase + (1 - C.education.fieldBase) * prox);
        add({ ...baseOf(req), match: r2(m), clear: prox >= 0.8 || !req.field, evidence: [best.evidence], note: `Diplôme le plus élevé : niveau ${best.eqfLevel} pour ${need} demandé${proxNote}.` }, "formation");
        break;
      }
      case "langue": {
        const lang = cv.languages.find((l) => l.code === req.languageCode);
        if (!lang) {
          add({ ...baseOf(req), match: 0, clear: true, evidence: [], note: "Langue absente du CV." }, "langues");
          break;
        }
        const gap = Math.max(0, rank(req.cefr ?? "B2") - rank(lang.level));
        const m = Math.max(0, 1 - C.languageGapPenalty * gap);
        add({ ...baseOf(req), match: r2(m), clear: lang.levelStated, evidence: lang.evidence ? [lang.evidence] : [], note: `Niveau ${lang.level}${lang.levelStated ? "" : " (supposé, non écrit)"} pour ${req.cefr ?? "B2"} demandé.` }, "langues");
        break;
      }
      case "localisation": {
        const loc = offer.location;
        if (!loc) break;
        if (loc.mode === "teletravail") {
          add({ ...baseOf(req), match: 1, clear: true, evidence: [], note: "Poste en télétravail complet." }, "localisation");
          break;
        }
        if (!cv.location.city && !cv.location.country) break; // critère exclu : pas d'information
        let m: number = C.location.relocation;
        let note = "Lieu différent : déménagement nécessaire.";
        if (loc.city && cv.location.city === loc.city) {
          m = C.location.sameCity;
          note = "Même ville.";
        } else if (loc.country && cv.location.country === loc.country) {
          m = cv.location.mobility ? C.location.sameCountryMobile : C.location.sameCountry;
          note = cv.location.mobility ? "Même pays, mobilité indiquée." : "Même pays, autre ville.";
        }
        add({ ...baseOf(req), match: m, clear: true, evidence: [], note }, "localisation");
        break;
      }
      case "autre":
        break;
    }
  }

  // Exigences en texte libre : plongements si disponibles, sinon recouvrement lexical.
  const freeIndex = new Map(reqs.filter((r) => r.type === "autre").map((r, i) => [r.key, units.length + i]));
  for (const req of freeReqs) {
    const qi = freeIndex.get(req.key);
    let m = 0;
    let ev: Evidence[] = [];
    let how = "";
    if (sem && qi !== undefined) {
      const { v, j } = semRow(qi, 0, cvUnits.length);
      m = v;
      if (j >= 0 && cv.passages[j]) ev = [cv.passages[j]!];
      how = "proximité de sens";
    }
    if (!sem || m === 0) {
      let bestCov = 0;
      for (const p of cv.passages) {
        const cov = lexicalCoverage(req.label, termCounts(p.text));
        if (cov > bestCov) {
          bestCov = cov;
          ev = [p];
        }
      }
      const lm = clamp01((bestCov - 0.2) / 0.5);
      if (lm > m) {
        m = lm;
        how = "mots en commun";
      }
      if (m === 0) ev = [];
    }
    add({ ...baseOf(req), match: r2(m), clear: false, evidence: ev, note: m > 0 ? `Passage le plus proche (${how}).` : "Aucun passage proche trouvé." }, "competences");
  }

  // ---------- Sous-scores ----------
  const S = new Map<CriterionKey, { score: number; note: string }>();
  const comps = results.filter((r) => r.criterion === "competences");
  const wavg = (xs: RequirementResult[]) => {
    const w = xs.reduce((a, r) => a + r.weight, 0);
    return w === 0 ? null : xs.reduce((a, r) => a + r.weight * r.match, 0) / w;
  };
  const reqGroup = comps.filter((r) => r.importance === "obligatoire");
  const prefGroup = comps.filter((r) => r.importance === "souhaitee");
  const aReq = wavg(reqGroup);
  const aPref = wavg(prefGroup);
  let reqShare: number = C.requiredShare;
  if (aReq === null) reqShare = 0;
  if (aPref === null) reqShare = 1;
  if (aReq !== null || aPref !== null) {
    S.set("competences", { score: reqShare * (aReq ?? 0) + (1 - reqShare) * (aPref ?? 0), note: `${comps.filter((r) => r.match >= 0.5).length} exigence(s) couverte(s) sur ${comps.length}.` });
  }
  for (const k of ["experience", "formation", "langues", "localisation"] as const) {
    const xs = results.filter((r) => r.criterion === k);
    const a = wavg(xs);
    if (a !== null) S.set(k, { score: a, note: xs.map((x) => x.note).join(" ") });
  }

  // Proximité du contenu : plongements par phrase de l'offre + recouvrement lexical saturé.
  // Seuls les passages rédigés comptent ici (profil, expériences, projets...) : la liste de compétences
  // est déjà notée au critère « Compétences » et ne doit pas compter deux fois.
  const narrative = cvUnits.map((_, j) => j).filter((j) => cv.passages[j]?.section !== "skills");
  if (units.length && narrative.length) {
    const narrativeTerms = termCounts(narrative.map((j) => cvUnits[j]).join("\n"));
    const lex = clamp01((lexicalCoverage(units.join("\n"), narrativeTerms) - 0.1) / 0.45);
    let score = lex;
    let note = "Recouvrement des termes de l'offre avec les passages rédigés du CV (sans modèle de sens).";
    if (sem) {
      let sum = 0;
      for (let i = 0; i < units.length; i++) {
        let best = 0;
        for (const j of narrative) best = Math.max(best, semRow(i, j, j + 1).v);
        sum += best;
      }
      const emb = sum / units.length;
      score = C.semantic.embeddingShare * emb + (1 - C.semantic.embeddingShare) * lex;
      note = "Proximité de sens entre les phrases de l'offre et les passages rédigés du CV, plus recouvrement des termes.";
    }
    S.set("semantique", { score, note });
  }

  // ---------- Assemblage ----------
  const active = [...S.keys()];
  const wSum = active.reduce((a, k) => a + C.weights[k], 0);
  const raw = wSum === 0 ? 0 : active.reduce((a, k) => a + C.weights[k] * S.get(k)!.score, 0) / wSum;

  const required = results.filter((r) => r.importance === "obligatoire");
  const covered = required.filter((r) => r.match >= C.gate.covered).length;
  const cOblig = required.length ? covered / required.length : 1;
  const G = required.length ? Math.min(1, C.gate.base + (C.gate.slope * cOblig) / C.gate.threshold) : 1;
  const score = 100 * G * raw;

  // Points perdus par exigence.
  for (const r of results) {
    const sk = C.weights[r.criterion] / (wSum || 1);
    let share = 0;
    const group = results.filter((x) => x.criterion === r.criterion);
    if (r.criterion === "competences") {
      const g = r.importance === "obligatoire" ? reqGroup : prefGroup;
      const gShare = r.importance === "obligatoire" ? reqShare : 1 - reqShare;
      const gw = g.reduce((a, x) => a + x.weight, 0);
      share = gw ? (gShare * r.weight) / gw : 0;
    } else {
      const gw = group.reduce((a, x) => a + x.weight, 0);
      share = gw ? r.weight / gw : 0;
    }
    r.pointsLost = r2(100 * G * sk * share * (1 - r.match));
  }

  const criteria: CriterionResult[] = (Object.keys(C.weights) as CriterionKey[]).map((k) => {
    const s = S.get(k);
    const weight = s ? C.weights[k] / wSum : 0;
    return {
      key: k,
      label: LABELS[k],
      weight: r2(weight),
      score: s ? r2(s.score) : null,
      points: s ? r1(100 * G * weight * s.score) : 0,
      pointsMax: r1(100 * weight),
      note: s ? s.note : "Critère non évalué : l'offre ne le précise pas ou le CV ne donne pas l'information.",
    };
  });

  // Éligibilité : une exigence éliminatoire non couverte rend le CV « non éligible », sans mettre la note à zéro.
  const reasons = results.filter((r) => r.eliminatory && r.match < C.eliminatoryCovered).map((r) => `Exigence éliminatoire non trouvée : ${r.label}.`);

  // Confiance.
  const confReasons: string[] = [...cv.quality.reasons];
  const clearShare = results.length ? results.filter((r) => r.clear).length / results.length : 0.5;
  if (clearShare < 0.6) confReasons.push("Plusieurs exigences n'ont pas de réponse nette dans le CV.");
  if (!sem) confReasons.push("Similarité de sens indisponible : seul le recouvrement des termes a servi.");
  const provConf = reqs.length ? reqs.reduce((a, r) => a + r.provenance.confidence, 0) / reqs.length : 0.5;
  if (provConf < 0.7) confReasons.push("Une partie des exigences de l'offre a été déduite avec peu de certitude : à vérifier.");
  if (reqs.length === 0) confReasons.push("Aucune exigence n'a été trouvée dans l'offre.");
  const confidence = clamp01(cv.quality.score * (0.5 + 0.5 * clearShare) * (sem ? 1 : 0.9) * (0.8 + 0.2 * provConf) * (reqs.length ? 1 : 0.5));
  const confLabel = confidence >= 0.75 ? "haute" : confidence >= 0.5 ? "moyenne" : "faible";

  const finalScore = r1(score);
  const band = C.bands.find((b) => finalScore >= b.min)!.label;

  const strengths = results
    .filter((r) => r.match >= 0.8)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5)
    .map((r) => r.label);
  const gaps = results
    .filter((r) => r.match < 0.5 && r.pointsLost > 0)
    .sort((a, b) => b.pointsLost - a.pointsLost)
    .slice(0, 5)
    .map((r) => r.label);

  // Départage : seulement entre notes de la même tranche de classement, donc sans effet sur la note elle-même.
  const tbYears = relevantYears ?? cv.totalExperienceYears;
  const skillYears = results
    .filter((r) => r.criterion === "competences" && r.importance === "obligatoire" && r.matchedBy)
    .map((r) => Math.min(10, cv.skills.find((x) => x.conceptId === r.matchedBy!.conceptId)?.years ?? 0));
  const meanSkillYears = skillYears.length ? skillYears.reduce((a, b) => a + b, 0) / skillYears.length : 0;
  const tieBreak = {
    value: Math.round(1000 * (0.5 * Math.min(1, tbYears / 15) + 0.5 * Math.min(1, meanSkillYears / 10))) / 1000,
    note: `${r1(tbYears)} an(s) d'expérience en rapport avec le poste, ${r1(meanSkillYears)} an(s) de pratique en moyenne des compétences obligatoires.`,
  };

  return {
    configVersion: SCORE_CONFIG_VERSION,
    status: reasons.length ? "non_eligible" : "ok",
    score: finalScore,
    scoreBeforeGate: r1(100 * raw),
    band,
    bandIsProvisional: true,
    gate: { value: r2(G), requiredCovered: covered, requiredTotal: required.length, pointsLost: r1(100 * raw * (1 - G)) },
    eligibility: { eligible: reasons.length === 0, reasons },
    confidence: { value: r2(confidence), label: confLabel, reasons: confReasons },
    criteria,
    requirements: results,
    strengths,
    gaps,
    semanticUsed: Boolean(sem),
    ...(sem?.model ? { semanticModel: sem.model } : {}),
    tieBreak,
  };
}

/**
 * Années d'expérience en rapport avec le poste. Chaque poste reçoit une pertinence :
 * 1 s'il partage au moins deux compétences avec l'offre (ou le domaine nommé dans l'exigence),
 * 0,6 s'il en partage une, sinon une petite part (expérience professionnelle générale).
 * Les périodes sont fusionnées en partant des postes les plus pertinents ; les stages comptent à moitié.
 */
export function relevantExperience(req: Requirement, offer: StructuredOffer, cv: CvProfile): { years: number; jobs: CvJob[] } {
  const C = SCORE_CONFIG.experience;
  const domain = new Set(findSkillMentions(req.label).filter((m) => !m.negated).map((m) => m.conceptId));
  const offerConcepts = new Set<string>(domain);
  for (const r of offer.requirements) {
    if (r.type !== "competence" || !r.conceptId) continue;
    for (const id of [r.conceptId, ...(r.alternatives ?? [])]) if (SKILL_BY_ID.get(id)?.category !== "soft") offerConcepts.add(id);
  }
  const relevance = (j: CvJob): number => {
    if (!offerConcepts.size) return 1;
    let hits = 0;
    let domainHit = false;
    for (const oc of offerConcepts) {
      const ok = j.skillIds.some((js) => SKILL_BY_ID.get(js)?.category !== "soft" && conceptSimilarity(oc, js).sim >= 0.5);
      if (ok) {
        hits++;
        if (domain.has(oc)) domainHit = true;
      }
    }
    if (hits >= 2 || domainHit) return 1;
    if (hits === 1) return C.oneSharedSkill;
    return C.unrelated;
  };
  const jobs = cv.jobs.filter((j) => !j.project).map((j) => ({ j, r: relevance(j) }));
  let years = 0;
  let covered: [number, number][] = [];
  for (const level of [...new Set(jobs.map((x) => x.r))].sort((a, b) => b - a)) {
    for (const internship of [false, true]) {
      const iv = jobs.filter((x) => x.r === level && x.j.internship === internship).map((x): [number, number] => [x.j.start, x.j.end ?? cv.referenceDate]);
      const fresh = subtractIntervals(iv, covered);
      years += level * (internship ? 0.5 : 1) * mergedYears(fresh);
      covered = [...covered, ...fresh];
    }
  }
  const relevant = jobs.filter((x) => x.r >= C.oneSharedSkill).sort((a, b) => b.r - a.r).map((x) => x.j);
  return { years: Math.round(years * 100) / 100, jobs: relevant.length ? relevant : jobs.map((x) => x.j) };
}

/** Tranche de classement d'une note : deux notes de la même tranche sont départagées par l'expérience. */
export function rankBand(score: number | null | undefined): number {
  return score == null ? -1 : Math.round(score / SCORE_CONFIG.rankBandPoints);
}

/** Ordre de classement commun à l'API et à l'évaluation : tranche, départage, puis note exacte. */
export function compareForRanking(
  a: { score: number | null | undefined; tieBreak: number },
  b: { score: number | null | undefined; tieBreak: number },
): number {
  return rankBand(b.score) - rankBand(a.score) || b.tieBreak - a.tieBreak || (b.score ?? -1) - (a.score ?? -1);
}
