// Fichiers Word, OpenDocument et RTF piégés ou abîmés : la lecture échoue vite et proprement
// (ReadError avec un code clair), sans saturer la mémoire ni le processeur.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { extractCv } from "../../src/extract/cv.js";
import { readDocx } from "../../src/ingest/docx.js";
import { ReadError } from "../../src/ingest/errors.js";
import { documentFromFlow } from "../../src/ingest/layout.js";
import { readOdt } from "../../src/ingest/odt.js";
import { readRtf } from "../../src/ingest/rtf.js";
import { parseXml } from "../../src/ingest/xml.js";
import { ZipArchive, detectOfficeKind } from "../../src/ingest/zip.js";
import { renderCvDocx, renderCvOdt, renderCvRtf } from "../generator/office.js";
import { makeCv } from "../generator/profiles.js";
import { writeZip, type ZipInput } from "../generator/zipwrite.js";
import { REF_DATE } from "../helpers.js";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const CT = `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

function docx(documentXml: string | Uint8Array, extra: ZipInput[] = [], opts: Partial<ZipInput> = {}): Uint8Array {
  return writeZip([{ name: "[Content_Types].xml", data: CT }, { name: "word/document.xml", data: documentXml, ...opts }, ...extra]);
}
const body = (inner: string) => `<?xml version="1.0"?><w:document ${W}><w:body>${inner}</w:body></w:document>`;

/** Lance f, vérifie qu'elle lève ReadError avec le code attendu, et renvoie la durée en ms. */
function expectReadError(f: () => unknown, code: ReadError["code"]): number {
  const t0 = performance.now();
  let err: unknown;
  try {
    f();
  } catch (e) {
    err = e;
  }
  const ms = performance.now() - t0;
  expect(err, "aucune erreur levée").toBeInstanceOf(ReadError);
  expect((err as ReadError).code, String(err)).toBe(code);
  return ms;
}

describe("archives piégées", () => {
  it("bombe ZIP : 100 Mo de zéros compressés en ~100 Ko s'arrêtent à la borne", () => {
    const zeros = new Uint8Array(100 * 1024 * 1024);
    const ms = expectReadError(() => readDocx(docx(zeros)), "trop_lourd");
    expect(ms).toBeLessThan(2000);
  });

  it("taille annoncée mensongère (petite) : la décompression reste bornée", () => {
    const big = body(`<w:p><w:r><w:t>${"x".repeat(20 * 1024 * 1024)}</w:t></w:r></w:p>`);
    expectReadError(() => readDocx(docx(big, [], { fakeSize: 100 })), "trop_lourd");
  });

  it("plusieurs parties grosses mais sous la borne : le total est borné aussi", () => {
    const header = (i: number) => `<?xml version="1.0"?><w:hdr ${W}><w:p><w:r><w:t>${String(i).repeat(15 * 1024 * 1024)}</w:t></w:r></w:p></w:hdr>`;
    const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1, 2, 3, 4]
      .map((i) => `<Relationship Id="h${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header${i}.xml"/>`)
      .join("")}</Relationships>`;
    const extra: ZipInput[] = [{ name: "word/_rels/document.xml.rels", data: rels }, ...[1, 2, 3, 4].map((i) => ({ name: `word/header${i}.xml`, data: header(i) }))];
    // Chaque en-tête est limité à 4 Mo.
    expectReadError(() => readDocx(docx(body("<w:p/>"), extra)), "trop_lourd");
    // Et au-delà de 40 Mo décompressés au total, l'archive est refusée même si chaque partie passe.
    const zip = new ZipArchive(Buffer.from(writeZip([1, 2, 3].map((i) => ({ name: `p${i}`, data: new Uint8Array(15 * 1024 * 1024) })))));
    zip.read("p1");
    zip.read("p2");
    expectReadError(() => zip.read("p3"), "trop_lourd");
  });

  it("document protégé par mot de passe (drapeau de chiffrement)", () => {
    expectReadError(() => readDocx(docx(body("<w:p/>"), [], { encrypted: true })), "chiffre");
  });

  it("archive tronquée", () => {
    const full = renderCvDocx(makeCv("rh"));
    expectReadError(() => readDocx(full.slice(0, Math.floor(full.length / 2))), "corrompu");
  });

  it("deux parties de même nom (document ambigu)", () => {
    const z = writeZip([
      { name: "[Content_Types].xml", data: CT },
      { name: "word/document.xml", data: body("<w:p><w:r><w:t>Un</w:t></w:r></w:p>") },
      { name: "word/document.xml", data: body("<w:p><w:r><w:t>Deux</w:t></w:r></w:p>") },
    ]);
    expectReadError(() => readDocx(z), "corrompu");
  });

  it("archive qui n'est pas un document texte (tableur) : reconnue comme telle", () => {
    const xlsx = writeZip([
      { name: "[Content_Types].xml", data: CT.replace("wordprocessingml.document.main", "spreadsheetml.sheet.main").replace("/word/document.xml", "/xl/workbook.xml") },
      { name: "xl/workbook.xml", data: "<workbook/>" },
    ]);
    expect(detectOfficeKind(xlsx)).toBeNull();
    expect(detectOfficeKind(renderCvDocx(makeCv("rh")))).toBe("docx");
    expect(detectOfficeKind(renderCvOdt(makeCv("rh")))).toBe("odt");
    expect(detectOfficeKind(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toBeUndefined();
  });
});

