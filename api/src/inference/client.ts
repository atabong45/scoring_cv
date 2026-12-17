// Client du service Python d'inférence. Le score ne dépend jamais de sa disponibilité :
// en cas d'erreur ou de délai dépassé, on renvoie null et le calcul continue sans la
// similarité de sens (la confiance baisse et le résultat le dit).

import type { SemanticFn } from "../score/score.js";

export interface InferenceClientOptions {
  baseUrl: string;
  token?: string;
  timeoutMs?: number;
  /** Nombre de paires (requête, passage) au-delà duquel on découpe les appels. */
  maxTexts?: number;
}

export interface InferenceHealth {
  status: string;
  embedding: { model: string; calibration: { lo: number; hi: number } };
  rerank: { model: string };
  ner: { model: string };
  fallbacks: string[];
}

export class InferenceClient {
  private readonly timeoutMs: number;
  private readonly maxTexts: number;
  private downUntil = 0;

  constructor(private readonly opts: InferenceClientOptions) {
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.maxTexts = opts.maxTexts ?? 500;
  }

  private async post<T>(path: string, body: unknown, retry = true): Promise<T | null> {
    // Après une panne, on laisse le service tranquille 30 s au lieu d'attendre le délai à chaque CV.
    if (Date.now() < this.downUntil) return null;
    try {
      const res = await fetch(new URL(path, this.opts.baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json", ...(this.opts.token ? { "x-inference-token": this.opts.token } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.status === 503) {
        // Service occupé mais vivant : une seule nouvelle tentative après le délai qu'il indique,
        // sans le marquer en panne (sinon tout un lot perdrait la similarité de sens).
        const wait = Math.min(5, Math.max(0.2, Number(res.headers.get("retry-after")) || 1)) * 1000;
        if (!retry) return null;
        await new Promise((r) => setTimeout(r, wait));
        return this.post<T>(path, body, false);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch {
      this.downUntil = Date.now() + 30_000;
      return null;
    }
  }

  async health(): Promise<InferenceHealth | null> {
    try {
      const res = await fetch(new URL("/health", this.opts.baseUrl), { signal: AbortSignal.timeout(2000) });
      if (!res.ok) return null;
      this.downUntil = 0;
      return (await res.json()) as InferenceHealth;
    } catch {
      return null;
    }
  }

  readonly similarity: SemanticFn = async (queries, passages) => {
    const q = queries.slice(0, this.maxTexts).map((t) => t.slice(0, 4000));
    const p = passages.slice(0, this.maxTexts).map((t) => t.slice(0, 4000));
    const r = await this.post<{ matrix: number[][]; calibration: { lo: number; hi: number }; model: string }>("/similarity", { queries: q, passages: p });
    if (!r || r.matrix.length !== q.length) return null;
    return { matrix: r.matrix, calibration: r.calibration, model: r.model };
  };

  async embed(texts: string[], kind: "query" | "passage" = "passage"): Promise<{ model: string; vectors: number[][] } | null> {
    return this.post("/embed", { texts: texts.map((t) => t.slice(0, 4000)), kind });
  }
}
