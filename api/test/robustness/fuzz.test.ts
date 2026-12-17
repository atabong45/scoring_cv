// PDF abîmés au hasard (octets modifiés, coupés, recopiés) : la lecture réussit ou échoue
// proprement avec PdfReadError, jamais avec une autre exception.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { extractCv } from "../../src/extract/cv.js";
import { buildDocumentModel } from "../../src/ingest/layout.js";
import { PdfReadError, readPdf } from "../../src/ingest/pdf.js";
import { makeCv } from "../generator/profiles.js";
import { renderCvPdf } from "../generator/render.js";
import { REF_DATE } from "../helpers.js";

describe("PDF abîmés", () => {
  it("ne lève que PdfReadError", async () => {
    const base = await renderCvPdf(makeCv("logisticien"), { layout: "sidebar" });
    const mutation = fc.record({
      flips: fc.array(fc.record({ at: fc.nat(base.length - 1), byte: fc.nat(255) }), { minLength: 1, maxLength: 40 }),
      cut: fc.option(fc.nat(base.length - 1), { nil: undefined }),
      dup: fc.option(fc.record({ from: fc.nat(base.length - 1), len: fc.nat(4000) }), { nil: undefined }),
    });
    await fc.assert(
      fc.asyncProperty(mutation, async (m) => {
        let data = new Uint8Array(base);
        for (const f of m.flips) data[f.at] = f.byte;
        if (m.dup) data = new Uint8Array([...data, ...data.slice(m.dup.from, m.dup.from + m.dup.len)]);
        if (m.cut !== undefined) data = data.slice(0, m.cut);
        try {
          const doc = buildDocumentModel(await readPdf(data, { maxPages: 10 }));
          const r = extractCv(doc, REF_DATE);
          expect(r.profile.totalExperienceYears).toBeGreaterThanOrEqual(0);
        } catch (e) {
          expect(e, String(e)).toBeInstanceOf(PdfReadError);
        }
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 60) },
    );
  }, 120_000);
});
