// Applique les migrations SQL dans l'ordre, chacune dans une transaction, une seule fois.

import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createPool, withTx, type Db } from "./pool.js";

const DIR = fileURLToPath(new URL("./migrations/", import.meta.url));

export async function migrate(db: Db, log: (m: string) => void = () => undefined): Promise<string[]> {
  await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const files = (await readdir(DIR)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    const done = await db.query("SELECT 1 FROM schema_migrations WHERE name = $1", [f]);
    if (done.rowCount) continue;
    const sql = await readFile(DIR + f, "utf8");
    await withTx(db, async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(424242)");
      const again = await tx.query("SELECT 1 FROM schema_migrations WHERE name = $1", [f]);
      if (again.rowCount) return;
      await tx.query(sql);
      await tx.query("INSERT INTO schema_migrations (name) VALUES ($1)", [f]);
      applied.push(f);
      log(`migration appliquée : ${f}`);
    });
  }
  return applied;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL manquant");
    process.exit(1);
  }
  const db = createPool(url);
  migrate(db, console.log)
    .then((a) => console.log(a.length ? `${a.length} migration(s) appliquée(s)` : "base à jour"))
    .finally(() => db.end());
}
