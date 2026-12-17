// Reconnaissance des rubriques d'un CV : titres connus, aidés par la graisse, la taille et les majuscules.

import type { Line, Section, SectionKind } from "../domain/types.js";
import { fold } from "../extract/text.js";

const HEADINGS: Record<Exclude<SectionKind, "header">, string[]> = {
  experience: [
    "experience", "experiences", "experience professionnelle", "experiences professionnelles", "parcours professionnel",
    "work experience", "professional experience", "employment history", "employment", "emplois", "carriere",
    "historique professionnel", "experience pro", "stages", "internships", "stages et emplois", "emplois et stages",
    "experiences et stages", "work history", "experience de travail", "experiences significatives",
    "experiences professionnelles et stages", "experience professionnelle et stages", "parcours", "professional background",
    "relevant experience", "work experiences", "career history", "professional history", "missions", "missions realisees",
    "experiences cles", "experience et realisations", "research experience", "experience de recherche",
    "teaching experience", "experience d'enseignement", "employment experience", "experiences pertinentes",
  ],
  education: [
    "formation", "formations", "education", "diplomes", "diplomes et formations", "cursus", "parcours academique",
    "etudes", "academic background", "formation academique", "qualifications academiques", "parcours scolaire",
    "parcours universitaire", "formation et diplomes", "academic qualifications", "educational background", "scolarite",
    "education and training", "education et training", "formations et diplomes", "diplomes obtenus", "formation initiale",
    "academic background and certifications", "etudes et diplomes", "degrees", "qualifications", "training", "trainings",
  ],
  skills: [
    "competences", "competences techniques", "skills", "technical skills", "savoir-faire", "outils", "technologies",
    "stack technique", "connaissances informatiques", "competences cles", "hard skills", "expertise", "competences informatiques",
    "competences professionnelles", "domaines de competences", "key skills", "core skills", "outils et technologies",
    "environnement technique", "logiciels", "informatique", "competences et outils", "core competencies",
    "competences techniques et outils", "technical competencies", "technical expertise", "tech stack", "tools",
    "tools and technologies", "outils maitrises", "logiciels maitrises", "maitrise des outils", "savoir faire",
    "competences metier", "competences specifiques", "domaines d'expertise", "areas of expertise", "skills and tools",
    "competences informatiques et techniques", "connaissances techniques", "it skills", "computer skills",
  ],
  softskills: ["qualites", "savoir-etre", "savoir etre", "soft skills", "qualites personnelles", "atouts", "aptitudes", "competences personnelles", "competences comportementales", "personal skills", "interpersonal skills", "qualites humaines"],
  languages: ["langues", "languages", "langues parlees", "competences linguistiques", "langues etrangeres", "language skills", "langues et niveaux", "linguistic skills", "langue"],
  projects: [
    "projets", "projects", "realisations", "projets personnels", "projets academiques", "portfolio", "projets realises",
    "principales realisations", "personal projects", "academic projects", "key projects", "projets significatifs",
    "projets professionnels", "projets techniques", "side projects", "selected projects", "projets et realisations",
  ],
  certifications: [
    "certifications", "certificats", "licences et certifications", "certifications et formations", "accreditations",
    "certifications professionnelles", "licenses and certifications", "licenses & certifications", "formations complementaires",
    "certifications et attestations", "attestations", "formations continues", "formation continue", "courses", "cours en ligne",
    "online courses", "mooc", "certifications obtenues",
  ],
  summary: [
    "profil", "resume", "summary", "a propos", "a propos de moi", "about me", "objectif", "objectif professionnel", "profile",
    "presentation", "professional summary", "profil professionnel", "career objective", "objective", "summary of qualifications",
    "resume professionnel", "accroche", "en bref", "about", "personal statement", "career summary", "mon profil",
  ],
  interests: ["centres d'interet", "centres d'interets", "loisirs", "interets", "hobbies", "interests", "activites extra-professionnelles", "passions"],
  references: ["references", "referees"],
  personal: ["contact", "coordonnees", "informations personnelles", "personal information", "etat civil", "personal details", "contacts"],
  volunteer: ["benevolat", "vie associative", "volunteering", "volunteer experience", "engagements", "activites associatives", "engagement associatif", "community involvement", "extracurricular activities", "activites parascolaires", "leadership"],
  // Rubriques sans rôle dans le score : les reconnaître ferme la rubrique précédente
  // (sinon des publications se lisaient comme des postes).
  other: [
    "publications", "publications scientifiques", "communications", "conferences", "prix", "prix et distinctions", "distinctions",
    "awards", "honors", "honours", "awards and honors", "recompenses", "brevets", "patents", "memberships", "affiliations",
    "associations professionnelles", "informations complementaires", "additional information", "divers", "autres", "other",
    "permis", "permis de conduire", "driving licence", "driving license", "disponibilite", "availability", "signature",
    "declaration", "attestation sur l'honneur",
  ],
};

