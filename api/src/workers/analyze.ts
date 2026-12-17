// Analyse complète d'un document (lecture, mise en page, extraction), sans état.
// Appelée dans un worker par le pool, ou directement quand le pool est désactivé.

import type { CvProfile, ReadingQuality } from "../domain/types.js";
import { extractCv } from "../extract/cv.js";
import { buildDocumentModel, documentFromText } from "../ingest/layout.js";
import { readPdf } from "../ingest/pdf.js";

export interface AnalyzeRequest {
  kind: "pdf" | "text";
  data: Uint8Array;
  referenceDate: number;
  maxPages: number;
}

export interface AnalyzeResult {
  profile: CvProfile;
  maskedText: string;
  quality: ReadingQuality;
  readerVersion: string;
  /** Durée de chaque étape, en millisecondes. */
  timings: { read: number; layout: number; extract: number };
}

export async function analyzeDocument(req: AnalyzeRequest): Promise<AnalyzeResult> {
  const t0 = performance.now();
  let model;
  let t1: number;
  if (req.kind === "pdf") {
    const raw = await readPdf(req.data, { maxPages: req.maxPages });
    t1 = performance.now();
    model = buildDocumentModel(raw);
  } else {
    t1 = performance.now();
    model = documentFromText(Buffer.from(req.data).toString("utf8"));
  }
  const t2 = performance.now();
  const { profile, maskedText } = extractCv(model, req.referenceDate);
  const t3 = performance.now();
  return {
    profile,
    maskedText,
    quality: model.quality,
    readerVersion: model.readerVersion,
    timings: { read: t1 - t0, layout: t2 - t1, extract: t3 - t2 },
  };
}
