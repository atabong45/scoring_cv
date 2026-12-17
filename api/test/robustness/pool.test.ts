// Pool de workers : délai dépassé, document corrompu, reprise après incident, parallélisme.
import { afterAll, describe, expect, it } from "vitest";
import { PdfReadError } from "../../src/ingest/pdf.js";
import { AnalysisPool } from "../../src/workers/pool.js";
import { makeCv } from "../generator/profiles.js";
import { renderCvPdf } from "../generator/render.js";
import { REF_DATE } from "../helpers.js";

const opts = { referenceDate: REF_DATE, maxPages: 10 };
const pools: AnalysisPool[] = [];
const pool = (o: ConstructorParameters<typeof AnalysisPool>[0]) => {
  const p = new AnalysisPool(o);
  pools.push(p);
  return p;
};
afterAll(async () => {
  await Promise.all(pools.map((p) => p.close()));
});

describe("pool d'analyse", () => {
  it("analyse plusieurs CV en parallèle avec le même résultat qu'en direct", async () => {
    const pdf = await renderCvPdf(makeCv("backend_java"));
    const inline = await pool({ size: 0 }).analyzePdf(pdf, opts);
    const p = pool({ size: 2, timeoutMs: 20_000 });
    const results = await Promise.all(Array.from({ length: 6 }, () => p.analyzePdf(pdf, opts)));
    for (const r of results) {
      expect(r.profile.skills.map((s) => s.conceptId).sort()).toEqual(inline.profile.skills.map((s) => s.conceptId).sort());
      expect(r.profile.totalExperienceYears).toBeCloseTo(inline.profile.totalExperienceYears, 6);
    }
    expect(p.stats.done).toBe(6);
    expect(p.pending).toBe(0);
    // Le tampon de l'appelant n'est pas vidé par le transfert au worker.
    expect(pdf.byteLength).toBeGreaterThan(1000);
  }, 60_000);

  it("arrête une analyse trop longue, puis continue avec un worker neuf", async () => {
    const pdf = await renderCvPdf(makeCv("comptable"));
    const p = pool({ size: 1, timeoutMs: 1 });
    const err = await p.analyzePdf(pdf, opts).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(PdfReadError);
    expect((err as PdfReadError).code).toBe("delai_depasse");
    expect(p.stats.timeouts).toBe(1);
    // Même pool, délai raisonnable : le worker remplacé répond.
    (p as unknown as { timeoutMs: number }).timeoutMs = 20_000;
    const ok = await p.analyzePdf(pdf, opts);
    expect(ok.profile.skills.length).toBeGreaterThan(3);
  }, 60_000);

  it("refuse un PDF corrompu sans tomber", async () => {
    const p = pool({ size: 1, timeoutMs: 20_000 });
    const garbage = new Uint8Array(4096).map((_, i) => (i * 7919) % 256);
    const truncated = (await renderCvPdf(makeCv("rh"))).slice(0, 1500);
    for (const data of [garbage, truncated, new TextEncoder().encode("%PDF-1.7\n%%EOF")]) {
      const err = await p.analyzePdf(data, opts).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(PdfReadError);
    }
    const ok = await p.analyzePdf(await renderCvPdf(makeCv("rh")), opts);
    expect(ok.profile.sections.length).toBeGreaterThan(2);
  }, 60_000);

  it("rejette les travaux en attente à la fermeture", async () => {
    const p = new AnalysisPool({ size: 1, timeoutMs: 20_000 });
    const pdf = await renderCvPdf(makeCv("rh"));
    const a = p.analyzePdf(pdf, opts).catch((e: Error) => e);
    const b = p.analyzePdf(pdf, opts).catch((e: Error) => e);
    await p.close();
    expect(await b).toBeInstanceOf(Error);
    await a;
    await expect(p.analyzePdf(pdf, opts)).rejects.toThrow(/fermé/);
  }, 60_000);
});
