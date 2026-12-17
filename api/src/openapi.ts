// Description OpenAPI 3.1 de l'API (résumée ; le schéma complet de l'offre est sous /v1/schemas/offer.json).

import { offerJsonSchema } from "./schemas/offer.js";

const err = { description: "Erreur", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
const json = (description: string) => ({ description, content: { "application/json": { schema: { type: "object" } } } });
const id = [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }];

export function buildOpenApi() {
  return {
    openapi: "3.1.0",
    info: { title: "Scoring CV / offre", version: "1.0.0", description: "Note un CV face à une offre, sur 100, avec le détail par critère et les passages du CV qui la justifient. Aucun modèle génératif." },
    components: {
      securitySchemes: { apiKey: { type: "apiKey", in: "header", name: "X-API-Key" } },
      schemas: {
        Error: { type: "object", properties: { error: { type: "string" }, message: { type: "string" }, details: {} }, required: ["error", "message"] },
        StructuredOffer: offerJsonSchema(),
      },
    },
    security: [{ apiKey: [] }],
    paths: {
      "/health": { get: { summary: "État du service", security: [], responses: { 200: json("État") } } },
      "/v1/skills": { get: { summary: "Chercher dans le référentiel de compétences", parameters: [{ name: "q", in: "query", schema: { type: "string" } }], responses: { 200: json("Concepts") } } },
      "/v1/jobs": {
        post: {
          summary: "Créer une offre à partir de son texte complet (champs structurés facultatifs)",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["text"], properties: { text: { type: "string", minLength: 30 }, externalRef: { type: "string" }, structured: { type: "object" } } } } } },
          responses: { 201: json("Offre créée"), 200: json("Même texte déjà reçu : offre existante"), 400: err, 409: err },
        },
      },
      "/v1/jobs/{id}": { get: { summary: "Offre, texte complet et version courante", parameters: id, responses: { 200: json("Offre"), 404: err } } },
      "/v1/jobs/{id}/versions": { get: { summary: "Historique des versions structurées", parameters: id, responses: { 200: json("Versions") } } },
      "/v1/jobs/{id}/requirements": { patch: { summary: "Corriger les exigences (nouvelle version)", parameters: id, responses: { 200: json("Offre corrigée"), 400: err } } },
      "/v1/jobs/{id}/validate": { post: { summary: "Valider la version courante", parameters: id, responses: { 200: json("Offre"), 409: err } } },
      "/v1/jobs/{id}/reextract": { post: { summary: "Réextraire depuis le texte et rejouer les corrections", parameters: id, responses: { 200: json("Offre") } } },
      "/v1/documents": {
        post: {
          summary: "Déposer un CV (PDF), analysé en arrière-plan",
          requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", required: ["file"], properties: { file: { type: "string", format: "binary" }, candidateRef: { type: "string" } } } } } },
          responses: { 202: json("Document reçu"), 413: err, 415: err },
        },
      },
      "/v1/documents/{id}": { get: { summary: "État du document et profil extrait (masqué)", parameters: id, responses: { 200: json("Document") } } },
      "/v1/score": {
        post: {
          summary: "Noter un CV face à une offre (synchrone)",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: { type: "object", required: ["jobId", "documentId"], properties: { jobId: { type: "string", format: "uuid" }, documentId: { type: "string", format: "uuid" } } } },
              "multipart/form-data": { schema: { type: "object", required: ["file", "jobId"], properties: { file: { type: "string", format: "binary" }, jobId: { type: "string", format: "uuid" } } } },
            },
          },
          responses: { 200: json("Résultat détaillé") },
        },
      },
      "/v1/match-runs": { post: { summary: "Classer plusieurs CV pour une offre (asynchrone)", responses: { 202: json("Campagne lancée") } } },
      "/v1/match-runs/{id}": { get: { summary: "Avancement et classement", parameters: id, responses: { 200: json("Campagne") } } },
      "/v1/matches/{id}": { get: { summary: "Résultat détaillé", parameters: id, responses: { 200: json("Résultat") } } },
      "/v1/matches/{id}/feedback": { post: { summary: "Retour du recruteur sur un résultat", parameters: id, responses: { 201: json("Retour enregistré") } } },
      "/v1/candidates/{id}": { delete: { summary: "Effacer un candidat, ses fichiers et ses résultats", parameters: id, responses: { 204: { description: "Effacé" } } } },
    },
  };
}
