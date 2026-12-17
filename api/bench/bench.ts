// Banc d'essai : temps de chaque étape pour un CV, puis débit d'un lot.
// Lancement : npm run bench  (options : --n 200 pour la taille du lot, --json pour une sortie machine)
//
// Les CV sont générés (7 métiers x 3 niveaux x 4 mises en page) : on mesure le code, pas le réseau.
// La partie sémantique (service Python) n'est pas comptée ici : voir bench/inference.md.

import { availableParallelism } from "node:os";
import { performance } from "node:perf_hooks";
import { extractCv } from "../src/extract/cv.js";
import { extractOffer } from "../src/extract/offer.js";
import { buildDocumentModel } from "../src/ingest/layout.js";
import { readPdf } from "../src/ingest/pdf.js";
import { scoreMatch } from "../src/score/score.js";
import { AnalysisPool } from "../src/workers/pool.js";
import { OCCUPATIONS, OFFERS, makeCv } from "../test/generator/profiles.js";
import { renderCvPdf, type Layout } from "../test/generator/render.js";

const args = process.argv.slice(2);
const argN = Number(args[args.indexOf("--n") + 1]);
const BATCH = args.includes("--n") && argN > 0 ? argN : 200;
const JSON_OUT = args.includes("--json");
const REF = 2026.95;

function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
}
const r1 = (x: number) => Math.round(x * 10) / 10;

async function main() {
  const layouts: Layout[] = ["classic", "sidebar", "reordered", "dark_sidebar"];
  const pdfs: { occ: (typeof OCCUPATIONS)[number]; data: Uint8Array }[] = [];
  for (const occ of OCCUPATIONS)
    for (const st of ["fort", "moyen", "faible"] as const)
      for (const layout of layouts) pdfs.push({ occ, data: await renderCvPdf(makeCv(occ, st), { layout, pages: layout === "classic" ? 2 : 1 }) });
  const offers = new Map(OCCUPATIONS.map((o) => [o, extractOffer(OFFERS[o])]));

  // Préchauffage (compilation JIT, chargement de pdf.js).
  for (const p of pdfs.slice(0, 5)) extractCv(buildDocumentModel(await readPdf(p.data)), REF);

  const t = { read: [] as number[], layout: [] as number[], extract: [] as number[], score: [] as number[], total: [] as number[] };
  const offerMs: number[] = [];
  for (const o of OCCUPATIONS) {
    const a = performance.now();
    extractOffer(OFFERS[o]);
    offerMs.push(performance.now() - a);
  }
  for (const p of pdfs) {
    const a = performance.now();
    const raw = await readPdf(p.data);
    const b = performance.now();
    const doc = buildDocumentModel(raw);
    const c = performance.now();
    const { profile, maskedText } = extractCv(doc, REF);
    const d = performance.now();
    const off = offers.get(p.occ)!;
    await scoreMatch({ offer: off.offer, offerText: off.normalizedText, cv: profile, cvText: maskedText, semantic: null });
    const e = performance.now();
    t.read.push(b - a);
    t.layout.push(c - b);
    t.extract.push(d - c);
    t.score.push(e - d);
    t.total.push(e - a);
  }

  // Débit d'un lot avec le pool de workers (analyse) puis le score dans le fil principal.
  const workers = Math.max(1, Math.min(4, availableParallelism()));
  const pool = new AnalysisPool({ size: workers, timeoutMs: 20_000, maxMemoryMb: 512 });
  await Promise.all(pdfs.slice(0, workers).map((p) => pool.analyzePdf(p.data, { referenceDate: REF, maxPages: 20 })));
  const batch = Array.from({ length: BATCH }, (_, i) => pdfs[i % pdfs.length]!);
  const t0 = performance.now();
  await Promise.all(
    batch.map(async (p) => {
      const r = await pool.analyzePdf(p.data, { referenceDate: REF, maxPages: 20 });
      const off = offers.get(p.occ)!;
      await scoreMatch({ offer: off.offer, offerText: off.normalizedText, cv: r.profile, cvText: r.maskedText, semantic: null });
    }),
  );
  const batchMs = performance.now() - t0;
  await pool.close();

  const summary = {
    cvs: pdfs.length,
    perCvMs: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { p50: r1(pct(v, 50)), p95: r1(pct(v, 95)), max: r1(Math.max(...v)) }])),
    offerExtractMs: { p50: r1(pct(offerMs, 50)), max: r1(Math.max(...offerMs)) },
    batch: { size: BATCH, workers, totalMs: Math.round(batchMs), cvPerSecond: r1((BATCH / batchMs) * 1000), cvPerMinute: Math.round((BATCH / batchMs) * 60_000) },
  };
  if (JSON_OUT) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }
  console.log(`${pdfs.length} CV (7 métiers x 3 niveaux x 4 mises en page), temps par CV en ms :`);
  console.log("étape        p50     p95     max");
  for (const [k, v] of Object.entries(summary.perCvMs)) console.log(`${k.padEnd(10)} ${String(v.p50).padStart(6)}  ${String(v.p95).padStart(6)}  ${String(v.max).padStart(6)}`);
  console.log(`extraction d'une offre : p50 ${summary.offerExtractMs.p50} ms, max ${summary.offerExtractMs.max} ms`);
  console.log(`lot de ${BATCH} CV avec ${workers} workers : ${summary.batch.totalMs} ms, ${summary.batch.cvPerSecond} CV/s (${summary.batch.cvPerMinute} CV/min)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
