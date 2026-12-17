// Tables de référence : diplômes vers le Cadre européen des certifications (CEC / EQF),
// langues vers ISO 639-1, niveaux vers le CECRL, villes et pays.

import type { Cefr } from "../domain/types.js";

/** Du plus élevé au plus bas : la première règle qui correspond l'emporte sur une même ligne. */
export const DEGREE_RULES: { re: RegExp; eqf: number; label: string }[] = [
  { re: /\b(doctorat|phd|ph\.d|doctorate|docteur en|doctor of philosophy|bac\s*\+\s*8)\b/, eqf: 8, label: "Doctorat" },
  { re: /\b(master\s*(?:2|ii|pro|professionnel|recherche|of|en|in|de|d')|master'?s degree|mastere|mba|msc|m\.sc|dea|dess|diplome d'ingenieur|ingenieur de conception|ingenieur en|ingenieur d'etat|diplome d'etudes superieures specialisees|engineering degree|meng|m\.eng|bac\s*\+\s*5|bac\s*\+\s*6|dipes\s*(?:2|ii)|dipet\s*(?:2|ii)|master)\b(?!\s*class)/, eqf: 7, label: "Master / Ingénieur" },
  { re: /\b(maitrise(?!\s+(?:de|du|des|d'|la|l'|parfaite|avancee|technique|d'oeuvre))|master\s*1|m1|bac\s*\+\s*4)\b/, eqf: 6, label: "Maîtrise / Master 1" },
  { re: /\b(licence|bachelor'?s?|bsc|b\.sc|b\.eng|beng|ingenieur des travaux|bac\s*\+\s*3|dipes\s*(?:1|i)\b|dipet\s*(?:1|i)\b|undergraduate degree|ba hons|bachelor of)\b/, eqf: 6, label: "Licence / Bachelor" },
  { re: /\b(bts|dut|hnd|deug|dts|bac\s*\+\s*2|higher national diploma|brevet de technicien superieur|diplome universitaire de technologie|associate degree|deust|cpge|classes? preparatoires?)\b/, eqf: 5, label: "Bac+2 (BTS, DUT, HND)" },
  { re: /\b(baccalaureat|bac(?!\s*\+)|gce a\s*level|a\s*-?\s*levels?|advanced level|high school diploma|brevet de technicien\b|bt\b)\b/, eqf: 4, label: "Baccalauréat / GCE A Level" },
  { re: /\b(probatoire|gce o\s*level|o\s*-?\s*levels?|ordinary level|cap|bep)\b/, eqf: 3, label: "Probatoire / GCE O Level / CAP" },
  { re: /\b(bepc|brevet des colleges|cepe|fslc)\b/, eqf: 2, label: "BEPC / brevet" },
];

export const SCOLARITE_MASTER_FALSE = /\bscrum master\b/;

export const LANGUAGE_NAMES: { re: RegExp; code: string; fr: string }[] = [
  { re: /\b(francais|french|langue francaise)\b/, code: "fr", fr: "français" },
  { re: /\b(anglais|english|langue anglaise)\b/, code: "en", fr: "anglais" },
  { re: /\b(allemand|german|deutsch)\b/, code: "de", fr: "allemand" },
  { re: /\b(espagnol|spanish|espanol|castillan)\b/, code: "es", fr: "espagnol" },
  { re: /\b(italien|italian)\b/, code: "it", fr: "italien" },
  { re: /\b(portugais|portuguese)\b/, code: "pt", fr: "portugais" },
  { re: /\b(arabe|arabic)\b/, code: "ar", fr: "arabe" },
  { re: /\b(chinois|mandarin|chinese)\b/, code: "zh", fr: "chinois" },
  { re: /\b(russe|russian)\b/, code: "ru", fr: "russe" },
  { re: /\b(neerlandais|dutch|flamand)\b/, code: "nl", fr: "néerlandais" },
  { re: /\b(japonais|japanese)\b/, code: "ja", fr: "japonais" },
  { re: /\b(swahili|kiswahili)\b/, code: "sw", fr: "swahili" },
];

/** Mots de niveau vers le CECRL, testés dans l'ordre (les expressions longues d'abord). */
export const LEVEL_WORDS: { re: RegExp; level: Cefr }[] = [
  { re: /\b(langue maternelle|mother tongue|native speaker|native|natif|native-level|bilingue|bilingual|maternelle)\b/, level: "C2" },
  { re: /\b(courant|fluent|fluently|tres bien|tres bon niveau|tres bonne maitrise|avance|advanced|operationnel|full professional|excellent niveau|excellente maitrise|parfaite maitrise|maitrise parfaite)\b/, level: "C1" },
  { re: /\b(bon niveau|bonne maitrise|bien|good|upper[- ]intermediate|professionnel|professional working|lu,? ecrit,? parle|maitrise)\b/, level: "B2" },
  { re: /\b(intermediaire|moyen|intermediate|assez bien|correct|conversationnel|conversational)\b/, level: "B1" },
  { re: /\b(notions|debutant|elementaire|basic|beginner|scolaire|connaissances de base|bases|limited working)\b/, level: "A2" },
];

export function cefrFromScore(test: string, value: number): Cefr | null {
  switch (test) {
    case "toeic":
      if (value >= 945) return "C1";
      if (value >= 785) return "B2";
      if (value >= 550) return "B1";
      if (value >= 225) return "A2";
      return "A1";
    case "toefl":
      if (value >= 110) return "C2";
      if (value >= 95) return "C1";
      if (value >= 72) return "B2";
      if (value >= 42) return "B1";
      return "A2";
    case "ielts":
      if (value >= 8.5) return "C2";
      if (value >= 7) return "C1";
      if (value >= 5.5) return "B2";
      if (value >= 4) return "B1";
      return "A2";
    default:
      return null;
  }
}

export interface Place {
  name: string;
  country: string;
  aliases: string[];
}

export const CITIES: Place[] = [
  { name: "Douala", country: "CM", aliases: ["douala"] },
  { name: "Yaoundé", country: "CM", aliases: ["yaounde"] },
  { name: "Bafoussam", country: "CM", aliases: ["bafoussam"] },
  { name: "Bamenda", country: "CM", aliases: ["bamenda"] },
  { name: "Garoua", country: "CM", aliases: ["garoua"] },
  { name: "Maroua", country: "CM", aliases: ["maroua"] },
  { name: "Ngaoundéré", country: "CM", aliases: ["ngaoundere"] },
  { name: "Bertoua", country: "CM", aliases: ["bertoua"] },
  { name: "Ebolowa", country: "CM", aliases: ["ebolowa"] },
  { name: "Kribi", country: "CM", aliases: ["kribi"] },
  { name: "Limbé", country: "CM", aliases: ["limbe"] },
  { name: "Buea", country: "CM", aliases: ["buea"] },
  { name: "Kumba", country: "CM", aliases: ["kumba"] },
  { name: "Edéa", country: "CM", aliases: ["edea"] },
  { name: "Nkongsamba", country: "CM", aliases: ["nkongsamba"] },
  { name: "Dschang", country: "CM", aliases: ["dschang"] },
  { name: "Foumban", country: "CM", aliases: ["foumban"] },
  { name: "Mbalmayo", country: "CM", aliases: ["mbalmayo"] },
  { name: "Sangmélima", country: "CM", aliases: ["sangmelima"] },
  { name: "Libreville", country: "GA", aliases: ["libreville"] },
  { name: "Port-Gentil", country: "GA", aliases: ["port-gentil", "port gentil"] },
  { name: "Abidjan", country: "CI", aliases: ["abidjan"] },
  { name: "Dakar", country: "SN", aliases: ["dakar"] },
  { name: "Lomé", country: "TG", aliases: ["lome"] },
  { name: "Cotonou", country: "BJ", aliases: ["cotonou"] },
  { name: "Kinshasa", country: "CD", aliases: ["kinshasa"] },
  { name: "Brazzaville", country: "CG", aliases: ["brazzaville"] },
  { name: "Pointe-Noire", country: "CG", aliases: ["pointe-noire", "pointe noire"] },
  { name: "Malabo", country: "GQ", aliases: ["malabo"] },
  { name: "N'Djamena", country: "TD", aliases: ["n'djamena", "ndjamena"] },
  { name: "Bangui", country: "CF", aliases: ["bangui"] },
  { name: "Lagos", country: "NG", aliases: ["lagos"] },
  { name: "Abuja", country: "NG", aliases: ["abuja"] },
  { name: "Accra", country: "GH", aliases: ["accra"] },
  { name: "Nairobi", country: "KE", aliases: ["nairobi"] },
  { name: "Kigali", country: "RW", aliases: ["kigali"] },
  { name: "Casablanca", country: "MA", aliases: ["casablanca"] },
  { name: "Rabat", country: "MA", aliases: ["rabat"] },
  { name: "Tunis", country: "TN", aliases: ["tunis"] },
  { name: "Alger", country: "DZ", aliases: ["alger", "algiers"] },
  { name: "Paris", country: "FR", aliases: ["paris"] },
  { name: "Lyon", country: "FR", aliases: ["lyon"] },
  { name: "Marseille", country: "FR", aliases: ["marseille"] },
  { name: "Toulouse", country: "FR", aliases: ["toulouse"] },
  { name: "Lille", country: "FR", aliases: ["lille"] },
  { name: "Bordeaux", country: "FR", aliases: ["bordeaux"] },
  { name: "Nantes", country: "FR", aliases: ["nantes"] },
  { name: "Montréal", country: "CA", aliases: ["montreal"] },
  { name: "Québec", country: "CA", aliases: ["quebec city", "ville de quebec"] },
  { name: "Toronto", country: "CA", aliases: ["toronto"] },
  { name: "Bruxelles", country: "BE", aliases: ["bruxelles", "brussels"] },
  { name: "Genève", country: "CH", aliases: ["geneve", "geneva"] },
  { name: "Londres", country: "GB", aliases: ["londres", "london"] },
  { name: "Berlin", country: "DE", aliases: ["berlin"] },
  { name: "Dubaï", country: "AE", aliases: ["dubai"] },
];

export const COUNTRIES: { code: string; aliases: string[] }[] = [
  { code: "CM", aliases: ["cameroun", "cameroon"] },
  { code: "GA", aliases: ["gabon"] },
  { code: "CI", aliases: ["cote d'ivoire", "ivory coast"] },
  { code: "SN", aliases: ["senegal"] },
  { code: "TG", aliases: ["togo"] },
  { code: "BJ", aliases: ["benin"] },
  { code: "CD", aliases: ["rdc", "republique democratique du congo", "dr congo"] },
  { code: "CG", aliases: ["congo", "congo-brazzaville"] },
  { code: "GQ", aliases: ["guinee equatoriale", "equatorial guinea"] },
  { code: "TD", aliases: ["tchad", "chad"] },
  { code: "CF", aliases: ["centrafrique", "republique centrafricaine", "central african republic"] },
  { code: "NG", aliases: ["nigeria"] },
  { code: "GH", aliases: ["ghana"] },
  { code: "KE", aliases: ["kenya"] },
  { code: "RW", aliases: ["rwanda"] },
  { code: "MA", aliases: ["maroc", "morocco"] },
  { code: "TN", aliases: ["tunisie", "tunisia"] },
  { code: "DZ", aliases: ["algerie", "algeria"] },
  { code: "FR", aliases: ["france"] },
  { code: "CA", aliases: ["canada"] },
  { code: "BE", aliases: ["belgique", "belgium"] },
  { code: "CH", aliases: ["suisse", "switzerland"] },
  { code: "GB", aliases: ["royaume-uni", "royaume uni", "united kingdom", "uk", "angleterre"] },
  { code: "DE", aliases: ["allemagne", "germany"] },
  { code: "US", aliases: ["etats-unis", "etats unis", "usa", "united states"] },
  { code: "AE", aliases: ["emirats arabes unis", "uae"] },
];
