// Réception des CV, lecture et extraction. Le fichier original est gardé sur disque,
// l'analyse (profil masqué) en base. Le format est reconnu au contenu, pas à l'extension.

import { createHash, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import type { Db } from "../db/pool.js";
import { AppError, notFound } from "../errors.js";
import { CV_EXTRACTOR_VERSION } from "../extract/cv.js";
import { toDecimalYear } from "../extract/dates.js";
import { CURRENT_READER_VERSIONS } from "../ingest/layout.js";
import { ReadError } from "../ingest/errors.js";
import { detectOfficeKind } from "../ingest/zip.js";
import type { AnalysisPool } from "../workers/pool.js";
import type { TaskQueue } from "./queue.js";

export type DocFormat = "pdf" | "text" | "docx" | "odt" | "rtf";

export function sniffFormat(buf: Uint8Array, mime?: string, filename?: string): DocFormat {
  const head = Buffer.from(buf.subarray(0, 8));
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  const name = (filename ?? "").toLowerCase();
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const kind = detectOfficeKind(buf);
    if (kind) return kind;
    // Archive qui n'a pas pu être parcourue (tronquée, abîmée) : on se fie au nom du fichier,
    // et la lecture dira précisément ce qui ne va pas.
    if (kind === undefined && /\.(docx|docm|dotx)$/.test(name)) return "docx";
    if (kind === undefined && /\.(odt|ott)$/.test(name)) return "odt";
    throw new AppError(415, "format_inconnu", "Ce fichier ZIP n'est pas un document texte : envoyez un CV en PDF, Word (.docx), OpenDocument (.odt) ou RTF.");
  }
  if (head.subarray(0, 5).toString("latin1") === "{\\rtf") return "rtf";
  if (head[0] === 0xd0 && head[1] === 0xcf) {
    throw new AppError(415, "format_phase_2", "Ancien format Word (.doc) ou fichier protégé par mot de passe : enregistrez le CV en .docx ou en PDF, sans mot de passe.");
  }
  if ((head[0] === 0xff && head[1] === 0xd8) || head.subarray(1, 4).toString("latin1") === "PNG" || /\.(jpe?g|png|tiff?|webp|heic)$/.test(name)) {
    throw new AppError(415, "format_phase_3", "Les images de CV seront lues par OCR en phase 3. Envoyez un PDF contenant du texte.");
  }
  if (mime?.startsWith("text/") || /\.txt$/.test(name)) {
    const text = Buffer.from(buf).toString("utf8");
    if (!text.includes("\uFFFD")) return "text";
  }
  throw new AppError(415, "format_inconnu", "Format non reconnu : envoyez un CV en PDF, Word (.docx), OpenDocument (.odt), RTF ou texte brut.");
}

export interface DocumentView {
  id: string;
  candidateId: string;
  filename: string | null;
  format: DocFormat;
  status: "recu" | "en_cours" | "analyse" | "illisible" | "erreur";
  error: string | null;
  createdAt: string;
  processedAt: string | null;
}