const INDEX: { key: string; kind: SectionKind }[] = Object.entries(HEADINGS)
  .flatMap(([kind, keys]) => keys.map((k) => ({ key: k, kind: kind as SectionKind })))
  .sort((a, b) => b.key.length - a.key.length);
/** Formes sans espaces : « EXPERIENCEPROFESSIONNELLE » (lettres espacées recollées par la lecture). */
const COMPACT = new Map(INDEX.map(({ key, kind }) => [key.replace(/[\s'-]/g, ""), kind]));

function normHeading(text: string): string {
  return fold(text)
    .replace(/&/g, " et ")
    .replace(/^[^\p{L}]+/u, "")
    .replace(/[^\p{L}]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Mots qui peuvent aussi être une ligne de contenu : titre admis seulement s'il est mis en forme. */
const AMBIGUOUS = new Set([
  "leadership", "tools", "training", "trainings", "parcours", "missions", "about", "other", "autres", "divers", "qualifications",
  "langue", "informatique", "logiciels", "outils", "technologies", "expertise", "mooc", "courses", "degrees", "signature",
  "declaration", "permis", "availability", "disponibilite", "communications", "conferences", "prix", "attestations", "emplois",
  "employment", "carriere", "stages", "presentation", "objectif", "objective", "resume", "profil", "profile", "interets",
  "passions", "references", "contact", "contacts", "engagements", "atouts", "aptitudes", "qualites", "etudes", "cursus",
  "portfolio", "realisations", "accroche", "en bref", "summary", "skills", "affiliations", "memberships",
]);

export function isAmbiguousHeading(text: string): boolean {
  return AMBIGUOUS.has(normHeading(text));
}

export function classifyHeading(text: string): SectionKind | null {
  const n = normHeading(text);
  if (!n || n.split(" ").length > 6) return null;
  for (const { key, kind } of INDEX) {
    if (n === key) return kind;
  }
  const compact = n.replace(/[\s'-]/g, "");
  return compact.length >= 6 ? (COMPACT.get(compact) ?? null) : null;
}

/** Titre « au début de ligne » : « COMPÉTENCES : Python, Java » ouvre la rubrique et garde la suite. */
function headingPrefix(text: string): SectionKind | null {
  const m = /^([^:]{3,45}):\s*\S/.exec(text);
  if (!m) return null;
  return classifyHeading(m[1]!);
}

export function detectSections(lines: Line[], textLength: number): Section[] {
  const sizes = lines.map((l) => l.fontSize).filter((s) => s > 0);
  const body = sizes.length ? [...sizes].sort((a, b) => a - b)[Math.floor(sizes.length / 2)]! : 0;
  const marks: { kind: SectionKind; title: string; start: number; contentStart: number }[] = [];
  for (const line of lines) {
    const t = line.text.trim();
    if (/^[•▪●◦■\-–*]\s/.test(t)) continue;
    let kind = classifyHeading(t);
    let contentStart = line.end + 1;
    if (!kind) {
      kind = headingPrefix(t);
      // « Environnement technique : Java, Spring » au milieu d'un poste reste dans le poste.
      const current = marks[marks.length - 1]?.kind;
      if (kind === "skills" && (current === "experience" || current === "projects" || current === "volunteer")) kind = null;
      if (kind) contentStart = line.start + t.indexOf(":") + 1;
    } else {
      const styled = line.bold || (body > 0 && line.fontSize > body * 1.1) || (t === t.toUpperCase() && /\p{Lu}/u.test(t)) || /:\s*$/.test(t);
      // Un titre non mis en forme n'est accepté que s'il est seul sur sa ligne, court,
      // et pas un mot qui pourrait aussi être du contenu (« Leadership », « Outils »).
      if (!styled && (t.split(/\s+/).length > 4 || isAmbiguousHeading(t))) kind = null;
    }
    if (kind) marks.push({ kind, title: t.replace(/:.*$/, "").trim(), start: line.start, contentStart });
  }
  const sections: Section[] = [];
  const firstStart = marks[0]?.start ?? textLength;
  if (firstStart > 0) sections.push({ kind: "header", title: "", start: 0, end: firstStart });
  for (const [i, m] of marks.entries()) {
    const end = marks[i + 1]?.start ?? textLength;
    sections.push({ kind: m.kind, title: m.title, start: Math.min(m.contentStart, end), end });
  }
  return sections;
}

export function sectionAt(sections: Section[], pos: number): Section | undefined {
  for (const s of sections) if (pos >= s.start && pos < s.end) return s;
  return undefined;
}
