import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { migrateDatabase } from "../scripts/migrate.js";
import type { Database } from "../server/db.js";
import endpoint from "../api/index.js";

test("fresh Vercel database migration is repeatable and seeds ten-wash rewards without demo users", async () => {
  const pg = new PGlite();
  await pg.waitReady;
  const db: Database = {
    query: (s, p) => pg.query(s, p),
    transaction: (fn) =>
      pg.transaction((tx) =>
        fn({
          query: async (s, p) =>
            !p && s.includes(";")
              ? (await tx.exec(s)).at(-1) || { rows: [] }
              : tx.query(s, p),
        }),
      ),
  };
  try {
    await migrateDatabase(db);
    await migrateDatabase(db);
    assert.equal(
      (
        await pg.query<{ n: number }>(
          "SELECT count(*)::int n FROM app_migrations",
        )
      ).rows[0].n,
      5,
    );
    const loc = (
      await pg.query<{ settings: { loyaltyTarget: number } }>(
        "SELECT settings FROM locations",
      )
    ).rows[0];
    assert.equal(loc.settings.loyaltyTarget, 10);
    assert.equal(
      (await pg.query<{ n: number }>("SELECT count(*)::int n FROM profiles"))
        .rows[0].n,
      0,
    );
  } finally {
    await pg.close();
  }
});
test("Vercel API fails clearly without database configuration and does not return secrets", async () => {
  const prior = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const r = await endpoint.fetch(
      new Request("https://example.vercel.app/api/catalog"),
    );
    assert.equal(r.status, 503);
    assert.equal(
      (await r.json()).error,
      "The server is not configured yet. See the Vercel deployment guide.",
    );
  } finally {
    if (prior !== undefined) process.env.DATABASE_URL = prior;
  }
});
