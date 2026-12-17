// Rapprochement d'un CV et d'une version d'offre, à l'unité ou par campagne.

import type { Db } from "../db/pool.js";
import { AppError, notFound } from "../errors.js";
import type { InferenceClient } from "../inference/client.js";
import { scoreMatch, type ScoreResult } from "../score/score.js";
import { SCORE_CONFIG, SCORE_CONFIG_VERSION } from "../score/config.js";
import type { DocumentService } from "./documents.js";
import type { OfferService } from "./offers.js";
import type { TaskQueue } from "./queue.js";

export interface MatchView {
  id: string;
  documentId: string;
  candidateId: string;
  offerVersionId: string;
  status: string;
  score: number | null;
  confidence: number | null;
  createdAt: string;
  result: ScoreResult | { error: string };
}

export class MatchingService {
  constructor(
    private readonly db: Db,
    private readonly offers: OfferService,
    private readonly documents: DocumentService,
    /** File propre au calcul des scores (distincte de celle des documents, pour éviter tout blocage). */
    private readonly queue: TaskQueue,
    private readonly inference: InferenceClient | null,
  ) {}

  async scoreOne(clientId: string, offerVersion: { versionId: string; structured: import("../schemas/offer.js").StructuredOffer; text: string }, documentId: string, runId: string | null = null): Promise<MatchView> {
    const doc = await this.documents.ensureProcessed(clientId, documentId);
    let result: ScoreResult | { error: string };
    let status: string;
    let extractionId: string | null = null;
    if (doc.status === "erreur") {
      result = { error: doc.error ?? "Analyse impossible." };
      status = "erreur";
    } else {
      const ex = await this.documents.latestExtraction(clientId, documentId);
      if (!ex) throw new AppError(500, "extraction_absente", "Analyse du CV introuvable.");
      extractionId = ex.id;
      result = await scoreMatch({ offer: offerVersion.structured, offerText: offerVersion.text, cv: ex.profile, cvText: ex.masked_text, semantic: this.inference?.similarity ?? null });
      status = result.status;
    }
    const score = "score" in result ? result.score : null;
    const confidence = "confidence" in result ? result.confidence.value : null;
    const r = await this.db.query<{ id: string }>(
      "INSERT INTO match (client_id, run_id, offer_version_id, document_id, cv_extraction_id, status, score, confidence, config_version, result) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
      [clientId, runId, offerVersion.versionId, documentId, extractionId, status, score, confidence, SCORE_CONFIG_VERSION, JSON.stringify(result)],
    );
    return this.get(clientId, r.rows[0]!.id);
  }

  async get(clientId: string, matchId: string): Promise<MatchView> {
    const r = await this.db.query(
      "SELECT m.id, m.document_id, d.candidate_id, m.offer_version_id, m.status, m.score, m.confidence, m.created_at, m.result FROM match m JOIN document d ON d.id = m.document_id WHERE m.id = $1 AND m.client_id = $2",
      [matchId, clientId],
    );
    const x = r.rows[0];
    if (!x) throw notFound("Résultat");
    return { id: x.id, documentId: x.document_id, candidateId: x.candidate_id, offerVersionId: x.offer_version_id, status: x.status, score: x.score, confidence: x.confidence, createdAt: x.created_at, result: x.result };
  }

  async startRun(clientId: string, offerId: string, documentIds: string[]): Promise<string> {
    const unique = [...new Set(documentIds)];
    const owned = await this.db.query<{ id: string }>("SELECT id FROM document WHERE client_id = $1 AND id = ANY($2::uuid[])", [clientId, unique]);
    if (owned.rowCount !== unique.length) {
      const ok = new Set(owned.rows.map((x) => x.id));
      throw new AppError(404, "introuvable", `Document(s) introuvable(s) : ${unique.filter((d) => !ok.has(d)).join(", ")}.`);
    }
    const version = await this.offers.versionForScoring(clientId, offerId);
    const r = await this.db.query<{ id: string }>("INSERT INTO match_run (client_id, offer_version_id, document_ids, total) VALUES ($1,$2,$3,$4) RETURNING id", [clientId, version.versionId, unique, unique.length]);
    const runId = r.rows[0]!.id;
    void this.execute(clientId, runId, version, unique);
    return runId;
  }