export class DocumentService {
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly queue: TaskQueue,
    private readonly opts: { dataDir: string; maxPages: number; now?: () => Date },
    private readonly pool: AnalysisPool,
  ) {}

  async ingest(clientId: string, input: { data: Uint8Array; filename?: string; mime?: string; candidateRef?: string }): Promise<DocumentView> {
    if (input.data.byteLength === 0) throw new AppError(400, "fichier_vide", "Le fichier est vide.");
    const format = sniffFormat(input.data, input.mime, input.filename);
    const sha = createHash("sha256").update(input.data).digest("hex");
    const dir = path.join(this.opts.dataDir, encodeURIComponent(clientId));
    await mkdir(dir, { recursive: true });
    const storagePath = path.join(dir, `${randomUUID()}.${format === "text" ? "txt" : format}`);
    await writeFile(storagePath, input.data, { mode: 0o600 });

    const cand = input.candidateRef
      ? await this.db.query<{ id: string }>(
          `INSERT INTO candidate (client_id, external_ref) VALUES ($1, $2)
           ON CONFLICT (client_id, external_ref) WHERE external_ref IS NOT NULL DO UPDATE SET external_ref = EXCLUDED.external_ref RETURNING id`,
          [clientId, input.candidateRef],
        )
      : await this.db.query<{ id: string }>("INSERT INTO candidate (client_id) VALUES ($1) RETURNING id", [clientId]);
    const r = await this.db.query<{ id: string }>(
      "INSERT INTO document (client_id, candidate_id, filename, mime, format, size_bytes, sha256, storage_path) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
      [clientId, cand.rows[0]!.id, input.filename?.slice(0, 255) ?? null, input.mime ?? "application/octet-stream", format, input.data.byteLength, sha, storagePath],
    );
    const id = r.rows[0]!.id;
    this.schedule(id);
    return this.get(clientId, id);
  }

  /** Lance l'analyse si elle n'est pas déjà en cours ; renvoie une promesse résolue quand elle est finie. */
  schedule(documentId: string): Promise<void> {
    const existing = this.inFlight.get(documentId);
    if (existing) return existing;
    const p = this.queue.run(() => this.process(documentId)).finally(() => this.inFlight.delete(documentId));
    this.inFlight.set(documentId, p);
    return p;
  }

  async ensureProcessed(clientId: string, documentId: string): Promise<DocumentView> {
    let doc = await this.get(clientId, documentId);
    if (doc.status === "recu" || doc.status === "en_cours") {
      await this.schedule(documentId);
      doc = await this.get(clientId, documentId);
    }
    return doc;
  }

  private async process(documentId: string): Promise<void> {
    const r = await this.db.query("UPDATE document SET status = 'en_cours' WHERE id = $1 AND status IN ('recu','en_cours') RETURNING storage_path, format", [documentId]);
    if (!r.rowCount) return;
    const { storage_path: file, format } = r.rows[0] as { storage_path: string; format: DocFormat };
    try {
      // Même fichier déjà analysé (même client, mêmes versions) : on réutilise l'analyse.
      // Cas fréquent d'un CV renvoyé pour plusieurs offres ; le résultat est identique par construction.
      const reused = await this.db.query(
        `INSERT INTO cv_extraction (document_id, extractor_version, reader_version, profile, masked_text, quality)
         SELECT $1, e.extractor_version, e.reader_version, e.profile, e.masked_text, e.quality
           FROM cv_extraction e
           JOIN document src ON src.id = e.document_id
           JOIN document me ON me.id = $1
          WHERE src.client_id = me.client_id AND src.sha256 = me.sha256 AND src.id <> me.id
            AND e.extractor_version = $2 AND e.reader_version = ANY($3::text[])
            AND (e.profile->>'referenceDate')::float8 > $4
          ORDER BY e.created_at DESC LIMIT 1
         RETURNING quality`,
        [documentId, CV_EXTRACTOR_VERSION, CURRENT_READER_VERSIONS, toDecimalYear(this.now()) - 1 / 12],
      );
      if (reused.rowCount) {
        const unreadable = Boolean((reused.rows[0] as { quality: { unreadable?: boolean } }).quality?.unreadable);
        await this.db.query("UPDATE document SET status = $2, processed_at = now(), error = NULL WHERE id = $1", [documentId, unreadable ? "illisible" : "analyse"]);
        return;
      }
      const data = new Uint8Array(await readFile(file));
      const ref = toDecimalYear(this.now());
      const r = await this.pool.run({ kind: format, data, referenceDate: ref, maxPages: this.opts.maxPages });
      await this.db.query("INSERT INTO cv_extraction (document_id, extractor_version, reader_version, profile, masked_text, quality) VALUES ($1,$2,$3,$4,$5,$6)", [
        documentId,
        CV_EXTRACTOR_VERSION,
        r.readerVersion,
        JSON.stringify(r.profile),
        r.maskedText,
        JSON.stringify(r.quality),
      ]);
      await this.db.query("UPDATE document SET status = $2, processed_at = now(), error = NULL WHERE id = $1", [documentId, r.quality.unreadable ? "illisible" : "analyse"]);
    } catch (e) {
      const msg = e instanceof ReadError ? e.message : "Erreur interne pendant l'analyse du document.";
      await this.db.query("UPDATE document SET status = 'erreur', processed_at = now(), error = $2 WHERE id = $1", [documentId, msg]);
      if (!(e instanceof ReadError)) throw e;
    }
  }

  private now(): Date {
    return this.opts.now?.() ?? new Date();
  }

  async get(clientId: string, id: string): Promise<DocumentView> {
    const r = await this.db.query("SELECT id, candidate_id, filename, format, status, error, created_at, processed_at FROM document WHERE id = $1 AND client_id = $2", [id, clientId]);
    const x = r.rows[0];
    if (!x) throw notFound("Document");
    return { id: x.id, candidateId: x.candidate_id, filename: x.filename, format: x.format, status: x.status, error: x.error, createdAt: x.created_at, processedAt: x.processed_at };
  }

  async latestExtraction(clientId: string, documentId: string) {
    const r = await this.db.query(
      `SELECT e.id, e.profile, e.masked_text, e.extractor_version, e.reader_version, e.created_at
         FROM cv_extraction e JOIN document d ON d.id = e.document_id
        WHERE e.document_id = $1 AND d.client_id = $2 ORDER BY e.created_at DESC LIMIT 1`,
      [documentId, clientId],
    );
    return r.rows[0] as { id: string; profile: import("../domain/types.js").CvProfile; masked_text: string; extractor_version: string; reader_version: string; created_at: string } | undefined;
  }

  /** Effacement d'un candidat : fichiers, analyses et scores. */
  async deleteCandidate(clientId: string, candidateId: string): Promise<void> {
    const docs = await this.db.query<{ storage_path: string }>("SELECT storage_path FROM document WHERE candidate_id = $1 AND client_id = $2", [candidateId, clientId]);
    const r = await this.db.query("DELETE FROM candidate WHERE id = $1 AND client_id = $2", [candidateId, clientId]);
    if (!r.rowCount) throw notFound("Candidat");
    for (const d of docs.rows) await rm(d.storage_path, { force: true });
  }

  /** Relance au démarrage les documents restés en attente. */
  async resumePending(): Promise<number> {
    const r = await this.db.query<{ id: string }>("SELECT id FROM document WHERE status IN ('recu','en_cours') ORDER BY created_at");
    for (const x of r.rows) {
      await this.db.query("UPDATE document SET status = 'recu' WHERE id = $1", [x.id]);
      void this.schedule(x.id).catch(() => undefined);
    }
    return r.rowCount ?? 0;
  }
}
