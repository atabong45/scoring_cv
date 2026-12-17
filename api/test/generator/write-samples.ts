// Écrit des CV PDF et des offres d'exemple dans ./samples pour essayer l'API à la main.
// Usage : npm run gen:samples [-- dossier]
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { OCCUPATIONS, OFFERS, makeCv } from "./profiles.js";
import { renderCvPdf } from "./render.js";

const dir = process.argv[2] ?? "samples";
await mkdir(join(dir, "cv"), { recursive: true });
await mkdir(join(dir, "offres"), { recursive: true });
for (const occ of OCCUPATIONS) {
  await writeFile(join(dir, "offres", `${occ}.txt`), OFFERS[occ]);
  for (const strength of ["fort", "moyen", "faible"] as const) {
    await writeFile(join(dir, "cv", `${occ}-${strength}.pdf`), await renderCvPdf(makeCv(occ, strength), { layout: strength === "moyen" ? "sidebar" : "classic" }));
  }
}
console.log(`${OCCUPATIONS.length} offres et ${OCCUPATIONS.length * 3} CV écrits dans ${dir}/`);
