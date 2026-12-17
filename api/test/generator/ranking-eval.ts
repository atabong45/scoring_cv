// Évaluation du classement sans données annotées.
//
// On fabrique un vivier de CV variés (7 métiers x 3 niveaux x 2 genres x plusieurs variantes,
// dans 5 formats), dont on connaît la pertinence attendue pour chaque offre :
//   même métier : fort 3, moyen 2, faible 1 ; CV fort d'un métier voisin : 0,5 ; le reste : 0.
// (commercial et logisticien n'ont pas de voisin.) Chaque offre classe tout le vivier, et on mesure :
//   - NDCG@10 : les meilleurs sont-ils en tête, dans le bon ordre ;
//   - paires bien ordonnées : pour deux CV de pertinence différente, le plus pertinent passe devant ;
//   - premier bon : le premier du classement est-il un CV fort du bon métier.

import { extractCv } from "../../src/extract/cv.js";
import { extractOffer, type OfferExtraction } from "../../src/extract/offer.js";
import { readDocx } from "../../src/ingest/docx.js";
import { buildDocumentModel, documentFromFlow, documentFromText } from "../../src/ingest/layout.js";
import { readOdt } from "../../src/ingest/odt.js";
import { readPdf } from "../../src/ingest/pdf.js";
import { readRtf } from "../../src/ingest/rtf.js";
import { compareForRanking, scoreMatch, type SemanticFn } from "../../src/score/score.js";
import type { CvProfile } from "../../src/domain/types.js";
import { renderCvDocx, renderCvOdt, renderCvRtf } from "./office.js";
import { NEIGHBOR, OCCUPATIONS, OFFERS, makeCv, type CvSpec, type Occupation } from "./profiles.js";
import { renderCvPdf } from "./render.js";

const REF = 2026.95;
type Strength = "fort" | "moyen" | "faible";
export type Format = "text" | "pdf" | "docx" | "odt" | "rtf";
const FORMATS: Format[] = ["text", "pdf", "docx", "odt", "rtf"];

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], r: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Variante d'un CV qui ne change pas sa pertinence : puces et compétences dans un autre ordre,
 * postes en ordre chronologique au lieu de l'ordre inverse, centres d'intérêt en plus.
 * (Retirer une puce ou décaler des dates changerait la pertinence attendue : on ne le fait pas.)
 */
export function perturb(spec: CvSpec, r: () => number): CvSpec {
  const jobs = spec.jobs.map((j) => ({ ...j, bullets: shuffle(j.bullets, r) }));
  return {
    ...spec,
    jobs: r() < 0.3 ? jobs.reverse() : jobs,
    skills: shuffle(spec.skills, r),
    interests: r() < 0.5 ? [...spec.interests, "Voyages", "Bénévolat associatif"] : spec.interests,
  };
}

export interface PoolCv {
  occ: Occupation;
  strength: Strength;
  format: Format;
  label: string;
  profile: CvProfile;
  maskedText: string;
}

function specToText(spec: CvSpec): string {
  return [
    spec.name,
    spec.title,
    `${spec.email} · ${spec.phone} · ${spec.city}`,
    "",
    "PROFIL",
    spec.summary,
    "",
    "EXPÉRIENCE PROFESSIONNELLE",
    ...spec.jobs.flatMap((j) => [`${j.title} - ${j.employer}`, j.period, ...j.bullets.map((b) => `• ${b}`)]),
    "",
    "FORMATION",
    ...spec.education.flatMap((e) => [`${e.year}  ${e.degree}`, e.school]),
    "",
    "COMPÉTENCES",
    ...spec.skills.map((s) => `• ${s}`),
    "",
    "LANGUES",
    ...spec.languages,
    "",
    "CENTRES D'INTÉRÊT",
    spec.interests.join(", "),
  ].join("\n");
}

async function analyze(spec: CvSpec, format: Format, r: () => number) {
  const layout = (["classic", "table", "textbox"] as const)[Math.floor(r() * 3)]!;
  let doc;
  if (format === "text") doc = documentFromText(specToText(spec));
  else if (format === "pdf") doc = buildDocumentModel(await readPdf(await renderCvPdf(spec, { layout: (["classic", "sidebar", "reordered", "dark_sidebar"] as const)[Math.floor(r() * 4)]! })));
  else if (format === "docx") doc = documentFromFlow(readDocx(renderCvDocx(spec, { layout, darkSidebar: r() < 0.5, headings: r() < 0.5 ? "style" : "bold" })));
  else if (format === "odt") doc = documentFromFlow(readOdt(renderCvOdt(spec, { layout, darkSidebar: r() < 0.5 })));
  else doc = documentFromFlow(readRtf(renderCvRtf(spec)));
  return extractCv(doc, REF);
}

