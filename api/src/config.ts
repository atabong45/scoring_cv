import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default("0.0.0.0"),
  /** Clés d'API : « cle1:client1,cle2:client2 ». Chaque client ne voit que ses données. */
  API_KEYS: z.string().min(1),
  INFERENCE_URL: z.string().url().optional(),
  INFERENCE_TOKEN: z.string().optional(),
  INFERENCE_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
  DATA_DIR: z.string().default("./data"),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(10),
  MAX_PDF_PAGES: z.coerce.number().int().positive().default(20),
  WORKERS: z.coerce.number().int().positive().default(4),
  /** Durée et mémoire maximales de l'analyse d'un CV (worker arrêté au-delà). */
  ANALYSIS_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  ANALYSIS_MEMORY_MB: z.coerce.number().int().min(64).default(512),
  LOG_LEVEL: z.string().default("info"),
});

export type Config = z.infer<typeof Env> & { apiKeys: Map<string, string> };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.parse(env);
  const apiKeys = new Map<string, string>();
  for (const pair of parsed.API_KEYS.split(",")) {
    const [key, client] = pair.split(":").map((s) => s.trim());
    if (!key || !client || key.length < 16) throw new Error("API_KEYS : chaque entrée doit être « clé:client » avec une clé d'au moins 16 caractères");
    apiKeys.set(key, client);
  }
  return { ...parsed, apiKeys };
}