  private async execute(clientId: string, runId: string, version: Awaited<ReturnType<OfferService["versionForScoring"]>>, documentIds: string[]): Promise<void> {
    await this.db.query("UPDATE match_run SET status = 'en_cours' WHERE id = $1", [runId]);
    let failed = false;
    await Promise.all(
      documentIds.map((d) =>
        this.queue
          .run(() => this.scoreOne(clientId, version, d, runId))
          .then(() => this.db.query("UPDATE match_run SET done = done + 1 WHERE id = $1", [runId]))
          .catch(() => {
            failed = true;
          }),
      ),
    );
    await this.db.query("UPDATE match_run SET status = $2, finished_at = now() WHERE id = $1", [runId, failed ? "erreur" : "termine"]);
  }

  async getRun(clientId: string, runId: string, limit = 100) {
    const r = await this.db.query("SELECT id, offer_version_id, status, total, done, created_at, finished_at FROM match_run WHERE id = $1 AND client_id = $2", [runId, clientId]);
    const run = r.rows[0];
    if (!run) throw notFound("Campagne");
    const m = await this.db.query(
      `SELECT m.id, m.document_id, d.candidate_id, c.external_ref AS candidate_ref, m.status, m.score, m.confidence, m.result->>'band' AS band,
              m.result->'strengths' AS strengths, m.result->'gaps' AS gaps, m.result->'eligibility'->'reasons' AS reasons
         FROM match m JOIN document d ON d.id = m.document_id LEFT JOIN candidate c ON c.id = d.candidate_id
        WHERE m.run_id = $1 ORDER BY m.status = 'ok' DESC, round(m.score::numeric / $3) DESC NULLS LAST, (m.result->'tieBreak'->>'value')::float8 DESC NULLS LAST, m.score DESC NULLS LAST, m.created_at, m.id LIMIT $2`,
      [runId, limit, SCORE_CONFIG.rankBandPoints],
    );
    return {
      id: run.id,
      offerVersionId: run.offer_version_id,
      status: run.status,
      total: run.total,
      done: run.done,
      createdAt: run.created_at,
      finishedAt: run.finished_at,
      ranking: m.rows.map((x, i) => ({ rank: i + 1, matchId: x.id, documentId: x.document_id, candidateId: x.candidate_id, candidateRef: x.candidate_ref ?? null, status: x.status, score: x.score, confidence: x.confidence, band: x.band, strengths: x.strengths ?? [], gaps: x.gaps ?? [], eligibilityReasons: x.reasons ?? [] })),
    };
  }

  async feedback(clientId: string, matchId: string, input: { decision: string; rating?: number; comment?: string }) {
    await this.get(clientId, matchId);
    const r = await this.db.query<{ id: string; created_at: string }>("INSERT INTO match_feedback (match_id, client_id, decision, rating, comment) VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at", [
      matchId,
      clientId,
      input.decision,
      input.rating ?? null,
      input.comment ?? null,
    ]);
    return { id: r.rows[0]!.id, matchId, ...input, createdAt: r.rows[0]!.created_at };
  }

  /** Après un redémarrage, les campagnes interrompues sont terminées pour les CV qui n'ont pas encore de résultat. */
  async resumeRuns(): Promise<number> {
    const r = await this.db.query("SELECT id, client_id, offer_version_id, document_ids FROM match_run WHERE status IN ('en_attente','en_cours')");
    for (const run of r.rows) {
      const done = await this.db.query<{ document_id: string }>("SELECT document_id FROM match WHERE run_id = $1", [run.id]);
      const have = new Set(done.rows.map((x) => x.document_id));
      const version = await this.offers.versionById(run.client_id, run.offer_version_id);
      void this.execute(run.client_id, run.id, version, (run.document_ids as string[]).filter((d) => !have.has(d)));
    }
    return r.rowCount ?? 0;
  }
}
