import { createDatabase } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { createApp } from './app.js';
import { config, ensureDirectories } from './config.js';
import { logger } from './utils/logger.js';

async function main(): Promise<void> {
  ensureDirectories();
  const db = await createDatabase();
  await runMigrations(db);
  const app = createApp(db);
  const server = app.listen(config.port, () => {
    logger.info(`AI University Assistant API listening on http://localhost:${config.port}`);
    logger.info(`AI provider: ${config.ai.apiKey ? `configured (${config.ai.chatModel})` : 'not configured — running in offline extractive mode'}`);
  });

  const shutdown = async () => {
    logger.info('Shutting down...');
    server.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.error('Fatal startup error', err instanceof Error ? err.stack : String(err));
  process.exit(1);
});
