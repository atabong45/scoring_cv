// Offres : texte intégral immuable, versions structurées en ajout seul, corrections rejouables.

import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError, notFound } from "../errors.js";
import { extractOffer, OFFER_EXTRACTOR_VERSION } from "../extract/offer.js";
import { SKILL_BY_ID } from "../knowledge/skills.js";
import { withTx, type Db, type Tx } from "../db/pool.js";
import {
  CefrSchema,
  ContractSchema,
  ImportanceSchema,
  OFFER_SCHEMA_VERSION,
  RequirementTypeSchema,
  SenioritySchema,
  StructuredOfferSchema,
  WorkModeSchema,
  type Requirement,
  type StructuredOffer,
} from "../schemas/offer.js";

export type VersionStatus = "proposee" | "revue" | "validee" | "a_revoir";

/** Exigence telle qu'un client l'envoie : la clé et le poids sont déduits si absents. */
export const RequirementInputSchema = z.object({
  key: z.string().min(1).max(80).optional(),
  type: RequirementTypeSchema,
  label: z.string().min(1).max(300),
  conceptId: z.string().min(1).max(80).optional(),
  alternatives: z.array(z.string().min(1)).max(10).optional(),
  importance: ImportanceSchema,
  eliminatory: z.boolean().optional(),
  weight: z.number().positive().max(100).optional(),
  minYears: z.number().min(0).max(60).optional(),
  cefr: CefrSchema.optional(),
  languageCode: z.string().regex(/^[a-z]{2}$/).optional(),
  eqfLevel: z.int().min(1).max(8).optional(),
  field: z.string().max(200).optional(),
});
export type RequirementInput = z.infer<typeof RequirementInputSchema>;

/** Champs structurés qu'un client peut fournir avec le texte : ils priment sur l'extraction. */
export const ProvidedSchema = z
  .object({
    title: z.object({ raw: z.string().min(1).max(300) }),
    seniority: SenioritySchema,
    experience: z.object({ minYears: z.number().min(0).max(60).optional(), maxYears: z.number().min(0).max(60).optional() }),
    education: z.object({ eqfLevel: z.int().min(1).max(8), field: z.string().max(200).optional() }),
    location: z.object({ city: z.string().max(120).optional(), country: z.string().regex(/^[A-Z]{2}$/).optional(), mode: WorkModeSchema, remoteShare: z.int().min(0).max(100).optional() }),
    contract: z.object({ type: ContractSchema, durationMonths: z.int().positive().max(120).optional() }),
    salary: z.object({ min: z.number().nonnegative().optional(), max: z.number().nonnegative().optional(), currency: z.string().regex(/^[A-Z]{3}$/), period: z.enum(["heure", "jour", "mois", "an"]), basis: z.enum(["brut", "net"]).optional() }),
    requirements: z.array(RequirementInputSchema).max(200),
    /** true : les exigences fournies remplacent toutes celles de l'extracteur. */
    replaceRequirements: z.boolean(),
  })
  .partial()
  .strict();
export type Provided = z.infer<typeof ProvidedSchema>;

export const CreateOfferSchema = z
  .object({
    text: z.string().trim().min(30, "le texte complet de l'offre est obligatoire").max(200000),
    externalRef: z.string().min(1).max(200).optional(),
    structured: ProvidedSchema.optional(),
  })
  .strict();

