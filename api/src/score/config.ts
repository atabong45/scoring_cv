// Réglages de la V1 : pondérations fixées à la main (aucune donnée annotée), versionnées.
// Changer une valeur = nouvelle version de configuration, pour que deux scores restent comparables.

export const SCORE_CONFIG_VERSION = "score-config.v1.1";

export type CriterionKey = "competences" | "experience" | "semantique" | "formation" | "langues" | "localisation";

export const SCORE_CONFIG = {
  version: SCORE_CONFIG_VERSION,
  weights: {
    competences: 0.45,
    experience: 0.2,
    semantique: 0.12,
    formation: 0.1,
    langues: 0.08,
    localisation: 0.05,
  } satisfies Record<CriterionKey, number>,
  /** Part des exigences obligatoires et souhaitées dans le sous-score compétences. */
  requiredShare: 0.75,
  /** Classement : deux notes à moins d'un point près (arrondies au même entier) sont traitées comme égales
   *  et départagées par l'expérience ; en dessous de ce seuil, l'écart tient surtout au bruit de mise en page. */
  rankBandPoints: 1,
  /** Similarité entre concepts du référentiel. */
  conceptSim: { same: 1, childOfRequired: 0.8, impliesRequired: 0.8, parentOfRequired: 0.5, related: 0.5 },
  /** Recalibrage du cosinus : en dessous de lo → 0, au-dessus de hi → 1 (dépend du modèle). */
  cosine: { lo: 0.55, hi: 0.85 },
  proof: { inExperience: 1, listedOnly: 0.8 },
  recency: { halfLifeYears: 5, floor: 0.6, stillListed: 0.85 },
  /** Niveau quand le CV ne permet pas de compter les années sur la compétence. */
  levelUnknownYears: 0.5,
  notionsFactor: 0.6,
  experienceExponent: 1.5,
  /** Pertinence d'un poste pour l'exigence d'expérience : une compétence partagée, aucune. */
  experience: { oneSharedSkill: 0.6, unrelated: 0.15 },
  education: { oneBelow: 0.6, twoBelow: 0.3, fieldBase: 0.7 },
  languageGapPenalty: 0.25,
  location: { sameCity: 1, remote: 1, sameCountryMobile: 0.7, sameCountry: 0.55, relocation: 0.4 },
  /** Verrou sur les obligatoires : G = min(1, base + slope × couverture / seuil). */
  gate: { base: 0.4, slope: 0.6, threshold: 0.8, covered: 0.5 },
  eliminatoryCovered: 0.5,
  semantic: { embeddingShare: 0.6, bm25k: 1.2 },
  /** Bandes indicatives, à recaler sur les retours d'usage. */
  bands: [
    { min: 85, label: "très bonne adéquation" },
    { min: 70, label: "bonne adéquation" },
    { min: 50, label: "adéquation partielle" },
    { min: 0, label: "faible adéquation" },
  ],
} as const;

export type ScoreConfig = typeof SCORE_CONFIG;