/** Vivier de CV : `variants` variantes par métier, niveau et genre, formats tirés au hasard. */
export async function buildPool(variants: number, seed = 42): Promise<PoolCv[]> {
  const r = rng(seed);
  const pool: PoolCv[] = [];
  for (const occ of OCCUPATIONS)
    for (const strength of ["fort", "moyen", "faible"] as const)
      for (const gender of ["m", "f"] as const)
        for (let v = 0; v < variants; v++) {
          const spec = v === 0 ? makeCv(occ, strength, gender) : perturb(makeCv(occ, strength, gender), r);
          const format = FORMATS[(pool.length + v) % FORMATS.length]!;
          const { profile, maskedText } = await analyze(spec, format, r);
          pool.push({ occ, strength, format, label: `${occ}/${strength}/${gender}/${v}/${format}`, profile, maskedText });
        }
  return pool;
}

// commercial et logisticien n'ont pas de vrai voisin dans ce petit jeu de métiers.
const HAS_NEIGHBOR = new Set<Occupation>(["backend_java", "frontend_react", "data_analyst", "comptable", "rh"]);

export function relevance(cv: { occ: Occupation; strength: Strength }, offer: Occupation): number {
  if (cv.occ === offer) return cv.strength === "fort" ? 3 : cv.strength === "moyen" ? 2 : 1;
  if (HAS_NEIGHBOR.has(offer) && NEIGHBOR[offer] === cv.occ && cv.strength === "fort") return 0.5;
  return 0;
}

export interface OfferReport {
  offer: Occupation;
  ndcg10: number;
  pairAccuracy: number;
  topIsStrong: boolean;
  /** Paires mal ordonnées les plus graves (écart de pertinence le plus grand). */
  worst: string[];
}

export async function evaluate(pool: PoolCv[], semantic: SemanticFn | null = null): Promise<{ offers: OfferReport[]; ndcg10: number; pairAccuracy: number; topOk: number }> {
  const offers: OfferReport[] = [];
  for (const occ of OCCUPATIONS) {
    const offer: OfferExtraction = extractOffer(OFFERS[occ]);
    const scored = await Promise.all(
      pool.map(async (cv) => {
        const s = await scoreMatch({ offer: offer.offer, offerText: offer.normalizedText, cv: cv.profile, cvText: cv.maskedText, semantic });
        return { cv, score: s.score ?? 0, tie: s.tieBreak.value, rel: relevance(cv, occ) };
      }),
    );
    // Même ordre que l'API : tranche de note, départage, note exacte, puis un ordre fixe.
    scored.sort((a, b) => compareForRanking({ score: a.score, tieBreak: a.tie }, { score: b.score, tieBreak: b.tie }) || a.cv.label.localeCompare(b.cv.label));
    const dcg = (xs: number[]) => xs.slice(0, 10).reduce((acc, g, i) => acc + (2 ** g - 1) / Math.log2(i + 2), 0);
    const ideal = dcg(scored.map((x) => x.rel).sort((a, b) => b - a));
    const ndcg10 = ideal > 0 ? dcg(scored.map((x) => x.rel)) / ideal : 1;
    let good = 0;
    let total = 0;
    const bad: { gap: number; text: string }[] = [];
    for (let i = 0; i < scored.length; i++)
      for (let j = i + 1; j < scored.length; j++) {
        const a = scored[i]!;
        const b = scored[j]!;
        if (a.rel === b.rel) continue;
        total++;
        // Ex aequo de score entre pertinences différentes : demi-point.
        if (compareForRanking({ score: a.score, tieBreak: a.tie }, { score: b.score, tieBreak: b.tie }) === 0) good += 0.5;
        else if (a.rel > b.rel) good++;
        else bad.push({ gap: b.rel - a.rel, text: `${a.cv.label} (${a.score.toFixed(1)}) devant ${b.cv.label} (${b.score.toFixed(1)})` });
      }
    bad.sort((x, y) => y.gap - x.gap);
    offers.push({ offer: occ, ndcg10, pairAccuracy: total ? good / total : 1, topIsStrong: scored[0]!.rel === 3, worst: bad.slice(0, 3).map((b) => b.text) });
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return { offers, ndcg10: mean(offers.map((o) => o.ndcg10)), pairAccuracy: mean(offers.map((o) => o.pairAccuracy)), topOk: offers.filter((o) => o.topIsStrong).length };
}