export const PatchRequirementsSchema = z
  .object({
    upsert: z.array(RequirementInputSchema).max(200).optional(),
    remove: z.array(z.string().min(1)).max(200).optional(),
    reason: z.string().max(1000).optional(),
    author: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((p) => (p.upsert?.length ?? 0) + (p.remove?.length ?? 0) > 0, { message: "rien à modifier" });

type Patch = { kind: "provided"; provided: Provided } | { kind: "requirements"; upsert?: RequirementInput[]; remove?: string[] };

function slug(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 50);
}

export function toRequirement(input: RequirementInput, method: "humain" | "fourni"): Requirement {
  if (input.conceptId && !SKILL_BY_ID.has(input.conceptId)) {
    throw new AppError(400, "concept_inconnu", `Compétence inconnue du référentiel : ${input.conceptId}. Retirez conceptId pour une exigence en texte libre.`);
  }
  const key =
    input.key ??
    (input.type === "competence" && input.conceptId
      ? `competence:${input.conceptId}`
      : input.type === "langue" && input.languageCode
        ? `langue:${input.languageCode}`
        : input.type === "formation" || input.type === "localisation"
          ? input.type
          : input.type === "experience"
            ? "experience:globale"
            : `${input.type}:${slug(input.label)}`);
  const req = {
    key,
    type: input.type,
    label: input.label,
    ...(input.conceptId ? { conceptId: input.conceptId } : {}),
    ...(input.alternatives ? { alternatives: input.alternatives } : {}),
    importance: input.importance,
    eliminatory: input.eliminatory ?? false,
    weight: input.weight ?? (input.importance === "obligatoire" ? 3 : 1),
    ...(input.minYears !== undefined ? { minYears: input.minYears } : {}),
    ...(input.cefr ? { cefr: input.cefr } : {}),
    ...(input.languageCode ? { languageCode: input.languageCode } : {}),
    ...(input.eqfLevel !== undefined ? { eqfLevel: input.eqfLevel } : {}),
    ...(input.field ? { field: input.field } : {}),
    provenance: { method, confidence: 1, extractor: method === "humain" ? "correction" : "api" },
  };
  return req as Requirement;
}

export function applyPatch(offer: StructuredOffer, patch: Patch): StructuredOffer {
  const out: StructuredOffer = structuredClone(offer);
  if (patch.kind === "provided") {
    const p = patch.provided;
    const fields = ["title", "seniority", "experience", "education", "location", "contract", "salary"] as const;
    for (const f of fields) {
      if (p[f] !== undefined) {
        (out as Record<string, unknown>)[f] = p[f];
        out.provenance[f] = { method: "fourni", confidence: 1, extractor: "api" };
      }
    }
    if (p.requirements) {
      const given = p.requirements.map((r) => toRequirement(r, "fourni"));
      if (p.replaceRequirements) out.requirements = given;
      else {
        const byKey = new Map(out.requirements.map((r) => [r.key, r]));
        for (const r of given) byKey.set(r.key, r);
        out.requirements = [...byKey.values()];
      }
    }
  } else {
    const remove = new Set(patch.remove ?? []);
    const byKey = new Map(out.requirements.filter((r) => !remove.has(r.key)).map((r) => [r.key, r]));
    for (const r of patch.upsert ?? []) {
      const req = toRequirement(r, "humain");
      byKey.set(req.key, req);
    }
    out.requirements = [...byKey.values()];
    // Les champs de synthèse suivent les exigences corrigées.
    const exp = out.requirements.find((r) => r.type === "experience");
    if (exp?.minYears !== undefined) out.experience = { ...out.experience, minYears: exp.minYears };
    const edu = out.requirements.find((r) => r.type === "formation");
    if (edu?.eqfLevel) out.education = { eqfLevel: edu.eqfLevel, ...(edu.field ? { field: edu.field } : {}) };
  }
  return out;
}

function validate(offer: StructuredOffer): { offer: StructuredOffer; issues: string[] } {
  const r = StructuredOfferSchema.safeParse(offer);
  if (r.success) return { offer: r.data, issues: [] };
  return { offer, issues: r.error.issues.map((i) => `${i.path.join(".") || "offre"} : ${i.message}`) };
}

async function insertVersion(
  tx: Tx,
  args: { offerId: string; sourceId: string; structured: StructuredOffer; status: VersionStatus; createdBy: "extracteur" | "api" | "humain"; issues: string[] },
): Promise<{ id: string; versionNo: number }> {
  await tx.query("SELECT 1 FROM job_offer WHERE id = $1 FOR UPDATE", [args.offerId]);
  const n = await tx.query<{ n: number }>("SELECT COALESCE(MAX(version_no), 0) + 1 AS n FROM job_offer_version WHERE offer_id = $1", [args.offerId]);
  const versionNo = n.rows[0]!.n;
  const s = args.structured;
  const status: VersionStatus = args.issues.length ? "a_revoir" : args.status;
  const v = await tx.query<{ id: string }>(
    `INSERT INTO job_offer_version (offer_id, source_id, version_no, status, created_by, schema_version, extractor_version, structured, issues,
       title, seniority, min_years, max_years, eqf_level, city, country, work_mode, contract_type, salary_min, salary_max, salary_currency, closes_on)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING id`,
    [
      args.offerId, args.sourceId, versionNo, status, args.createdBy, OFFER_SCHEMA_VERSION, OFFER_EXTRACTOR_VERSION, JSON.stringify(s), JSON.stringify(args.issues),
      s.title.raw.slice(0, 300), s.seniority ?? null, s.experience?.minYears ?? null, s.experience?.maxYears ?? null, s.education?.eqfLevel ?? null,
      s.location?.city ?? null, s.location?.country ?? null, s.location?.mode ?? null, s.contract?.type ?? null,
      s.salary?.min ?? null, s.salary?.max ?? null, s.salary?.currency ?? null, s.dates?.closes ?? null,
    ],
  );
  const versionId = v.rows[0]!.id;
  for (const r of s.requirements) {
    await tx.query(
      `INSERT INTO offer_requirement (version_id, key, type, label, concept_id, alternatives, importance, eliminatory, weight, min_years, cefr, language_code, eqf_level, field, provenance)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [versionId, r.key, r.type, r.label, r.conceptId ?? null, r.alternatives ?? null, r.importance, r.eliminatory, r.weight, r.minYears ?? null, r.cefr ?? null, r.languageCode ?? null, r.eqfLevel ?? null, r.field ?? null, JSON.stringify(r.provenance)],
    );
  }
  await tx.query("UPDATE job_offer SET current_version_id = $2, updated_at = now() WHERE id = $1", [args.offerId, versionId]);
  return { id: versionId, versionNo };
}

export class OfferService {
  constructor(private readonly db: Db) {}

  async create(clientId: string, input: z.infer<typeof CreateOfferSchema>): Promise<{ offer: OfferView; created: boolean }> {
    const text = input.text.normalize("NFC").replace(/\r\n?/g, "\n");
    const sha = createHash("sha256").update(text).digest("hex");
    const existing = await this.db.query<{ offer_id: string }>("SELECT offer_id FROM job_offer_source WHERE client_id = $1 AND sha256 = $2", [clientId, sha]);
    if (existing.rowCount) return { offer: await this.get(clientId, existing.rows[0]!.offer_id), created: false };

    const extraction = extractOffer(text);
    let structured = extraction.offer;
    if (input.structured) structured = applyPatch(structured, { kind: "provided", provided: input.structured });
    const { offer: checked, issues } = validate(structured);

    const id = await withTx(this.db, async (tx) => {
      const o = await tx.query<{ id: string }>("INSERT INTO job_offer (client_id, external_ref) VALUES ($1, $2) RETURNING id", [clientId, input.externalRef ?? null]).catch((e: { code?: string }) => {
        if (e.code === "23505") throw new AppError(409, "reference_existante", "Une offre existe déjà avec cette référence externe.");
        throw e;
      });
      const offerId = o.rows[0]!.id;
      const src = await tx.query<{ id: string }>("INSERT INTO job_offer_source (offer_id, client_id, full_text, sha256, language) VALUES ($1,$2,$3,$4,$5) RETURNING id", [offerId, clientId, text, sha, checked.language]);
      const v = await insertVersion(tx, { offerId, sourceId: src.rows[0]!.id, structured: checked, status: input.structured ? "revue" : "proposee", createdBy: input.structured ? "api" : "extracteur", issues });
      if (input.structured) {
        await tx.query("INSERT INTO offer_correction (offer_id, base_version_id, new_version_id, author, patch, reason) VALUES ($1,$2,$2,'api',$3,'champs fournis à la création')", [offerId, v.id, JSON.stringify({ kind: "provided", provided: input.structured })]);
      }
      return offerId;
    });
    return { offer: await this.get(clientId, id), created: true };
  }

  async get(clientId: string, offerId: string): Promise<OfferView> {
    const r = await this.db.query(
      `SELECT o.id, o.external_ref, o.status, o.created_at, v.id AS version_id, v.version_no, v.status AS version_status, v.created_by, v.structured, v.issues, v.created_at AS version_created_at,
              s.full_text, s.sha256
         FROM job_offer o
         JOIN job_offer_version v ON v.id = o.current_version_id
         JOIN job_offer_source s ON s.id = v.source_id
        WHERE o.id = $1 AND o.client_id = $2`,
      [offerId, clientId],
    );
    const row = r.rows[0];
    if (!row) throw notFound("Offre");
    return {
      id: row.id,
      externalRef: row.external_ref,
      status: row.status,
      createdAt: row.created_at,
      text: row.full_text,
      textSha256: row.sha256,
      currentVersion: { id: row.version_id, versionNo: row.version_no, status: row.version_status, createdBy: row.created_by, createdAt: row.version_created_at, issues: row.issues, structured: row.structured },
    };
  }

  async versions(clientId: string, offerId: string) {
    await this.get(clientId, offerId);
    const r = await this.db.query(
      "SELECT id, version_no, status, created_by, extractor_version, issues, created_at, jsonb_array_length(structured->'requirements') AS requirements FROM job_offer_version WHERE offer_id = $1 ORDER BY version_no DESC",
      [offerId],
    );
    return r.rows.map((x) => ({ id: x.id, versionNo: x.version_no, status: x.status, createdBy: x.created_by, extractorVersion: x.extractor_version, issues: x.issues, requirements: x.requirements, createdAt: x.created_at }));
  }

  async patchRequirements(clientId: string, offerId: string, input: z.infer<typeof PatchRequirementsSchema>): Promise<OfferView> {
    const cur = await this.get(clientId, offerId);
    const patch: Patch = { kind: "requirements", ...(input.upsert ? { upsert: input.upsert } : {}), ...(input.remove ? { remove: input.remove } : {}) };
    const unknown = (input.remove ?? []).filter((k) => !cur.currentVersion.structured.requirements.some((r) => r.key === k));
    if (unknown.length) throw new AppError(400, "exigence_inconnue", `Exigence(s) absente(s) de la version courante : ${unknown.join(", ")}.`);
    const { offer, issues } = validate(applyPatch(cur.currentVersion.structured, patch));
    await withTx(this.db, async (tx) => {
      const src = await tx.query<{ source_id: string }>("SELECT source_id FROM job_offer_version WHERE id = $1", [cur.currentVersion.id]);
      const v = await insertVersion(tx, { offerId, sourceId: src.rows[0]!.source_id, structured: offer, status: "revue", createdBy: "humain", issues });
      await tx.query("INSERT INTO offer_correction (offer_id, base_version_id, new_version_id, author, patch, reason) VALUES ($1,$2,$3,$4,$5,$6)", [offerId, cur.currentVersion.id, v.id, input.author ?? clientId, JSON.stringify(patch), input.reason ?? null]);
    });
    return this.get(clientId, offerId);
  }

  async validateCurrent(clientId: string, offerId: string): Promise<OfferView> {
    const cur = await this.get(clientId, offerId);
    if (cur.currentVersion.issues.length) throw new AppError(409, "version_a_revoir", "La version courante a des erreurs de validation : corrigez-la avant de la valider.", cur.currentVersion.issues);
    await this.db.query("UPDATE job_offer_version SET status = 'validee' WHERE id = $1", [cur.currentVersion.id]);
    return this.get(clientId, offerId);
  }

  /** Nouvelle extraction depuis le texte intégral, puis les corrections sont rejouées dans l'ordre. */
  async reextract(clientId: string, offerId: string): Promise<OfferView> {
    const cur = await this.get(clientId, offerId);
    let structured = extractOffer(cur.text).offer;
    const corr = await this.db.query<{ patch: Patch }>("SELECT patch FROM offer_correction WHERE offer_id = $1 ORDER BY created_at, id", [offerId]);
    for (const c of corr.rows) structured = applyPatch(structured, c.patch);
    const { offer, issues } = validate(structured);
    await withTx(this.db, async (tx) => {
      const src = await tx.query<{ source_id: string }>("SELECT source_id FROM job_offer_version WHERE id = $1", [cur.currentVersion.id]);
      await insertVersion(tx, { offerId, sourceId: src.rows[0]!.source_id, structured: offer, status: corr.rowCount ? "revue" : "proposee", createdBy: "extracteur", issues });
    });
    return this.get(clientId, offerId);
  }

  async versionForScoring(clientId: string, offerId: string): Promise<{ versionId: string; structured: StructuredOffer; text: string }> {
    const v = await this.get(clientId, offerId);
    return { versionId: v.currentVersion.id, structured: v.currentVersion.structured, text: v.text };
  }

  async versionById(clientId: string, versionId: string): Promise<{ versionId: string; structured: StructuredOffer; text: string }> {
    const r = await this.db.query(
      "SELECT v.id, v.structured, s.full_text FROM job_offer_version v JOIN job_offer o ON o.id = v.offer_id JOIN job_offer_source s ON s.id = v.source_id WHERE v.id = $1 AND o.client_id = $2",
      [versionId, clientId],
    );
    if (!r.rowCount) throw notFound("Version d'offre");
    return { versionId: r.rows[0].id, structured: r.rows[0].structured, text: r.rows[0].full_text };
  }
}

export interface OfferView {
  id: string;
  externalRef: string | null;
  status: string;
  createdAt: string;
  text: string;
  textSha256: string;
  currentVersion: { id: string; versionNo: number; status: VersionStatus; createdBy: string; createdAt: string; issues: string[]; structured: StructuredOffer };
}
