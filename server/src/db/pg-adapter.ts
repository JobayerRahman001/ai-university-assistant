import { Pool } from 'pg';
import type { DbAdapter, QueryResult } from './adapter.js';

class PgPoolAdapter implements DbAdapter {
  constructor(private pool: Pool) {}

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const result = await this.pool.query(sql, params as unknown[]);
    return { rows: result.rows as T[] };
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const txAdapter: DbAdapter = {
      query: async <R>(sql: string, params: unknown[] = []) => {
        const result = await client.query(sql, params as unknown[]);
        return { rows: result.rows as R[] };
      },
      exec: async (sql: string) => {
        await client.query(sql);
      },
      transaction: async <R>(inner: (t: DbAdapter) => Promise<R>) => inner(txAdapter),
      close: async () => undefined,
    };
    try {
      await client.query('BEGIN');
      const result = await fn(txAdapter);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // connection already broken
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export async function createPgAdapter(connectionString: string): Promise<DbAdapter> {
  const pool = new Pool({ connectionString, max: 10 });
  // Fail fast if the server is unreachable or credentials are wrong.
  const client = await pool.connect();
  client.release();
  return new PgPoolAdapter(pool);
}
