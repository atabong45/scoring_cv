// Fil de travail : reçoit des documents à analyser et renvoie le profil extrait.
// Un PDF piégé (boucle, mémoire) ne bloque ainsi que ce fil, que le pool arrête et remplace.

import { parentPort } from "node:worker_threads";
import { ReadError as PdfReadError } from "../ingest/errors.js";
import { analyzeDocument, type AnalyzeRequest } from "./analyze.js";

if (!parentPort) throw new Error("analysis-worker doit être lancé comme worker");
const port = parentPort;

port.on("message", async (msg: { id: number; req: AnalyzeRequest }) => {
  try {
    const result = await analyzeDocument(msg.req);
    port.postMessage({ id: msg.id, ok: true, result });
  } catch (e) {
    const err = e as Error;
    port.postMessage({
      id: msg.id,
      ok: false,
      error: { name: err.name, message: err.message, code: e instanceof PdfReadError ? e.code : undefined },
    });
  }
});
