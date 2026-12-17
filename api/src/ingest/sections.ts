// Reconnaissance des rubriques d'un CV : titres connus, aidés par la graisse, la taille et les majuscules.

import type { Line, Section, SectionKind } from "../domain/types.js";
import { fold } from "../extract/text.js";

const HEADINGS: Record<Exclude<SectionKind, "header" | "other">, string[]> = {
  experience: [
    "experience", "experiences", "experience professionnelle", "experiences professionnelles", "parcours professionnel",
    "work experience", "professional experience", "employment history", "employment", "emplois", "carriere",
    "historique professionnel", "experience pro", "stages", "internships", "stages et emplois", "emplois et stages",
    "experiences et stages", "work history", "experience de travail", "experiences significatives",
  ],
  education: [
    "formation", "formations", "education", "diplomes", "diplomes et formations", "cursus", "parcours academique",
    "etudes", "academic background", "formation academique", "qualifications academiques", "parcours scolaire",
    "parcours universitaire", "formation et diplomes", "academic qualifications", "educational background", "scolarite",
  ],
  skills: [
    "competences", "competences techniques", "skills", "technical skills", "savoir-faire", "outils", "technologies",
    "stack technique", "connaissances informatiques", "competences cles", "hard skills", "expertise", "competences informatiques",
    "competences professionnelles", "domaines de competences", "key skills", "core skills", "outils et technologies",
    "environnement technique", "logiciels", "informatique", "competences et outils", "core competencies",
  ],
  softskills: ["qualites", "savoir-etre", "soft skills", "qualites personnelles", "atouts", "aptitudes"],
  languages: ["langues", "languages", "langues parlees", "competences linguistiques", "langues etrangeres", "language skills"],
  projects: [
    "projets", "projects", "realisations", "projets personnels", "projets academiques", "portfolio", "projets realises",
    "principales realisations", "personal projects", "academic projects", "key projects",
  ],
  certifications: [
    "certifications", "certificats", "licences et certifications", "certifications et formations", "accreditations",
    "certifications professionnelles", "licenses and certifications", "licenses & certifications", "formations complementaires",
  ],
  summary: [
    "profil", "resume", "summary", "a propos", "a propos de moi", "about me", "objectif", "objectif professionnel", "profile",
    "presentation", "professional summary", "profil professionnel", "career objective", "objective",
  ],
  interests: ["centres d'interet", "centres d'interets", "loisirs", "interets", "hobbies", "interests", "activites extra-professionnelles", "passions"],
  references: ["references", "referees"],
  personal: ["contact", "coordonnees", "informations personnelles", "personal information", "etat civil", "personal details", "contacts"],
  volunteer: ["benevolat", "vie associative", "volunteering", "volunteer experience", "engagements", "activites associatives"],
};

const INDEX: { key: string; kind: SectionKind }[] = Object.entries(HEADINGS)
  .flatMap(([kind, keys]) => keys.map((k) => ({ key: k, kind: kind as SectionKind })))
  .sort((a, b) => b.key.length - a.key.length);

function normHeading(text: string): string {
  return fold(text)
    .replace(/^[\s\d.)•▪●◦■\-–—*#|]+/, "")
    .replace(/[:.\s|_\-–—]+$/g, "")
    .replace(/&/g, "et")
    .replace(/\s+/g, " ")
    .trim();
}

export function classifyHeading(text: string): SectionKind | null {
  const n = normHeading(text);
  if (!n || n.split(" ").length > 6) return null;
  for (const { key, kind } of INDEX) {
    if (n === key) return kind;
  }
  return null;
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
      if (kind) contentStart = line.start + t.indexOf(":") + 1;
    } else {
      const styled = line.bold || (body > 0 && line.fontSize > body * 1.1) || t === t.toUpperCase();
      // Un titre non mis en forme n'est accepté que s'il est seul sur sa ligne et court.
      if (!styled && t.split(/\s+/).length > 4) kind = null;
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
