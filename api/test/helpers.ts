import { extractCv } from "../src/extract/cv.js";
import { extractOffer, type OfferExtraction } from "../src/extract/offer.js";
import { buildDocumentModel, documentFromText } from "../src/ingest/layout.js";
import { readPdf } from "../src/ingest/pdf.js";
import { scoreMatch, type ScoreResult, type SemanticFn } from "../src/score/score.js";
import { OFFERS, type CvSpec, type Occupation } from "./generator/profiles.js";
import { renderCvPdf, type RenderOptions } from "./generator/render.js";

export const REF_DATE = 2026.95;

export async function analyzeSpec(spec: CvSpec, opts: RenderOptions = {}) {
  const pdf = await renderCvPdf(spec, opts);
  const doc = buildDocumentModel(await readPdf(pdf));
  return { doc, ...extractCv(doc, REF_DATE) };
}

const offerCache = new Map<string, OfferExtraction>();
export function offerFor(occ: Occupation): OfferExtraction {
  let o = offerCache.get(occ);
  if (!o) {
    o = extractOffer(OFFERS[occ]);
    offerCache.set(occ, o);
  }
  return o;
}

export async function scoreSpec(spec: CvSpec, occ: Occupation, opts: RenderOptions = {}, semantic: SemanticFn | null = null): Promise<ScoreResult> {
  const { profile, maskedText } = await analyzeSpec(spec, opts);
  const offer = offerFor(occ);
  return scoreMatch({ offer: offer.offer, offerText: offer.normalizedText, cv: profile, cvText: maskedText, semantic });
}

/** Similarité de repli en TypeScript (n-grammes de caractères), pour tester le chemin « avec plongements ». */
export const trigramSemantic: SemanticFn = async (queries, passages) => {
  const vec = (t: string) => {
    const m = new Map<string, number>();
    const s = ` ${t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")} `;
    for (let i = 0; i < s.length - 2; i++) m.set(s.slice(i, i + 3), (m.get(s.slice(i, i + 3)) ?? 0) + 1);
    const n = Math.sqrt([...m.values()].reduce((a, b) => a + b * b, 0)) || 1;
    for (const [k, v] of m) m.set(k, v / n);
    return m;
  };
  const P = passages.map(vec);
  const matrix = queries.map((q) => {
    const qv = vec(q);
    return P.map((p) => {
      let s = 0;
      for (const [k, v] of qv) s += v * (p.get(k) ?? 0);
      return s;
    });
  });
  return { matrix, calibration: { lo: 0.15, hi: 0.6 }, model: "trigram-test" };
};

/** Même CV en texte brut (plus rapide que le PDF pour les tests de propriétés). */
export function specToText(spec: CvSpec, extraSkills: string[] = []): string {
  return [
    spec.name,
    spec.title,
    `${spec.email} · ${spec.phone} · ${spec.city}`,
    spec.birth ?? "",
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
    ...[...spec.skills, ...extraSkills].map((s) => `• ${s}`),
    "",
    "LANGUES",
    ...spec.languages,
    "",
    "CENTRES D'INTÉRÊT",
    spec.interests.join(", "),
  ].join("\n");
}

export async function scoreText(text: string, occ: Occupation, semantic: SemanticFn | null = null): Promise<ScoreResult> {
  const { profile, maskedText } = extractCv(documentFromText(text), REF_DATE);
  const offer = offerFor(occ);
  return scoreMatch({ offer: offer.offer, offerText: offer.normalizedText, cv: profile, cvText: maskedText, semantic });
}

/** La note d'un résultat, en échouant si le CV a été jugé illisible. */
export function n(r: ScoreResult): number {
  if (r.score === null) throw new Error(`note absente (statut ${r.status})`);
  return r.score;
}
