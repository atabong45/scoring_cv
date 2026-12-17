// Lecture des archives ZIP (DOCX, ODT) sans dépendance et sans rien écrire sur disque.
//
// Un fichier Office est une archive : on ne lit que les quelques parties utiles, et chacune
// est décompressée avec une taille de sortie bornée. Une « bombe » (quelques Ko qui se
// décompressent en gigaoctets) s'arrête donc à la borne au lieu de saturer la mémoire.

import { inflateRawSync } from "node:zlib";
import { ReadError } from "./errors.js";

export interface ZipEntry {
  name: string;
  method: number;
  encrypted: boolean;
  compressedSize: number;
  size: number;
  localOffset: number;
}

/** Au-delà, l'archive n'est pas un document texte ordinaire. */
const MAX_ENTRIES = 5000;
/** Taille décompressée maximale d'une partie lue (le XML d'un CV dense fait moins de 2 Mo). */
export const MAX_PART_BYTES = 16 * 1024 * 1024;
/** Total décompressé sur toutes les parties lues d'une même archive (en-têtes, styles, contenu…). */
export const MAX_TOTAL_BYTES = 40 * 1024 * 1024;

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

function corrupt(detail: string): ReadError {
  return new ReadError(`Archive illisible : ${detail}`, "corrompu");
}

export class ZipArchive {
  readonly entries = new Map<string, ZipEntry>();
  /** Octets décompressés encore permis pour cette archive. */
  private budget = MAX_TOTAL_BYTES;

  constructor(private readonly buf: Buffer) {
    const eocd = findEocd(buf);
    if (eocd < 0) throw corrupt("fin d'archive introuvable (fichier tronqué ?)");
    const count = buf.readUInt16LE(eocd + 10);
    const cdSize = buf.readUInt32LE(eocd + 12);
    const cdOffset = buf.readUInt32LE(eocd + 16);
    if (count === 0xffff || cdOffset === 0xffffffff) throw corrupt("format ZIP64 non pris en charge pour un CV");
    if (count > MAX_ENTRIES) throw corrupt(`${count} fichiers dans l'archive`);
    if (cdOffset + cdSize > buf.length) throw corrupt("répertoire central hors du fichier");
    let p = cdOffset;
    for (let i = 0; i < count; i++) {
      if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CENTRAL) throw corrupt("répertoire central abîmé");
      const flags = buf.readUInt16LE(p + 8);
      const method = buf.readUInt16LE(p + 10);
      const compressedSize = buf.readUInt32LE(p + 20);
      const size = buf.readUInt32LE(p + 24);
      const nameLen = buf.readUInt16LE(p + 28);
      const extraLen = buf.readUInt16LE(p + 30);
      const commentLen = buf.readUInt16LE(p + 32);
      const localOffset = buf.readUInt32LE(p + 42);
      if (p + 46 + nameLen > buf.length) throw corrupt("nom de fichier hors de l'archive");
      const rawName = buf.subarray(p + 46, p + 46 + nameLen);
      const name = (flags & 0x800 ? rawName.toString("utf8") : rawName.toString("latin1")).replace(/^\/+/, "");
      // Deux parties de même nom : l'archive est ambiguë (deux lecteurs verraient deux documents).
      if (this.entries.has(name)) throw corrupt(`partie « ${name.slice(0, 80)} » présente deux fois`);
      this.entries.set(name, { name, method, encrypted: (flags & 1) === 1, compressedSize, size, localOffset });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** Contenu décompressé d'une partie, ou undefined si elle n'existe pas. */
  read(name: string, limit = MAX_PART_BYTES): Buffer | undefined {
    const e = this.entries.get(name);
    if (!e) return undefined;
    if (e.encrypted) throw new ReadError("Document protégé par mot de passe", "chiffre");
    const p = e.localOffset;
    if (p + 30 > this.buf.length || this.buf.readUInt32LE(p) !== SIG_LOCAL) throw corrupt(`en-tête de « ${name} » abîmé`);
    const start = p + 30 + this.buf.readUInt16LE(p + 26) + this.buf.readUInt16LE(p + 28);
    const end = start + e.compressedSize;
    if (end > this.buf.length) throw corrupt(`« ${name} » dépasse la fin du fichier (fichier tronqué ?)`);
    const data = this.buf.subarray(start, end);
    const cap = Math.min(limit, this.budget);
    let out: Buffer;
    if (e.method === 0) {
      if (data.length > cap) throw tooBig(name, cap === limit ? limit : undefined);
      out = data;
    } else {
      if (e.method !== 8) throw corrupt(`méthode de compression ${e.method} inconnue`);
      if (e.size > cap) throw tooBig(name, cap === limit ? limit : undefined);
      try {
        out = inflateRawSync(data, { maxOutputLength: Math.max(1, cap) });
      } catch (err) {
        if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" || err instanceof RangeError) throw tooBig(name, cap === limit ? limit : undefined);
        throw corrupt(`« ${name} » ne se décompresse pas`);
      }
    }
    this.budget -= out.length;
    return out;
  }

  readText(name: string, limit = MAX_PART_BYTES): string | undefined {
    const b = this.read(name, limit);
    return b === undefined ? undefined : decodeXmlBytes(b);
  }
}

function tooBig(name: string, limit?: number): ReadError {
  const what = limit === undefined ? `L'archive dépasse ${MAX_TOTAL_BYTES / 1024 / 1024} Mo décompressés (en lisant « ${name.slice(0, 80)} »)` : `La partie « ${name.slice(0, 80)} » dépasse ${Math.round(limit / 1024 / 1024)} Mo une fois décompressée`;
  return new ReadError(`${what} : archive piégée ou anormale`, "trop_lourd");
}

function findEocd(buf: Buffer): number {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  return -1;
}

/** Texte d'un XML : UTF-8 par défaut, UTF-16 si la marque d'ordre des octets l'annonce. */
export function decodeXmlBytes(b: Buffer): string {
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString("utf16le");
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    const swapped = Buffer.from(b.subarray(2));
    swapped.swap16();
    return swapped.toString("utf16le");
  }
  const s = b.toString("utf8");
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

export type OfficeKind = "docx" | "odt";

/**
 * Nature d'une archive reçue, sans la décompresser (sauf le petit fichier « mimetype » d'un ODT).
 * Renvoie null pour une autre archive (tableur, présentation, ZIP ordinaire) et undefined si
 * l'archive n'a pas pu être parcourue.
 */
export function detectOfficeKind(data: Uint8Array): OfficeKind | null | undefined {
  let zip: ZipArchive;
  try {
    zip = new ZipArchive(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  } catch {
    return undefined;
  }
  if (zip.has("[Content_Types].xml")) {
    try {
      const types = zip.readText("[Content_Types].xml", 1024 * 1024) ?? "";
      if (/wordprocessingml\.(document|template)\.main\+xml|ms-word\.(document|template)\.macroEnabled/.test(types)) return "docx";
    } catch {
      return undefined;
    }
  }
  if (zip.has("mimetype") && zip.has("content.xml")) {
    try {
      const m = zip.read("mimetype", 200)?.toString("latin1").trim();
      if (m === "application/vnd.oasis.opendocument.text" || m === "application/vnd.oasis.opendocument.text-template") return "odt";
    } catch {
      return undefined;
    }
  }
  return null;
}
