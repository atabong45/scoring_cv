// Référentiel de compétences : cohérence interne, détection FR/EN, pas de faux positifs sur des
// phrases banales de CV ou d'offre.
import { describe, expect, it } from "vitest";
import { findSkillMentions } from "../../src/extract/skills.js";
import { fold } from "../../src/extract/text.js";
import { SKILLS, SKILL_BY_ID } from "../../src/knowledge/skills.js";

const ids = (t: string) => [...new Set(findSkillMentions(t).filter((m) => !m.negated).map((m) => m.conceptId))].sort();

describe("référentiel", () => {
  it("identifiants et variantes uniques, liens valides", () => {
    expect(new Set(SKILLS.map((s) => s.id)).size).toBe(SKILLS.length);
    const owner = new Map<string, string>();
    for (const s of SKILLS)
      for (const a of [...s.aliases, fold(s.fr), fold(s.en)]) {
        const k = fold(a);
        const o = owner.get(k);
        expect(o === undefined || o === s.id, `${k} : ${o} et ${s.id}`).toBe(true);
        owner.set(k, s.id);
      }
    for (const s of SKILLS) for (const r of [s.parent, ...(s.implies ?? []), ...(s.related ?? [])]) if (r) expect(SKILL_BY_ID.has(r), `${s.id} -> ${r}`).toBe(true);
    expect(SKILLS.length).toBeGreaterThanOrEqual(300);
  });

  it("reconnaît le même concept en français et en anglais", () => {
    const pairs: [string, string, string][] = [
      ["Suivi-évaluation de projets financés par l'Union européenne", "Monitoring and evaluation of donor projects", "monitoring_eval"],
      ["Lutte contre le blanchiment et KYC", "Anti-money laundering checks", "aml_kyc"],
      ["Gestion de flotte et suivi GPS", "Fleet management", "fleet"],
      ["Systèmes d'information géographique (QGIS)", "Remote sensing with ArcGIS", "gis"],
      ["Fibre optique FTTH", "Fiber optics splicing", "fiber"],
      ["Énergie solaire photovoltaïque", "Solar energy sizing", "solar"],
      ["Résistance au stress", "Working under pressure", "stress_mgmt"],
      ["Gestion des risques opérationnels", "Credit risk modelling", "risk_mgmt"],
    ];
    for (const [fr, en, id] of pairs) {
      expect(ids(fr), fr).toContain(id);
      expect(ids(en), en).toContain(id);
    }
  });

  it("pas de compétence inventée dans des phrases banales", () => {
    const banal = [
      "Rémunération attractive selon profil, salaire en francs CFA.",
      "Rejoignez une équipe dynamique dans un environnement stimulant.",
      "Investissement personnel et solide expérience exigés.",
      "Société Générale Cameroun SAS, Douala. Réception des candidatures jusqu'au 30 janvier.",
      "Diplômé de l'École des Mines, routes nationales, accueil des stagiaires.",
      "Restauration d'une base de données après incident.",
    ];
    const got = banal.flatMap((t) => ids(t));
    for (const bad of ["compensation", "initiative", "forestry", "investment", "spss", "cfa", "reception", "mining", "roads", "catering", "code_review", "creativity"]) expect(got, bad).not.toContain(bad);
  });
});
