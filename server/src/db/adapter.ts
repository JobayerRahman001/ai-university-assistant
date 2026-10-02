/**
 * Thin database adapter abstraction. The application talks to PostgreSQL SQL
 * through this interface, backed either by an embedded PGlite instance
 * (zero-setup development, in-memory for tests) or by node-postgres against a
 * real PostgreSQL server (production).
 */

export interface QueryResult<T> {
  rows: T[];
}

export interface DbAdapter {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** Multi-statement SQL (no parameters) — used by migrations and DDL. */
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
