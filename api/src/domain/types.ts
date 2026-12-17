// Types du domaine partagés par l'ingestion, l'extraction et le score.

/** Un fragment de texte tel que le PDF le place sur la page. */
export interface TextItem {
  text: string;
  page: number;
  /** Abscisse du bord gauche, en points, depuis la gauche de la page. */
  x: number;
  /** Ordonnée du haut du texte, en points, depuis le haut de la page. */
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  bold: boolean;
  italic: boolean;
  /** Texte invisible pour un lecteur humain (blanc, minuscule, hors page, mode invisible). */
  hidden?: HiddenReason;
}

export type HiddenReason = "couleur_blanche" | "couleur_du_fond" | "taille_minuscule" | "hors_page" | "rendu_invisible";

export interface Line {
  page: number;
  y: number;
  x0: number;
  x1: number;
  text: string;
  fontSize: number;
  bold: boolean;
  /** 0 pour une page à une colonne ou pour un bandeau pleine largeur, 1 et 2 pour les colonnes gauche et droite. */
  column: number;
  /** Position du début de la ligne dans DocumentModel.text. */
  start: number;
  end: number;
}

export interface HiddenText {
  text: string;
  page: number;
  reason: HiddenReason;
}

export interface ReadingQuality {
  /** Entre 0 et 1. */
  score: number;
  reasons: string[];
  /** Le document ne peut pas être lu correctement au MVP (scan, texte vide, encodage cassé). */
  unreadable: boolean;
}

export interface DocumentModel {
  format: "pdf" | "text" | "docx" | "odt" | "rtf";
  pageCount: number;
  pages: { width: number; height: number; columns: number }[];
  lines: Line[];
  /** Texte complet dans l'ordre de lecture, une ligne par Line. */
  text: string;
  hiddenText: HiddenText[];
  quality: ReadingQuality;
  /** Version du lecteur, pour le cache et la reproductibilité. */
  readerVersion: string;
}

export type SectionKind =
  | "header"
  | "personal"
  | "summary"
  | "experience"
  | "education"
  | "skills"
  | "softskills"
  | "languages"
  | "projects"
  | "certifications"
  | "volunteer"
  | "interests"
  | "references"
  | "other";

export interface Section {
  kind: SectionKind;
  title: string;
  /** Positions dans le texte masqué du CV. */
  start: number;
  end: number;
}

/** Passage du texte qui justifie une information extraite. */
export interface Evidence {
  text: string;
  start: number;
  end: number;
  section?: SectionKind;
}

export type Cefr = "A1" | "A2" | "B1" | "B2" | "C1" | "C2";
export const CEFR_LEVELS: readonly Cefr[] = ["A1", "A2", "B1", "B2", "C1", "C2"];

export type ExtractionMethod = "regle" | "dictionnaire" | "approche" | "ner" | "embedding" | "humain" | "fourni";

export interface CvSkill {
  conceptId: string;
  label: string;
  mention: string;
  method: ExtractionMethod;
  confidence: number;
  /** Toutes les mentions retenues (la première sert de preuve principale). */
  evidence: Evidence[];
  /** La compétence apparaît dans une expérience ou un projet daté. */
  inExperience: boolean;
  /** Année décimale de dernière utilisation (fin du poste le plus récent qui la mentionne). */
  lastUsed?: number;
  /** Années cumulées sur les postes qui la mentionnent, périodes fusionnées. */
  years?: number;
  /** « notions » quand le CV la présente comme une connaissance de base. */
  level: "notions" | "normal";
}

export interface CvJob {
  title?: string;
  employer?: string;
  start: number;
  /** null = poste en cours. */
  end: number | null;
  internship: boolean;
  evidence: Evidence;
  skillIds: string[];
  /** Projet daté plutôt qu'emploi. */
  project: boolean;
}

export interface CvEducation {
  label: string;
  eqfLevel: number;
  field?: string;
  year?: number;
  evidence: Evidence;
}

export interface CvLanguage {
  code: string;
  level: Cefr;
  /** false quand le niveau n'est pas écrit et a été supposé. */
  levelStated: boolean;
  evidence?: Evidence;
}

export interface CvLocation {
  city?: string;
  country?: string;
  mobility: boolean;
}

export interface CvProfile {
  extractorVersion: string;
  language: "fr" | "en" | "und";
  sections: Section[];
  skills: CvSkill[];
  jobs: CvJob[];
  education: CvEducation[];
  languages: CvLanguage[];
  location: CvLocation;
  /** Années d'expérience, chevauchements fusionnés, stages pondérés. */
  totalExperienceYears: number;
  /** Passages du CV pour la similarité sémantique (texte masqué). */
  passages: Evidence[];
  masked: { kind: string; count: number }[];
  hiddenText: HiddenText[];
  quality: ReadingQuality;
  /** Date d'analyse (année décimale) qui sert de « présent ». */
  referenceDate: number;
}
