import { PGlite } from '@electric-sql/pglite';
import { vector as vectorExtension } from '@electric-sql/pglite/vector';
import type { DbAdapter, QueryResult } from './adapter.js';

class PgliteAdapter implements DbAdapter {
  constructor(private db: PGlite) {}

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const result = await this.db.query<T>(sql, params as unknown[]);
    return { rows: result.rows };
  }

  async exec(sql: string): Promise<void> {
    await this.db.exec(sql);
  }

  async transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      const txAdapter: DbAdapter = {
        query: async <R>(sql: string, params: unknown[] = []) => {
          const result = await tx.query<R>(sql, params as unknown[]);
          return { rows: result.rows };
        },
        exec: async (sql: string) => {
          await tx.exec(sql);
        },
        transaction: async <R>(inner: (t: DbAdapter) => Promise<R>) => inner(txAdapter),
        close: async () => undefined,
      };
      return fn(txAdapter);
    });
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}

export async function createPgliteAdapter(dataDir?: string): Promise<DbAdapter> {
  const db = dataDir ? new PGlite(dataDir, { extensions: { vector: vectorExtension } }) : new PGlite({ extensions: { vector: vectorExtension } });
  await db.waitReady;
  return new PgliteAdapter(db);
}
