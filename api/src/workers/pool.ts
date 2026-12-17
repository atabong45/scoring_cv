// Pool de workers pour l'analyse des CV.
//
// Pourquoi : la lecture d'un PDF et l'extraction sont du calcul pur. Dans le fil principal,
// un gros CV bloque toute l'API, et un PDF piégé (boucle infinie, explosion mémoire) peut la
// faire tomber. Ici chaque analyse tourne dans un worker borné en temps et en mémoire ;
// un worker qui dépasse est arrêté et remplacé, l'API continue.

import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { ReadError as PdfReadError } from "../ingest/errors.js";
import { analyzeDocument, type AnalyzeRequest, type AnalyzeResult } from "./analyze.js";

export interface PoolOptions {
  /** Nombre de workers ; 0 = analyse dans le fil principal (tests, débogage). */
  size?: number;
  /** Durée maximale d'une analyse. */
  timeoutMs?: number;
  /** Mémoire maximale d'un worker (tas V8). */
  maxMemoryMb?: number;
}

interface Job {
  id: number;
  req: AnalyzeRequest;
  resolve: (r: AnalyzeResult) => void;
  reject: (e: Error) => void;
}

interface Slot {
  worker: Worker;
  job?: Job;
  timer?: NodeJS.Timeout;
}

const WORKER_URL = new URL(import.meta.url.endsWith(".ts") ? "./analysis-worker.ts" : "./analysis-worker.js", import.meta.url);

export class AnalysisPool {
  readonly size: number;
  private readonly timeoutMs: number;
  private readonly maxMemoryMb: number;
  private readonly slots: Slot[] = [];
  private readonly waiting: Job[] = [];
  private nextId = 1;
  private closed = false;
  /** Compteurs exposés par /health. */
  readonly stats = { done: 0, failed: 0, timeouts: 0, crashes: 0 };

  constructor(opts: PoolOptions = {}) {
    this.size = opts.size ?? Math.max(1, Math.min(4, availableParallelism() - 1));
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.maxMemoryMb = opts.maxMemoryMb ?? 512;
    for (let i = 0; i < this.size; i++) this.slots.push(this.spawn());
  }

  private spawn(): Slot {
    const isTs = WORKER_URL.pathname.endsWith(".ts");
    const worker = new Worker(fileURLToPath(WORKER_URL), {
      // En développement (tsx, vitest), le worker charge le TypeScript avec tsx.
      execArgv: isTs ? ["--import", "tsx"] : [],
      resourceLimits: { maxOldGenerationSizeMb: this.maxMemoryMb, maxYoungGenerationSizeMb: 64 },
    });
    worker.unref();
    const slot: Slot = { worker };
    worker.on("message", (msg: { id: number; ok: boolean; result?: AnalyzeResult; error?: { name: string; message: string; code?: PdfReadError["code"] } }) => {
      const job = slot.job;
      if (!job || job.id !== msg.id) return;
      this.release(slot);
      if (msg.ok) {
        this.stats.done++;
        job.resolve(msg.result!);
      } else {
        this.stats.failed++;
        const e = msg.error!;
        job.reject(e.code ? new PdfReadError(e.message, e.code) : Object.assign(new Error(e.message), { name: e.name }));
      }
      this.pump();
    });
    worker.on("error", (err) => this.onCrash(slot, err));
    worker.on("exit", (code) => {
      if (slot.job) this.onCrash(slot, new Error(`worker arrêté (code ${code})`));
    });
    return slot;
  }

  private release(slot: Slot): void {
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = undefined;
    slot.job = undefined;
    slot.worker.unref();
  }

  private replace(slot: Slot): void {
    const i = this.slots.indexOf(slot);
    void slot.worker.terminate();
    if (i >= 0 && !this.closed) this.slots[i] = this.spawn();
  }

  private onCrash(slot: Slot, err: Error): void {
    const job = slot.job;
    if (!job) return;
    this.release(slot);
    this.stats.crashes++;
    this.stats.failed++;
    const oom = /ERR_WORKER_OUT_OF_MEMORY|out of memory/i.test(`${(err as { code?: string }).code ?? ""} ${err.message}`);
    job.reject(
      oom
        ? new PdfReadError(`Le document demande trop de mémoire pour être analysé (limite ${this.maxMemoryMb} Mo).`, "trop_lourd")
        : new PdfReadError("L'analyse du document a échoué de façon inattendue.", "corrompu"),
    );
    this.replace(slot);
    this.pump();
  }

  private pump(): void {
    if (this.closed) return;
    for (const slot of this.slots) {
      if (slot.job) continue;
      const job = this.waiting.shift();
      if (!job) return;
      slot.job = job;
      slot.worker.ref();
      slot.timer = setTimeout(() => {
        if (slot.job !== job) return;
        this.release(slot);
        this.stats.timeouts++;
        this.stats.failed++;
        job.reject(new PdfReadError(`L'analyse a dépassé ${Math.round(this.timeoutMs / 1000)} s : document trop complexe ou piégé.`, "delai_depasse"));
        this.replace(slot);
        this.pump();
      }, this.timeoutMs);
      // Copie : le tampon est transféré au worker sans toucher à celui de l'appelant.
      const data = new Uint8Array(job.req.data);
      slot.worker.postMessage({ id: job.id, req: { ...job.req, data } }, [data.buffer as ArrayBuffer]);
    }
  }

  run(req: AnalyzeRequest): Promise<AnalyzeResult> {
    if (this.closed) return Promise.reject(new Error("pool fermé"));
    if (this.size === 0) return analyzeDocument(req);
    return new Promise((resolve, reject) => {
      this.waiting.push({ id: this.nextId++, req, resolve, reject });
      this.pump();
    });
  }

  analyzePdf(data: Uint8Array, opts: { referenceDate: number; maxPages: number }): Promise<AnalyzeResult> {
    return this.run({ kind: "pdf", data, ...opts });
  }

  get pending(): number {
    return this.waiting.length + this.slots.filter((s) => s.job).length;
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const j of this.waiting.splice(0)) j.reject(new Error("pool fermé"));
    await Promise.all(this.slots.map((s) => s.worker.terminate()));
  }
}
