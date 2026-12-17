import { loadConfig } from "./config.js";
import { buildApp } from "./app.js";
import { createPool } from "./db/pool.js";
import { migrate } from "./db/migrate.js";
import { InferenceClient } from "./inference/client.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await migrate(db, (m) => console.log(m));
const inference = config.INFERENCE_URL
  ? new InferenceClient({ baseUrl: config.INFERENCE_URL, timeoutMs: config.INFERENCE_TIMEOUT_MS, ...(config.INFERENCE_TOKEN ? { token: config.INFERENCE_TOKEN } : {}) })
  : null;
const { app, services } = await buildApp({
  db,
  apiKeys: config.apiKeys,
  inference,
  dataDir: config.DATA_DIR,
  maxUploadMb: config.MAX_UPLOAD_MB,
  maxPdfPages: config.MAX_PDF_PAGES,
  workers: config.WORKERS,
  analysisTimeoutMs: config.ANALYSIS_TIMEOUT_MS,
  analysisMemoryMb: config.ANALYSIS_MEMORY_MB,
  logLevel: config.LOG_LEVEL,
});
const resumed = await services.documents.resumePending();
const runs = await services.matching.resumeRuns();
if (resumed || runs) app.log.info({ resumed, runs }, "reprise des traitements interrompus");
await app.listen({ port: config.PORT, host: config.HOST });

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await app.close();
    await services.docQueue.idle();
    await services.scoreQueue.idle();
    await db.end();
    process.exit(0);
  });
}
