// Tests de bout en bout de l'API avec une vraie base PostgreSQL.
// Lancement : TEST_DATABASE_URL=postgres://user@hôte:port/postgres npm test
// (une base temporaire est créée puis supprimée). Sans cette variable, ces tests sont sautés.
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app.js";
import { migrate } from "../../src/db/migrate.js";
import { createPool, type Db } from "../../src/db/pool.js";
import { OFFERS, makeCv } from "../generator/profiles.js";
import { renderCvDocx, renderCvOdt, renderCvRtf } from "../generator/office.js";
import { renderCvPdf } from "../generator/render.js";
import { writeZip } from "../generator/zipwrite.js";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const KEY_A = "cle-client-a-0123456789";
const KEY_B = "cle-client-b-0123456789";

function multipart(fields: Record<string, string>, file?: { name: string; type: string; data: Uint8Array }) {
  const boundary = "----test" + randomBytes(8).toString("hex");
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  if (file) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
    parts.push(Buffer.from(file.data));
    parts.push(Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

describe.skipIf(!ADMIN_URL)("API (PostgreSQL)", () => {
  let admin: pg.Client;
  let dbName: string;
  let db: Db;
  let app: FastifyInstance;
  let services: Awaited<ReturnType<typeof buildApp>>["services"];
  let dataDir: string;
  const A = { "x-api-key": KEY_A };
  const B = { "x-api-key": KEY_B };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    dbName = "scoring_test_" + randomBytes(4).toString("hex");
    await admin.query(`CREATE DATABASE ${dbName}`);
    const url = new URL(ADMIN_URL!);
    url.pathname = "/" + dbName;
    db = createPool(url.toString());
    await migrate(db, () => {});
    dataDir = await mkdtemp(join(tmpdir(), "scoring-test-"));
    ({ app, services } = await buildApp({
      db,
      apiKeys: new Map([[KEY_A, "clientA"], [KEY_B, "clientB"]]),
      inference: null,
      dataDir,
      maxUploadMb: 5,
      maxPdfPages: 20,
      workers: 2,
      logLevel: "silent",
    }));
  }, 30000);

  afterAll(async () => {
    await app?.close();
    await services?.docQueue.idle();
    await services?.scoreQueue.idle();
    await db?.end();
    if (admin) {
      await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
      await admin.end();
    }
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  let jobId = "";

  it("refuse les appels sans clé", async () => {
    const r = await app.inject({ method: "GET", url: "/v1/scoring-config" });
    expect(r.statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
  });

  it("crée une offre structurée à partir du texte, sans doublon", async () => {
    const r = await app.inject({ method: "POST", url: "/v1/jobs", headers: A, payload: { text: OFFERS.backend_java, externalRef: "DEV-JAVA-01" } });
    expect(r.statusCode).toBe(201);
    const body = r.json();
    jobId = body.id;
    expect(body.currentVersion.status).toBe("proposee");
    expect(body.currentVersion.structured.requirements.length).toBeGreaterThan(8);
    const again = await app.inject({ method: "POST", url: "/v1/jobs", headers: A, payload: { text: OFFERS.backend_java } });
    expect(again.statusCode).toBe(200);
    expect(again.json().id).toBe(jobId);
  });

  it("isole les clients", async () => {
    expect((await app.inject({ method: "GET", url: `/v1/jobs/${jobId}`, headers: B })).statusCode).toBe(404);
  });

  it("corrige les exigences dans une nouvelle version et garde le texte intact", async () => {
    const before = (await app.inject({ method: "GET", url: `/v1/jobs/${jobId}`, headers: A })).json();
    const kafka = before.currentVersion.structured.requirements.find((q: { conceptId?: string }) => q.conceptId === "kafka");
    const r = await app.inject({
      method: "PATCH",
      url: `/v1/jobs/${jobId}/requirements`,
      headers: A,
      payload: { upsert: [{ key: kafka.key, type: "competence", label: kafka.label, conceptId: "kafka", importance: "obligatoire" }], reason: "Kafka indispensable" },
    });
    expect(r.statusCode).toBe(200);
    const after = r.json();
    expect(after.currentVersion.versionNo).toBe(before.currentVersion.versionNo + 1);
    expect(after.currentVersion.status).toBe("revue");
    expect(after.currentVersion.structured.requirements.find((q: { key: string }) => q.key === kafka.key).importance).toBe("obligatoire");
    expect(after.text).toBe(before.text);
    expect(after.textSha256).toBe(before.textSha256);
    const versions = (await app.inject({ method: "GET", url: `/v1/jobs/${jobId}/versions`, headers: A })).json();
    expect(versions.length).toBe(2);
  });

  it("la base refuse de modifier le texte d'une offre", async () => {
    await expect(db.query("UPDATE job_offer_source SET full_text = 'x'")).rejects.toThrow();
  });

  it("note un CV PDF envoyé directement", async () => {
    const pdf = await renderCvPdf(makeCv("backend_java", "fort"), { layout: "sidebar" });
    const mp = multipart({ jobId, candidateRef: "cand-1" }, { name: "cv.pdf", type: "application/pdf", data: pdf });
    const r = await app.inject({ method: "POST", url: "/v1/score", headers: { ...A, ...mp.headers }, payload: mp.payload });
    expect(r.statusCode).toBe(200);
    const m = r.json();
    expect(m.status).toBe("ok");
    expect(m.result.score).toBeGreaterThanOrEqual(85);
    expect(m.result.criteria.length).toBeGreaterThan(3);
    expect(m.result.requirements.some((q: { evidence: unknown[] }) => q.evidence.length > 0)).toBe(true);
    const again = await app.inject({ method: "GET", url: `/v1/matches/${m.id}`, headers: A });
    expect(again.json().result.score).toBe(m.result.score);
  });

  it("note un CV Word, OpenDocument ou RTF comme un PDF", async () => {
    const spec = makeCv("backend_java", "fort");
    const files = [
      { name: "cv.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", data: renderCvDocx(spec, { layout: "table", darkSidebar: true }) },
      // Mauvaise extension et mauvais type annoncé : c'est le contenu qui décide.
      { name: "cv.bin", type: "application/octet-stream", data: renderCvOdt(spec, { layout: "textbox" }) },
      { name: "cv.rtf", type: "application/rtf", data: renderCvRtf(spec) },
    ];
    for (const [i, f] of files.entries()) {
      const mp = multipart({ jobId, candidateRef: `cand-office-${i}` }, f);
      const r = await app.inject({ method: "POST", url: "/v1/score", headers: { ...A, ...mp.headers }, payload: mp.payload });
      expect(r.statusCode, f.name).toBe(200);
      expect(r.json().status, f.name).toBe("ok");
      expect(r.json().result.score, f.name).toBeGreaterThanOrEqual(85);
    }
    const formats = await db.query("SELECT format FROM document WHERE candidate_id IN (SELECT id FROM candidate WHERE external_ref LIKE 'cand-office-%') ORDER BY format");
    expect(formats.rows.map((x: { format: string }) => x.format)).toEqual(["docx", "odt", "rtf"]);
  });

  it("refuse les formats pas encore pris en charge avec un message clair", async () => {
    const cases = [
      { name: "cv.doc", data: new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]), error: "format_phase_2" },
      { name: "cv.png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), error: "format_phase_3" },
      { name: "notes.zip", data: writeZip([{ name: "a.txt", data: "bonjour" }]), error: "format_inconnu" },
    ];
    for (const c of cases) {
      const mp = multipart({ candidateRef: "cand-2" }, { name: c.name, type: "application/octet-stream", data: c.data });
      const r = await app.inject({ method: "POST", url: "/v1/documents", headers: { ...A, ...mp.headers }, payload: mp.payload });
      expect(r.statusCode, c.name).toBe(415);
      expect(r.json().error, c.name).toBe(c.error);
    }
  });

  it("un Word abîmé finit en erreur lisible, sans bloquer le service", async () => {
    const full = renderCvDocx(makeCv("rh"));
    const mp = multipart({ jobId, candidateRef: "cand-broken" }, { name: "cv.docx", type: "application/octet-stream", data: full.slice(0, 2000) });
    const r = await app.inject({ method: "POST", url: "/v1/score", headers: { ...A, ...mp.headers }, payload: mp.payload });
    const m = r.json();
    expect(m.status).toBe("erreur");
    expect(JSON.stringify(m)).toMatch(/illisible|tronqu/i);
  });

  it("classe plusieurs CV pour une offre", async () => {
    const ids: string[] = [];
    for (const [ref, occ] of [["c-back", "backend_java"], ["c-compta", "comptable"], ["c-front", "frontend_react"]] as const) {
      const mp = multipart({ candidateRef: ref }, { name: `${ref}.pdf`, type: "application/pdf", data: await renderCvPdf(makeCv(occ, "fort")) });
      const r = await app.inject({ method: "POST", url: "/v1/documents", headers: { ...A, ...mp.headers }, payload: mp.payload });
      expect(r.statusCode).toBe(202);
      ids.push(r.json().id);
    }
    const run = await app.inject({ method: "POST", url: "/v1/match-runs", headers: A, payload: { jobId, documentIds: ids } });
    expect(run.statusCode).toBe(202);
    const runId = run.json().id;
    let body: { status: string; ranking: { documentId: string; score: number }[] } = { status: "", ranking: [] };
    for (let i = 0; i < 100 && body.status !== "termine"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      body = (await app.inject({ method: "GET", url: `/v1/match-runs/${runId}`, headers: A })).json();
    }
    expect(body.status).toBe("termine");
    expect(body.ranking[0]!.documentId).toBe(ids[0]);
    expect(body.ranking[0]!.score).toBeGreaterThan(body.ranking[1]!.score + 30);
    // Un autre client ne peut pas lancer de classement sur ces documents.
    const other = await app.inject({ method: "POST", url: "/v1/match-runs", headers: B, payload: { jobId, documentIds: ids } });
    expect(other.statusCode).toBe(404);
  });

  it("enregistre un retour d'usage sur une note", async () => {
    const pdf = await renderCvPdf(makeCv("data_analyst", "moyen"));
    const mp = multipart({ jobId, candidateRef: "cand-3" }, { name: "cv.pdf", type: "application/pdf", data: pdf });
    const m = (await app.inject({ method: "POST", url: "/v1/score", headers: { ...A, ...mp.headers }, payload: mp.payload })).json();
    const r = await app.inject({ method: "POST", url: `/v1/matches/${m.id}/feedback`, headers: A, payload: { decision: "ecarte", comment: "profil data, pas back-end" } });
    expect(r.statusCode).toBe(201);
  });
});
