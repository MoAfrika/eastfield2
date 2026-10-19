import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { one, type Database } from "../server/db.js";
import { seed } from "../server/seed.js";
export async function localDB(path?: string) {
  const pg = new PGlite(path);
  await pg.waitReady;
  const exists = await pg.query(
    "SELECT to_regclass('public.locations') AS name",
  );
  if (!(exists.rows[0] as any).name)
    await pg.exec(
      await readFile(
        new URL(
          "../database/migrations/20261010160000_initial.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  const db: Database = {
    query: (s, p) => pg.query(s, p),
    transaction: (fn) =>
      pg.transaction((tx) => fn({ query: (s, p) => tx.query(s, p) })),
  };
  await seed(db, true);
  await pg.exec(
    "CREATE TABLE IF NOT EXISTS local_migrations(name text PRIMARY KEY)",
  );
  const folder = new URL("../database/migrations/", import.meta.url);
  for (const name of (await readdir(folder)).sort()) {
    if (name.startsWith("20261010160000")) continue;
    if (
      !(
        await pg.query("SELECT name FROM local_migrations WHERE name=$1", [
          name,
        ])
      ).rows.length
    ) {
      await pg.transaction(async (tx) => {
        await tx.exec(await readFile(new URL(name, folder), "utf8"));
        await tx.query("INSERT INTO local_migrations VALUES($1)", [name]);
      });
    }
  }
  return { db, close: () => pg.close() };
}
