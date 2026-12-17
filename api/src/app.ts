// Application Fastify : routes de l'API v1, authentification par clé, gestion des erreurs.

import { timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import { z, ZodError } from "zod";
import type { Db } from "./db/pool.js";
import { AppError } from "./errors.js";
import type { InferenceClient } from "./inference/client.js";
import { SKILLS } from "./knowledge/skills.js";
import { fold } from "./extract/text.js";
import { offerJsonSchema } from "./schemas/offer.js";
import { DocumentService } from "./services/documents.js";
import { MatchingService } from "./services/matching.js";
import { CreateOfferSchema, OfferService, PatchRequirementsSchema } from "./services/offers.js";
import { TaskQueue } from "./services/queue.js";
import { AnalysisPool } from "./workers/pool.js";
import { SCORE_CONFIG } from "./score/config.js";
import { buildOpenApi } from "./openapi.js";

export interface AppDeps {
  db: Db;
  apiKeys: Map<string, string>;
  inference: InferenceClient | null;
  dataDir: string;
  maxUploadMb: number;
  maxPdfPages: number;
  workers: number;
  /** Pool d'analyse des CV ; créé ici si absent. */
  pool?: AnalysisPool;
  analysisTimeoutMs?: number;
  analysisMemoryMb?: number;
  logLevel?: string;
  now?: () => Date;
}

declare module "fastify" {
  interface FastifyRequest {
    clientId: string;
  }
}

const Uuid = z.object({ id: z.uuid() });

function clientFor(keys: Map<string, string>, given: string | undefined): string | null {
  if (!given) return null;
  const g = Buffer.from(given);
  let found: string | null = null;
  for (const [k, client] of keys) {
    const b = Buffer.from(k);
    if (b.length === g.length && timingSafeEqual(b, g)) found = client;
  }
  return found;
}

export async function buildApp(deps: AppDeps): Promise<{ app: FastifyInstance; services: { offers: OfferService; documents: DocumentService; matching: MatchingService; docQueue: TaskQueue; scoreQueue: TaskQueue; pool: AnalysisPool } }> {
  const app = Fastify({
    logger: deps.logLevel === "silent" ? false : { level: deps.logLevel ?? "info", redact: ["req.headers['x-api-key']", "req.headers.authorization"] },
    bodyLimit: 2 * 1024 * 1024,
  });
  await app.register(multipart, { limits: { fileSize: deps.maxUploadMb * 1024 * 1024, files: 1, fields: 10 } });

  const docQueue = new TaskQueue(deps.workers);
  const scoreQueue = new TaskQueue(deps.workers);
  const offers = new OfferService(deps.db);
  const pool = deps.pool ?? new AnalysisPool({ size: deps.workers, timeoutMs: deps.analysisTimeoutMs ?? 30_000, maxMemoryMb: deps.analysisMemoryMb ?? 512 });
  const documents = new DocumentService(deps.db, docQueue, { dataDir: deps.dataDir, maxPages: deps.maxPdfPages, ...(deps.now ? { now: deps.now } : {}) }, pool);
  const matching = new MatchingService(deps.db, offers, documents, scoreQueue, deps.inference);

  app.decorateRequest("clientId", "");
  app.addHook("onRequest", async (req) => {
    if (!req.url.startsWith("/v1/") || req.url.startsWith("/v1/openapi.json")) return;
    const header = req.headers["x-api-key"];
    const client = clientFor(deps.apiKeys, Array.isArray(header) ? header[0] : header);
    if (!client) throw new AppError(401, "cle_invalide", "Clé d'API absente ou invalide (en-tête X-API-Key).");
    req.clientId = client;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: "requete_invalide", message: "La requête ne respecte pas le format attendu.", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    }
    if (err instanceof AppError) return reply.status(err.status).send({ error: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) });
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.code === "FST_REQ_FILE_TOO_LARGE") return reply.status(413).send({ error: "fichier_trop_gros", message: `Fichier trop volumineux (maximum ${deps.maxUploadMb} Mo).` });
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: "requete_invalide", message: e.message });
    req.log.error(err);
    return reply.status(500).send({ error: "erreur_interne", message: "Erreur interne." });
  });

  // ---------- Santé et documentation ----------
  app.get("/health", async () => {
    const db = await deps.db.query("SELECT 1").then(() => "ok").catch(() => "indisponible");
    const inf = deps.inference ? await deps.inference.health() : null;
    return { status: db === "ok" ? "ok" : "degrade", database: db, inference: inf ? { status: "ok", embedding: inf.embedding.model, fallbacks: inf.fallbacks } : { status: deps.inference ? "indisponible" : "non_configure" }, scoreConfig: SCORE_CONFIG.version, analysis: { workers: pool.size, pending: pool.pending, ...pool.stats } };
  });
  app.get("/v1/openapi.json", async () => buildOpenApi());
  app.get("/v1/schemas/offer.json", async () => offerJsonSchema());
  app.get("/v1/scoring-config", async () => SCORE_CONFIG);

  // ---------- Référentiel ----------
  app.get("/v1/skills", async (req) => {
    const { q, limit } = z.object({ q: z.string().max(100).optional(), limit: z.coerce.number().int().min(1).max(500).default(50) }).parse(req.query);
    const f = q ? fold(q) : "";
    return SKILLS.filter((s) => !f || s.id.includes(f) || fold(s.fr).includes(f) || fold(s.en).includes(f) || s.aliases.some((a) => a.includes(f)))
      .slice(0, limit)
      .map((s) => ({ id: s.id, fr: s.fr, en: s.en, category: s.category, parent: s.parent ?? null, implies: s.implies ?? [], related: s.related ?? [] }));
  });

  // ---------- Offres ----------
  app.post("/v1/jobs", async (req, reply) => {
    const body = CreateOfferSchema.parse(req.body);
    const { offer, created } = await offers.create(req.clientId, body);
    return reply.status(created ? 201 : 200).send(offer);
  });
  app.get("/v1/jobs/:id", async (req) => offers.get(req.clientId, Uuid.parse(req.params).id));
  app.get("/v1/jobs/:id/versions", async (req) => offers.versions(req.clientId, Uuid.parse(req.params).id));
  app.patch("/v1/jobs/:id/requirements", async (req) => offers.patchRequirements(req.clientId, Uuid.parse(req.params).id, PatchRequirementsSchema.parse(req.body)));
  app.post("/v1/jobs/:id/validate", async (req) => offers.validateCurrent(req.clientId, Uuid.parse(req.params).id));
  app.post("/v1/jobs/:id/reextract", async (req) => offers.reextract(req.clientId, Uuid.parse(req.params).id));

  // ---------- Documents ----------
  async function readUpload(req: FastifyRequest): Promise<{ data: Uint8Array; filename?: string; mime?: string; fields: Record<string, string> }> {
    if (!req.isMultipart()) throw new AppError(415, "multipart_attendu", "Envoyez le CV en multipart/form-data, champ « file ».");
    const fields: Record<string, string> = {};
    let file: { data: Uint8Array; filename?: string; mime?: string } | null = null;
    for await (const part of req.parts()) {
      if (part.type === "file") {
        if (part.fieldname !== "file") throw new AppError(400, "champ_inconnu", "Le fichier doit être envoyé dans le champ « file ».");
        file = { data: new Uint8Array(await part.toBuffer()), filename: part.filename, mime: part.mimetype };
      } else if (typeof part.value === "string") fields[part.fieldname] = part.value;
    }
    if (!file) throw new AppError(400, "fichier_absent", "Aucun fichier reçu (champ « file »).");
    return { ...file, fields };
  }

  app.post("/v1/documents", async (req, reply) => {
    const up = await readUpload(req);
    const { candidateRef } = z.object({ candidateRef: z.string().min(1).max(200).optional() }).parse(up.fields);
    const doc = await documents.ingest(req.clientId, { data: up.data, ...(up.filename ? { filename: up.filename } : {}), ...(up.mime ? { mime: up.mime } : {}), ...(candidateRef ? { candidateRef } : {}) });
    return reply.status(202).send(doc);
  });
  app.get("/v1/documents/:id", async (req) => {
    const { id } = Uuid.parse(req.params);
    const doc = await documents.get(req.clientId, id);
    const ex = await documents.latestExtraction(req.clientId, id);
    return { ...doc, extraction: ex ? { id: ex.id, extractorVersion: ex.extractor_version, readerVersion: ex.reader_version, createdAt: ex.created_at, profile: ex.profile } : null };
  });

  // ---------- Score ----------
  app.post("/v1/score", async (req) => {
    if (req.isMultipart()) {
      const up = await readUpload(req);
      const { jobId, candidateRef } = z.object({ jobId: z.uuid(), candidateRef: z.string().min(1).max(200).optional() }).parse(up.fields);
      const version = await offers.versionForScoring(req.clientId, jobId);
      const doc = await documents.ingest(req.clientId, { data: up.data, ...(up.filename ? { filename: up.filename } : {}), ...(up.mime ? { mime: up.mime } : {}), ...(candidateRef ? { candidateRef } : {}) });
      return matching.scoreOne(req.clientId, version, doc.id);
    }
    const { jobId, documentId } = z.object({ jobId: z.uuid(), documentId: z.uuid() }).strict().parse(req.body);
    const version = await offers.versionForScoring(req.clientId, jobId);
    return matching.scoreOne(req.clientId, version, documentId);
  });
  app.post("/v1/match-runs", async (req, reply) => {
    const { jobId, documentIds } = z.object({ jobId: z.uuid(), documentIds: z.array(z.uuid()).min(1).max(2000) }).strict().parse(req.body);
    const id = await matching.startRun(req.clientId, jobId, documentIds);
    return reply.status(202).send({ id, status: "en_attente", total: new Set(documentIds).size });
  });
  app.get("/v1/match-runs/:id", async (req) => {
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(2000).default(100) }).parse(req.query);
    return matching.getRun(req.clientId, Uuid.parse(req.params).id, limit);
  });
  app.get("/v1/matches/:id", async (req) => matching.get(req.clientId, Uuid.parse(req.params).id));
  app.post("/v1/matches/:id/feedback", async (req, reply) => {
    const body = z
      .object({ decision: z.enum(["retenu", "ecarte", "entretien", "embauche", "autre"]), rating: z.int().min(1).max(5).optional(), comment: z.string().max(2000).optional() })
      .strict()
      .parse(req.body);
    return reply.status(201).send(await matching.feedback(req.clientId, Uuid.parse(req.params).id, body));
  });

  // ---------- Effacement ----------
  app.delete("/v1/candidates/:id", async (req, reply) => {
    await documents.deleteCandidate(req.clientId, Uuid.parse(req.params).id);
    return reply.status(204).send();
  });

  app.addHook("onClose", async () => {
    // Les analyses et scores en cours se terminent avant l'arrêt des workers.
    await docQueue.idle();
    await scoreQueue.idle();
    if (!deps.pool) await pool.close();
  });
  return { app, services: { offers, documents, matching, docQueue, scoreQueue, pool } };
}
