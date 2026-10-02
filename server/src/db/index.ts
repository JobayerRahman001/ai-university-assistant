import { config, ensureDirectories } from '../config.js';
import { logger } from '../utils/logger.js';
import type { DbAdapter } from './adapter.js';
import { createPgAdapter } from './pg-adapter.js';
import { createPgliteAdapter } from './pglite-adapter.js';

/**
 * Resolves the database backend from configuration:
 *  - DATABASE_URL set  → real PostgreSQL via node-postgres (production)
 *  - otherwise         → embedded PGlite (PostgreSQL WASM) with pgvector
 */
export async function createDatabase(): Promise<DbAdapter> {
  if (config.databaseUrl) {
    logger.info('Connecting to PostgreSQL server (DATABASE_URL)...');
    const adapter = await createPgAdapter(config.databaseUrl);
    logger.info('Connected to PostgreSQL server');
    return adapter;
  }
  ensureDirectories();
  logger.info('No DATABASE_URL set — using embedded PostgreSQL (PGlite) at %s', config.dbDir);
  const adapter = await createPgliteAdapter(config.dbDir);
  logger.info('Embedded PostgreSQL ready');
  return adapter;
}

export type { DbAdapter } from './adapter.js';
