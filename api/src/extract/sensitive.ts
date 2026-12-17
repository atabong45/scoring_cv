// Masquage des données personnelles qui ne doivent jamais servir au score :
// nom, contacts, date et lieu de naissance, âge, sexe, état civil, nationalité, religion, adresse précise.
// Le masquage a lieu avant toute extraction et tout appel à un modèle.
// Les formes féminines des intitulés sont ramenées à une forme unique pour que le genre
// n'influence pas la similarité sémantique.

import type { DocumentModel, Line } from "../domain/types.js";
import { classifyHeading } from "../ingest/sections.js";
import { CITIES, COUNTRIES } from "../knowledge/tables.js";
import { fold } from "./text.js";

export interface MaskResult {
  doc: DocumentModel;
  counts: Map<string, number>;
  /** Ville et pays lus dans l'en-tête avant masquage de l'adresse. */
  homeCity?: string;
  homeCountry?: string;
}

const TITLE_WORDS =
  /\b(developpeu|ingenieu|engineer|developer|manager|chef|responsable|assistant|analyste|analyst|consultant|directeu|technicien|comptable|commercial|charge|administrat|architecte|designer|stagiaire|intern|data|scientist|lead|head|officer|specialist|specialiste|expert|gestionnaire|coordinat|auditeu|juriste|infirmi|enseignant|formateu|logisticien|curriculum|vitae|cv)\w*/;

type Rule = { kind: string; re: RegExp; token: string };

