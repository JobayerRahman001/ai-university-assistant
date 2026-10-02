import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectRoot = path.resolve(serverRoot, '..');

// Load .env from the project root (single source of configuration).
dotenv.config({ path: path.join(projectRoot, '.env') });

function toInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

const dataDir = process.env.DATA_DIR
  ? path.isAbsolute(process.env.DATA_DIR)
    ? process.env.DATA_DIR
    : path.resolve(projectRoot, process.env.DATA_DIR)
  : path.resolve(projectRoot, 'data');

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  isTest: process.env.NODE_ENV === 'test',
  port: toInt(process.env.PORT, 4000),
  projectRoot,
  dataDir,
  dbDir: path.join(dataDir, 'db'),
  uploadDir: path.join(dataDir, 'uploads'),
  clientOrigins: (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  jwt: {
    secret: process.env.JWT_SECRET ?? 'dev-only-secret-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  },
  databaseUrl: process.env.DATABASE_URL ?? '',
  maxUploadBytes: toInt(process.env.MAX_UPLOAD_MB, 25) * 1024 * 1024,
  attendanceThreshold: (() => {
    const n = Number(process.env.ATTENDANCE_THRESHOLD);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : 75;
  })(),
  ai: {
    apiKey: process.env.AI_API_KEY ?? '',
    baseUrl: (process.env.AI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, ''),
    chatModel: process.env.AI_CHAT_MODEL ?? 'gpt-4o-mini',
    embeddingModel: process.env.AI_EMBEDDING_MODEL ?? 'text-embedding-3-small',
  },
};

export function ensureDirectories(): void {
  for (const dir of [config.dataDir, config.dbDir, config.uploadDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const ALLOWED_UPLOAD_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};
