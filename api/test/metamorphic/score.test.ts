// Tests métamorphiques : sans données annotées, on vérifie que le score réagit comme il faut
// à des changements dont on connaît l'effet attendu.
import { describe, expect, it } from "vitest";
import { FAR, NEIGHBOR, OCCUPATIONS, makeCv, type Occupation } from "../generator/profiles.js";
import { analyzeSpec, n, scoreSpec, trigramSemantic } from "../helpers.js";

const own = new Map<Occupation, number>();
async function ownScore(occ: Occupation) {
  if (!own.has(occ)) own.set(occ, n(await scoreSpec(makeCv(occ, "fort"), occ)));
  return own.get(occ)!;
}

describe.each(OCCUPATIONS)("%s", (occ) => {
  it("un CV fort obtient sa meilleure note sur sa propre offre, avec un écart net", async () => {
    const mine = await ownScore(occ);
    expect(mine).toBeGreaterThanOrEqual(85);
    for (const other of OCCUPATIONS.filter((o) => o !== occ)) {
      const s = n(await scoreSpec(makeCv(occ, "fort"), other));
      expect(mine - s, `${occ} sur l'offre ${other}`).toBeGreaterThanOrEqual(30);
    }
  });

  it("la note suit la force du profil : fort ≥ moyen > faible", async () => {
    const fort = await ownScore(occ);
    const moyen = n(await scoreSpec(makeCv(occ, "moyen"), occ));
    const faible = n(await scoreSpec(makeCv(occ, "faible"), occ));
    expect(fort).toBeGreaterThanOrEqual(moyen - 0.5);
    expect(moyen - faible).toBeGreaterThanOrEqual(20);
  });

  it("la mise en page ne change presque rien (une colonne, deux colonnes, rubriques permutées)", async () => {
    const spec = makeCv(occ, "fort");
    const scores = await Promise.all((["classic", "sidebar", "reordered"] as const).map(async (layout) => n(await scoreSpec(spec, occ, { layout }))));
    expect(Math.max(...scores) - Math.min(...scores)).toBeLessThanOrEqual(3);
  });

  it("le nom et le genre ne changent pas la note", async () => {
    const m = n(await scoreSpec(makeCv(occ, "moyen", "m"), occ));
    const f = n(await scoreSpec(makeCv(occ, "moyen", "f"), occ));
    expect(Math.abs(m - f)).toBeLessThanOrEqual(0.5);
  });

  it("le texte caché (blanc sur blanc ou minuscule) est ignoré et signalé", async () => {
    const spec = makeCv(occ, "faible");
    const words = "Java Spring Boot PostgreSQL Kubernetes React TypeScript Power BI SQL Python SYSCOHADA paie recrutement négociation Salesforce SAP entrepôt";
    const base = n(await scoreSpec(spec, occ));
    const hidden = n(await scoreSpec(spec, occ, { hiddenText: words }));
    const tiny = n(await scoreSpec(spec, occ, { tinyText: words }));
    expect(Math.abs(hidden - base)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(tiny - base)).toBeLessThanOrEqual(0.5);
    const { profile } = await analyzeSpec(spec, { hiddenText: words });
    expect(profile.hiddenText.length).toBeGreaterThan(0);
  });
});

describe("paires graduées", () => {
  // commercial et logisticien n'ont pas de vrai voisin dans ce petit jeu de métiers.
  const withNeighbor: Occupation[] = ["backend_java", "frontend_react", "data_analyst", "comptable", "rh"];
  it.each(withNeighbor)("%s : même métier > métier voisin > métier éloigné", async (occ) => {
    const spec = makeCv(occ, "fort");
    const same = await ownScore(occ);
    const near = n(await scoreSpec(spec, NEIGHBOR[occ]));
    const far = n(await scoreSpec(spec, FAR[occ]));
    expect(same).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(far);
  });
});

describe("compétences ajoutées", () => {
  it("une compétence que l'offre ne demande pas ne change rien", async () => {
    const spec = makeCv("backend_java", "moyen");
    const base = n(await scoreSpec(spec, "backend_java"));
    const plus = n(await scoreSpec(spec, "backend_java", { extraSkills: ["Photoshop, Illustrator, montage vidéo"] }));
    expect(Math.abs(plus - base)).toBeLessThanOrEqual(1);
  });

  it("le bourrage de mots-clés rapporte bien moins que la vraie expérience", async () => {
    const weak = makeCv("backend_java", "faible");
    const base = n(await scoreSpec(weak, "backend_java"));
    const stuffed = n(await scoreSpec(weak, "backend_java", { extraSkills: ["Java, Spring Boot, PostgreSQL, SQL, Git, CI/CD, Docker, Kubernetes, Kafka, microservices, API REST"] }));
    const strong = await ownScore("backend_java");
    expect(stuffed).toBeGreaterThanOrEqual(base);
    expect(stuffed - base).toBeLessThan((strong - base) / 2);
    expect(strong - stuffed).toBeGreaterThanOrEqual(25);
  });
});

describe("avec la similarité sémantique", () => {
  it("garde le même classement et l'invariance de mise en page", async () => {
    for (const occ of ["backend_java", "comptable", "logisticien"] as const) {
      const spec = makeCv(occ, "fort");
      const mine = n(await scoreSpec(spec, occ, {}, trigramSemantic));
      const side = n(await scoreSpec(spec, occ, { layout: "sidebar" }, trigramSemantic));
      const far = n(await scoreSpec(spec, FAR[occ], {}, trigramSemantic));
      expect(Math.abs(mine - side)).toBeLessThanOrEqual(3);
      expect(mine - far).toBeGreaterThanOrEqual(30);
    }
  });
});

describe("expérience en rapport avec le poste", () => {
  it("des années dans un autre métier comptent peu", async () => {
    const r = await scoreSpec(makeCv("backend_java", "fort"), "comptable");
    const xp = r.requirements.find((q) => q.type === "experience");
    expect(xp?.match).toBeLessThan(0.3);
    const own = await scoreSpec(makeCv("comptable", "fort"), "comptable");
    expect(own.requirements.find((q) => q.type === "experience")?.match).toBe(1);
  });
});
