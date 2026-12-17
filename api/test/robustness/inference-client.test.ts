// Client du service Python : service occupé (503), service tombé, réponse invalide.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InferenceClient } from "../../src/inference/client.js";

let server: Server;
let base = "";
const plan: number[] = [];
let hits = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    hits++;
    const status = plan.shift() ?? 200;
    if (status === 503) {
      res.writeHead(503, { "retry-after": "0.2" }).end("{}");
      return;
    }
    if (status === 500) {
      res.writeHead(500).end("boom");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ matrix: [[0.7]], calibration: { lo: 0.1, hi: 0.9 }, model: "test" }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("client d'inférence", () => {
  it("réessaie une fois quand le service est occupé", async () => {
    plan.push(503);
    hits = 0;
    const r = await new InferenceClient({ baseUrl: base }).similarity(["a"], ["b"]);
    expect(r?.matrix).toEqual([[0.7]]);
    expect(hits).toBe(2);
  });

  it("deux refus de suite : pas de similarité, mais pas de pause de 30 s", async () => {
    plan.push(503, 503);
    const c = new InferenceClient({ baseUrl: base });
    expect(await c.similarity(["a"], ["b"])).toBeNull();
    expect(await c.similarity(["a"], ["b"])).not.toBeNull();
  });

  it("erreur serveur : pause, le score se calcule sans le service", async () => {
    plan.push(500);
    const c = new InferenceClient({ baseUrl: base });
    expect(await c.similarity(["a"], ["b"])).toBeNull();
    hits = 0;
    expect(await c.similarity(["a"], ["b"])).toBeNull();
    expect(hits).toBe(0);
  });

  it("service injoignable : réponse rapide", async () => {
    const t = performance.now();
    expect(await new InferenceClient({ baseUrl: "http://127.0.0.1:9", timeoutMs: 500 }).similarity(["a"], ["b"])).toBeNull();
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
