import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { postgres, type Database } from "../server/db.js";
import { seed } from "../server/seed.js";
export async function migrateDatabase(db: Database) {
  await db.query(
    "CREATE TABLE IF NOT EXISTS app_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  const folder = new URL("../database/migrations/", import.meta.url);
  for (const name of (await readdir(folder))
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    const sql = await readFile(new URL(name, folder), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    await db.transaction(async (q) => {
      await q.query("LOCK TABLE app_migrations IN EXCLUSIVE MODE");
      const old = (
        await q.query("SELECT checksum FROM app_migrations WHERE name=$1", [
          name,
        ])
      ).rows[0];
      if (old) {
        if (old.checksum !== checksum)
          throw new Error("An applied migration was changed: " + name);
        return;
      }
      await q.query(sql);
      await q.query("INSERT INTO app_migrations(name,checksum) VALUES($1,$2)", [
        name,
        checksum,
      ]);
    });
  }
  await seed(db, false);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (!process.env.DATABASE_URL)
    throw new Error("Set DATABASE_URL securely before running migrations");
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
  });
  try {
    await migrateDatabase(postgres(pool));
    console.log("Database migrations completed.");
  } catch {
    console.error(
      "Database migration failed; check configuration and migration history.",
    );
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
