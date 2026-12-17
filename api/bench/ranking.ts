// Qualité du classement sur un vivier de CV générés (voir test/generator/ranking-eval.ts).
// Lancement : npm run bench:ranking  (option : --variants 6 pour un vivier plus grand)
import { buildPool, evaluate } from "../test/generator/ranking-eval.js";
import { trigramSemantic } from "../test/helpers.js";

const args = process.argv.slice(2);
const v = Number(args[args.indexOf("--variants") + 1]);
const variants = args.includes("--variants") && v > 0 ? v : 4;

async function main() {
  const t0 = performance.now();
  const pool = await buildPool(variants);
  const t1 = performance.now();
  console.log(`Vivier : ${pool.length} CV (${variants} variantes x 7 métiers x 3 niveaux x 2 genres, 5 formats), analysés en ${Math.round(t1 - t0)} ms`);
  for (const [name, sem] of [["moteur lexical (sans modèle)", null], ["avec similarité sémantique de test (trigrammes)", trigramSemantic]] as const) {
    const r = await evaluate(pool, sem);
    console.log(`\n${name} : NDCG@10 ${r.ndcg10.toFixed(3)}, paires bien ordonnées ${(100 * r.pairAccuracy).toFixed(1)} %, premier = CV fort du bon métier pour ${r.topOk}/7 offres`);
    for (const o of r.offers) {
      console.log(`  ${o.offer.padEnd(15)} NDCG@10 ${o.ndcg10.toFixed(3)}  paires ${(100 * o.pairAccuracy).toFixed(1)} %${o.worst.length ? `  pire : ${o.worst[0]}` : ""}`);
    }
  }
}
main();