const RULES: Rule[] = [
  // Longueurs bornées (limites de la norme) : sans borne, une longue suite de lettres avant un « @ »
  // coûtait un temps quadratique (11 s pour 100 000 caractères).
  { kind: "email", re: /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,6}/g, token: "[EMAIL]" },
  { kind: "lien", re: /\b(?:https?:\/\/|www\.)\S+|\b(?:linkedin\.com|github\.com|gitlab\.com)\/\S+/gi, token: "[LIEN]" },
  {
    kind: "telephone",
    re: /(?:(?:\+|00)\s?\d{1,3}[\s.-]?)?(?:\(?\d{1,4}\)?[\s.-]?){2,5}\d{2,4}/g,
    token: "[TEL]",
  },
  {
    kind: "naissance",
    re: /\b(?:n[ée]e?\s+le|n[ée]e?\s+en|date\s+(?:et\s+lieu\s+)?de\s+naissance|lieu\s+de\s+naissance|born(?:\s+on)?|date\s+of\s+birth|place\s+of\s+birth|d\.?o\.?b\.?)\s*:?\s*[^\n,;|]{0,40}/gi,
    token: "[NAISSANCE]",
  },
  { kind: "naissance", re: /\bn[ée]e?\s+(?:à|a)\s+[^\n,;|]{0,30}/gi, token: "[NAISSANCE]" },
  { kind: "age", re: /\b(?:[aâ]ge\s*:?\s*\d{2}\s*(?:ans|years?)?|\d{2}\s*ans\b(?!\s*d['’]exp)|\d{2}\s*years?\s*old)/gi, token: "[AGE]" },
  { kind: "sexe", re: /\b(?:sexe|genre|gender|sex)\s*:?\s*(?:masculin|f[ée]minin|homme|femme|male|female|m|f)\b/gi, token: "[SEXE]" },
  {
    kind: "etat_civil",
    re: /\b(?:situation\s+(?:matrimoniale|familiale)\s*:?\s*)?(?:mari[ée]e?|c[ée]libataire|divorc[ée]e?|veu(?:f|ve)|married|single|divorced|widowed|en\s+couple|pacs[ée]e?)(?:\s*,?\s*(?:avec\s+)?\d+\s+enfants?|\s*,?\s*\d+\s+child(?:ren)?)?\b/gi,
    token: "[ETAT_CIVIL]",
  },
  { kind: "etat_civil", re: /\b(?:situation\s+(?:matrimoniale|familiale)|marital\s+status)\s*:?\s*[^\n,;|]{0,25}/gi, token: "[ETAT_CIVIL]" },
  { kind: "nationalite", re: /\b(?:nationalit[ée]|nationality|citoyennet[ée]|citizenship)\s*:?\s*[^\n,;|]{0,30}/gi, token: "[NATIONALITE]" },
  { kind: "religion", re: /\b(?:religion|confession|culte)\s*:?\s*[^\n,;|]{0,30}/gi, token: "[RELIGION]" },
  { kind: "civilite", re: /\b(?:monsieur|madame|mademoiselle|mme|mlle|mr|mrs|ms|miss)\b\.?/gi, token: "[CIVILITE]" },
  {
    kind: "adresse",
    re: /\b(?:adresse|address|domicile)\s*:?\s*[^\n|]{0,60}|\b(?:b\.?\s?p\.?|bo[iî]te\s+postale|p\.?o\.?\s*box)\s*:?\s*\d+[^\n,;|]{0,25}|\b(?:quartier|lieu-dit|carrefour)\s+[^\n,;|]{0,30}|\b\d{1,4}\s*,?\s*(?:rue|avenue|av\.|boulevard|bd|impasse|all[ée]e|chemin|street|road)\s+[^\n,;|]{0,40}/gi,
    token: "[ADRESSE]",
  },
  { kind: "photo", re: /\b(?:photo|photographie)\s*(?:d'identit[ée])?\s*:?/gi, token: "[PHOTO]" },
];

/** Formes féminines et masculines ramenées à une forme unique (sans effet sur le sens métier). */
const GENDER_FORMS: [RegExp, string][] = [
  [/\b(d[ée]velopp)euse(s?)\b/gi, "$1eur$2"],
  [/\b(ing[ée]nieu)re(s?)\b/gi, "$1r$2"],
  [/\b(direct)rice(s?)\b/gi, "$1eur$2"],
  [/\b(administrat)rice(s?)\b/gi, "$1eur$2"],
  [/\b(coordinat)rice(s?)\b/gi, "$1eur$2"],
  [/\b(r[ée]dact)rice(s?)\b/gi, "$1eur$2"],
  [/\b(formatr)ice(s?)\b/gi, "formateur$2"],
  [/\b(charg[ée])e(s?)\b/gi, "$1$2"],
  [/\b(assistant)e(s?)\b/gi, "$1$2"],
  [/\b(consultant)e(s?)\b/gi, "$1$2"],
  [/\b(gestionnair)e\b/gi, "$1e"],
  [/\b(technicien)ne(s?)\b/gi, "$1$2"],
  [/\b(informaticien)ne(s?)\b/gi, "$1$2"],
  [/\b(infirmi)[eè]re(s?)\b/gi, "$1er$2"],
  [/\b(vend)euse(s?)\b/gi, "$1eur$2"],
  [/\b(commercial)e(s?)\b/gi, "$1$2"],
  [/\b(auditr)ice(s?)\b/gi, "auditeur$2"],
  [/\b(conseill)[eè]re(s?)\b/gi, "$1er$2"],
  [/\b(employ[ée])e(s?)\b/gi, "$1$2"],
  [/\b(stagiaire)\b/gi, "$1"],
  [/\b(dipl[oô]m[ée])e(s?)\b/gi, "$1$2"],
  [/\b(titulaire)\b/gi, "$1"],
  [/\b(motiv[ée]|passionn[ée]|organis[ée]|d[ée]termin[ée])e(s?)\b/gi, "$1$2"],
  [/\b(rigoureu|curieu|s[ée]rieu|consciencieu|travailleu)se(s?)\b/gi, "$1x"],
];

function phoneLooksReal(m: string): boolean {
  const digits = m.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return false;
  // Une période « 2019 - 2021 » ou « 2019 2020 2021 » n'est pas un numéro.
  const groups = m.trim().split(/[\s.\-/()]+/).filter(Boolean);
  if (groups.every((g) => /^(19|20)\d{2}$/.test(g))) return false;
  if (/^(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}$/.test(m.trim())) return false;
  if (groups.some((g) => /^(0?[1-9]|1[0-2])$/.test(g)) && groups.some((g) => /^(19|20)\d{2}$/.test(g)) && digits.length <= 12) return false;
  return true;
}

function maskLine(text: string, counts: Map<string, number>, inHeader: boolean): string {
  let out = text;
  for (const rule of RULES) {
    if (rule.kind === "age" && !inHeader) continue;
    out = out.replace(rule.re, (m) => {
      if (rule.kind === "telephone" && !phoneLooksReal(m)) return m;
      if (rule.kind === "etat_civil" && /^single$/i.test(m.trim()) && !inHeader) return m;
      counts.set(rule.kind, (counts.get(rule.kind) ?? 0) + 1);
      const lead = m.match(/^\s*/)?.[0] ?? "";
      return lead + rule.token;
    });
  }
  return out;
}

export function neutralizeGender(text: string): string {
  let out = text;
  for (const [re, rep] of GENDER_FORMS) out = out.replace(re, rep);
  return out;
}

function looksLikeName(t: string): boolean {
  const words = t.replace(/[,|]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 5) return false;
  if (/\d|@|:/.test(t)) return false;
  if (TITLE_WORDS.test(fold(t))) return false;
  if (classifyHeading(t)) return false;
  return words.every((w) => /^[\p{Lu}][\p{L}'’-]*\.?$/u.test(w) || /^[\p{Lu}'’-]{2,}$/u.test(w));
}

function findPlace(text: string): { city?: string; country?: string } {
  const f = ` ${fold(text)} `;
  for (const c of CITIES) for (const a of c.aliases) if (new RegExp(`[^a-z]${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^a-z]`).test(f)) return { city: c.name, country: c.country };
  for (const c of COUNTRIES) for (const a of c.aliases) if (new RegExp(`[^a-z]${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^a-z]`).test(f)) return { country: c.code };
  return {};
}

export function maskDocument(doc: DocumentModel): MaskResult {
  const counts = new Map<string, number>();
  const firstHeading = doc.lines.findIndex((l) => classifyHeading(l.text) !== null || /^([^:]{3,45}):/.test(l.text) && classifyHeading(l.text.split(":")[0]!) !== null);
  const headerEnd = firstHeading === -1 ? Math.min(doc.lines.length, 8) : firstHeading;

  // Lieu de résidence : lu dans l'en-tête ou la rubrique contact, avant que l'adresse ne soit masquée.
  let home: { city?: string; country?: string } = {};
  let current: string = "header";
  for (const l of doc.lines) {
    const k = classifyHeading(l.text);
    if (k) {
      current = k;
      continue;
    }
    if (current !== "header" && current !== "personal") continue;
    if (/n[ée]e?\s+(le|à|a|en)|naissance|birth/i.test(l.text)) continue;
    const p = findPlace(l.text);
    if (p.city) {
      home = p;
      break;
    }
    if (p.country && !home.country) home = p;
  }

  let nameMasked = false;
  const lines: Line[] = [];
  let text = "";
  for (const [i, l] of doc.lines.entries()) {
    const inHeader = i < headerEnd;
    let t = l.text;
    if (!nameMasked && inHeader && looksLikeName(t)) {
      t = "[NOM]";
      nameMasked = true;
      counts.set("nom", (counts.get("nom") ?? 0) + 1);
    } else if (/^\s*(nom|pr[ée]noms?|name|first name|last name|surname)\s*:/i.test(t)) {
      t = t.replace(/:\s*.*/, ": [NOM]");
      counts.set("nom", (counts.get("nom") ?? 0) + 1);
    } else {
      t = maskLine(t, counts, inHeader);
    }
    t = neutralizeGender(t);
    const start = text.length;
    text += t;
    lines.push({ ...l, text: t, start, end: text.length });
    text += "\n";
  }
  return {
    doc: { ...doc, lines, text },
    counts,
    homeCity: home.city,
    homeCountry: home.country,
  };
}

/** Masquage d'un texte libre (offre d'emploi : contacts du recruteur seulement). */
export function maskFreeText(text: string): string {
  const counts = new Map<string, number>();
  return text
    .split("\n")
    .map((l) => maskLine(l, counts, false))
    .join("\n");
}

export { findPlace };
