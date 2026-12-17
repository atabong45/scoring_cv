// Schéma unique et versionné de l'offre structurée (Zod 4).
// Il sert à valider l'entrée de l'API, la sortie de l'extracteur, et produit le JSON Schema
// (draft 2020-12) publié dans la documentation OpenAPI. La base ajoute ses propres contraintes CHECK.

import { z } from "zod";

export const OFFER_SCHEMA_VERSION = "offer.v1";

export const ExtractionMethodSchema = z.enum(["regle", "dictionnaire", "approche", "ner", "embedding", "humain", "fourni"]);
export const CefrSchema = z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]);
export const SenioritySchema = z.enum(["stage", "junior", "confirme", "senior", "lead", "direction"]);
export const WorkModeSchema = z.enum(["sur_site", "hybride", "teletravail"]);
export const ContractSchema = z.enum(["CDI", "CDD", "stage", "alternance", "freelance", "interim"]);
export const RequirementTypeSchema = z.enum(["competence", "experience", "formation", "langue", "localisation", "autre"]);
export const ImportanceSchema = z.enum(["obligatoire", "souhaitee"]);

export const ProvenanceSchema = z
  .object({
    start: z.int().nonnegative().optional(),
    end: z.int().nonnegative().optional(),
    method: ExtractionMethodSchema,
    confidence: z.number().min(0).max(1),
    extractor: z.string().min(1),
  })
  .refine((p) => p.start === undefined || p.end === undefined || p.start <= p.end, { message: "début après fin" });

export const RequirementSchema = z
  .object({
    key: z.string().min(1).max(80),
    type: RequirementTypeSchema,
    label: z.string().min(1).max(300),
    conceptId: z.string().min(1).optional(),
    /** Concepts qui satisfont aussi l'exigence (« Power BI ou Tableau »). */
    alternatives: z.array(z.string().min(1)).max(10).optional(),
    importance: ImportanceSchema,
    eliminatory: z.boolean().default(false),
    weight: z.number().positive().max(100),
    minYears: z.number().min(0).max(60).optional(),
    cefr: CefrSchema.optional(),
    languageCode: z.string().regex(/^[a-z]{2}$/).optional(),
    eqfLevel: z.int().min(1).max(8).optional(),
    field: z.string().max(200).optional(),
    provenance: ProvenanceSchema,
  })
  .superRefine((r, ctx) => {
    if (r.type === "langue" && (!r.languageCode || !r.cefr)) ctx.addIssue({ code: "custom", message: "une exigence de langue demande un code de langue et un niveau CECRL" });
    if (r.type === "formation" && r.eqfLevel === undefined) ctx.addIssue({ code: "custom", message: "une exigence de formation demande un niveau" });
    if (r.type === "experience" && r.minYears === undefined) ctx.addIssue({ code: "custom", message: "une exigence d'expérience demande un nombre d'années" });
  });

export const StructuredOfferSchema = z
  .object({
    schemaVersion: z.literal(OFFER_SCHEMA_VERSION),
    language: z.enum(["fr", "en", "und"]),
    title: z.object({
      raw: z.string().min(1).max(300),
      escoOccupation: z.string().optional(),
      isco08: z.string().regex(/^\d{4}$/).optional(),
    }),
    seniority: SenioritySchema.optional(),
    experience: z
      .object({ minYears: z.number().min(0).max(60).optional(), maxYears: z.number().min(0).max(60).optional() })
      .refine((e) => e.minYears === undefined || e.maxYears === undefined || e.minYears <= e.maxYears, { message: "minimum supérieur au maximum" })
      .optional(),
    education: z.object({ eqfLevel: z.int().min(1).max(8), field: z.string().max(200).optional() }).optional(),
    location: z
      .object({
        city: z.string().max(120).optional(),
        region: z.string().max(120).optional(),
        country: z.string().regex(/^[A-Z]{2}$/).optional(),
        mode: WorkModeSchema,
        remoteShare: z.int().min(0).max(100).optional(),
      })
      .optional(),
    contract: z.object({ type: ContractSchema, durationMonths: z.int().positive().max(120).optional() }).optional(),
    salary: z
      .object({
        min: z.number().nonnegative().optional(),
        max: z.number().nonnegative().optional(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        period: z.enum(["heure", "jour", "mois", "an"]),
        basis: z.enum(["brut", "net"]).optional(),
      })
      .refine((s) => s.min === undefined || s.max === undefined || s.min <= s.max, { message: "salaire minimum supérieur au maximum" })
      .optional(),
    dates: z
      .object({ published: z.iso.date().optional(), closes: z.iso.date().optional(), starts: z.iso.date().optional() })
      .refine((d) => !d.published || !d.closes || d.closes >= d.published, { message: "clôture avant publication" })
      .optional(),
    requirements: z.array(RequirementSchema).max(200),
    /** Provenance des champs hors exigences, par chemin (title, experience.minYears, location...). */
    provenance: z.record(z.string(), ProvenanceSchema),
  })
  .superRefine((o, ctx) => {
    const keys = new Set<string>();
    for (const r of o.requirements) {
      if (keys.has(r.key)) ctx.addIssue({ code: "custom", message: `clé d'exigence en double : ${r.key}`, path: ["requirements"] });
      keys.add(r.key);
    }
  });

export type StructuredOffer = z.infer<typeof StructuredOfferSchema>;
export type Requirement = z.infer<typeof RequirementSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;

/** Une offre active doit avoir au moins une exigence pour être notée. */
export function scoringIssues(o: StructuredOffer): string[] {
  const issues: string[] = [];
  if (o.requirements.length === 0) issues.push("aucune exigence reconnue : ajoutez-en par PATCH /v1/jobs/:id/requirements");
  return issues;
}

export function offerJsonSchema(): unknown {
  return z.toJSONSchema(StructuredOfferSchema, { target: "draft-2020-12", io: "input", unrepresentable: "any" });
}