describe("XML piégé", () => {
  it("DTD et entités en cascade (« billion laughs ») refusées d'emblée", () => {
    const lol = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">]><w:document ${W}><w:body><w:p><w:r><w:t>&lol2;</w:t></w:r></w:p></w:body></w:document>`;
    const ms = expectReadError(() => readDocx(docx(lol)), "corrompu");
    expect(ms).toBeLessThan(200);
  });

  it("entité externe (XXE) refusée", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]><w:document ${W}><w:body><w:p><w:r><w:t>&x;</w:t></w:r></w:p></w:body></w:document>`;
    expectReadError(() => readDocx(docx(xxe)), "corrompu");
  });

  it("entité inconnue laissée telle quelle, jamais résolue", () => {
    const n = parseXml("<a>&x; &amp; &#65; &#x42;</a>");
    expect(n.c.join("")).toBe("&x; & A B");
  });

  it("imbrication très profonde : refus rapide, sans débordement de pile", () => {
    const deep = body(`${"<w:sdt><w:sdtContent>".repeat(50_000)}${"</w:sdtContent></w:sdt>".repeat(50_000)}`);
    const ms = expectReadError(() => readDocx(docx(deep)), "corrompu");
    expect(ms).toBeLessThan(1000);
  });

  it("des centaines de milliers d'éléments vides : refus rapide", () => {
    const many = body("<w:p/>".repeat(800_000));
    const ms = expectReadError(() => readDocx(docx(many)), "corrompu");
    expect(ms).toBeLessThan(3000);
  });

  it("balises mal fermées", () => {
    expectReadError(() => readDocx(docx(body("<w:p><w:r><w:t>x</w:r></w:p>"))), "corrompu");
  });

  it("ODT sans contenu ou de type tableur", () => {
    expectReadError(() => readOdt(writeZip([{ name: "mimetype", data: "application/vnd.oasis.opendocument.text", store: true }])), "corrompu");
    const sheet = writeZip([
      { name: "mimetype", data: "application/vnd.oasis.opendocument.spreadsheet", store: true },
      { name: "content.xml", data: '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"><office:body><office:spreadsheet/></office:body></office:document-content>' },
    ]);
    expect(detectOfficeKind(sheet)).toBeNull();
    expectReadError(() => readOdt(sheet), "corrompu");
  });
});

describe("RTF piégé", () => {
  it("groupes imbriqués à l'infini : refus rapide", () => {
    const rtf = Buffer.from(`{\\rtf1 ${"{".repeat(100_000)}x${"}".repeat(100_000)}}`, "latin1");
    const ms = expectReadError(() => readRtf(rtf), "corrompu");
    expect(ms).toBeLessThan(500);
  });

  it("données binaires annoncées plus longues que le fichier", () => {
    const rtf = Buffer.from("{\\rtf1 Bonjour \\bin999999999 abc} fin", "latin1");
    const flow = readRtf(rtf);
    expect(flow.paragraphs.map((p) => p.text).join(" ")).toContain("Bonjour");
  });

  it("caractères Unicode, pages de code et groupes ignorés", () => {
    const rtf = Buffer.from("{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}{\\*\\unknown secret}\\pard Ing\\'e9nieur \\u8364?uro {\\v cach\\'e9}\\par}", "latin1");
    const flow = readRtf(rtf);
    expect(flow.paragraphs.map((p) => p.text)).toEqual(["Ingénieur €uro"]);
    expect(flow.hidden.map((h) => h.text)).toEqual(["caché"]);
  });

  it("fichier sans en-tête RTF", () => {
    expectReadError(() => readRtf(Buffer.from("Bonjour {\\b gras}", "latin1")), "corrompu");
  });

  it("texte énorme : coupé à la borne sans ralentir", () => {
    const rtf = Buffer.from(`{\\rtf1 ${"Java Spring Boot \\par ".repeat(200_000)}}`, "latin1");
    const t0 = performance.now();
    const doc = documentFromFlow(readRtf(rtf));
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(doc.text.length).toBeLessThanOrEqual(400_000);
  });
});

describe("fichiers abîmés au hasard", () => {
  const cases = [
    ["docx", () => renderCvDocx(makeCv("logisticien"), { layout: "textbox" }), readDocx],
    ["odt", () => renderCvOdt(makeCv("commercial"), { layout: "table" }), readOdt],
    ["rtf", () => renderCvRtf(makeCv("comptable"), { hiddenText: "SAP" }), readRtf],
  ] as const;
  it.each(cases)("%s : lecture réussie ou ReadError, jamais autre chose", (_fmt, make, read) => {
    const base = make();
    const mutation = fc.record({
      flips: fc.array(fc.record({ at: fc.nat(base.length - 1), byte: fc.nat(255) }), { minLength: 1, maxLength: 30 }),
      cut: fc.option(fc.nat(base.length - 1), { nil: undefined }),
    });
    fc.assert(
      fc.property(mutation, (m) => {
        let data = new Uint8Array(base);
        for (const f of m.flips) data[f.at] = f.byte;
        if (m.cut !== undefined) data = data.slice(0, m.cut);
        try {
          const doc = documentFromFlow(read(data));
          const r = extractCv(doc, REF_DATE);
          expect(r.profile.totalExperienceYears).toBeGreaterThanOrEqual(0);
        } catch (e) {
          expect(e, String(e)).toBeInstanceOf(ReadError);
        }
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 150) },
    );
  }, 120_000);

  // Les octets abîmés tombent surtout dans les données compressées : on abîme aussi le XML
  // lui-même avant de le recompresser, pour atteindre l'analyseur XML et les lecteurs.
  it.each([
    ["docx", () => renderCvDocx(makeCv("rh"), { layout: "table", revisions: "x", contactInHeader: true }), "word/document.xml", readDocx],
    ["odt", () => renderCvOdt(makeCv("data_analyst"), { layout: "textbox" }), "content.xml", readOdt],
  ] as const)("%s : XML abîmé à l'intérieur de l'archive", (_fmt, make, part, read) => {
    const zip = new ZipArchive(Buffer.from(make()));
    const names = [...zip.entries.keys()];
    const parts = names.map((name) => ({ name, data: zip.read(name)!, store: name === "mimetype" }));
    const xml = parts.find((p) => p.name === part)!.data;
    const chars = fc.constantFrom(..."<>/&;\"'=:# x\u0000é".split(""));
    const mutation = fc.array(fc.record({ at: fc.nat(xml.length - 1), ch: chars, del: fc.nat(20) }), { minLength: 1, maxLength: 12 });
    fc.assert(
      fc.property(mutation, (muts) => {
        let text = xml.toString("utf8");
        for (const m of muts) text = text.slice(0, m.at) + m.ch + text.slice(m.at + m.del);
        const data = writeZip(parts.map((p) => (p.name === part ? { ...p, data: text } : p)));
        try {
          const doc = documentFromFlow(read(data));
          extractCv(doc, REF_DATE);
        } catch (e) {
          expect(e, String(e)).toBeInstanceOf(ReadError);
        }
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 150) },
    );
  }, 120_000);
});
