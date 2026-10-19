type Pool = {
  query: (s: string, p?: any[]) => Promise<any>;
  connect: () => Promise<{
    query: (s: string, p?: any[]) => Promise<any>;
    release: () => void;
  }>;
};
export type SQL = {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>;
};
export type Database = SQL & {
  transaction: <T>(fn: (db: SQL) => Promise<T>) => Promise<T>;
};
export function postgres(pool: Pool): Database {
  return {
    query: (s, p) => pool.query(s, p),
    async transaction(fn) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await fn(c);
        await c.query("COMMIT");
        return result;
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    },
  };
}
export const one = async (db: SQL, s: string, p: any[] = []) =>
  (await db.query(s, p)).rows[0];
export const rows = async (db: SQL, s: string, p: any[] = []) =>
  (await db.query(s, p)).rows;
