import { createDatabase } from './index.js';
import { runMigrations } from './migrate.js';
import { logger } from '../utils/logger.js';

const db = await createDatabase();
await runMigrations(db);
logger.info('Migrations complete');
await db.close();
