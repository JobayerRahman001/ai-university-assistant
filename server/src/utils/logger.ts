const levels = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof levels;
const current: Level = (process.env.LOG_LEVEL as Level) ?? 'info';

function log(level: Level, message: string, meta?: unknown): void {
  if (levels[level] < levels[current]) return;
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}`;
  if (meta !== undefined) {
    console[level === 'debug' ? 'log' : level](line, typeof meta === 'string' ? meta : JSON.stringify(meta));
  } else {
    console[level === 'debug' ? 'log' : level](line);
  }
}

export const logger = {
  debug: (msg: string, meta?: unknown) => log('debug', msg, meta),
  info: (msg: string, meta?: unknown) => log('info', msg, meta),
  warn: (msg: string, meta?: unknown) => log('warn', msg, meta),
  error: (msg: string, meta?: unknown) => log('error', msg, meta),
};
