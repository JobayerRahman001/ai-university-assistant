import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DbAdapter } from '../db/adapter.js';
import { config } from '../config.js';
import { toVectorText } from '../db/vector.js';
import { extractText } from './documents/extract.js';
import { chunkText } from './documents/chunk.js';
import { getEmbeddingProvider } from './ai/embeddings.js';
import { notifications } from './notifications.service.js';
import { forbidden, notFound } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import type { AuthUser } from '../types.js';

export interface DocumentRow {
  id: string;
  course_id: string | null;
  course_code: string | null;
  course_title: string | null;
  uploader_id: string;
  uploader_name: string | null;
  title: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  size_bytes: number;
  doc_type: string;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  chunk_count: number;
  embedding_model: string | null;
  created_at: string;
}

const DOCUMENT_SELECT = `
  SELECT d.*, c.code AS course_code, c.title AS course_title, u.full_name AS uploader_name
  FROM documents d
  LEFT JOIN courses c ON c.id = d.course_id
  LEFT JOIN users u ON u.id = d.uploader_id
`;

export async function getDocumentOr404(db: DbAdapter, id: string): Promise<DocumentRow> {
  const { rows } = await db.query<DocumentRow>(`${DOCUMENT_SELECT} WHERE d.id = $1`, [id]);
  if (rows.length === 0) throw notFound('Document not found');
  return rows[0];
}

export async function canAccessDocument(db: DbAdapter, user: AuthUser, doc: DocumentRow): Promise<boolean> {
  if (user.role === 'admin') return true;
  if (doc.uploader_id === user.id) return true;
  if (!doc.course_id) return false;
  if (user.role === 'instructor') {
    const { rows } = await db.query('SELECT id FROM courses WHERE id = $1 AND instructor_id = $2', [doc.course_id, user.id]);
    return rows.length > 0;
  }
  const { rows } = await db.query("SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2 AND status != 'dropped'", [
    user.id,
    doc.course_id,
  ]);
  return rows.length > 0;
}

export async function assertCanAccessDocument(db: DbAdapter, user: AuthUser, doc: DocumentRow): Promise<void> {
  if (!(await canAccessDocument(db, user, doc))) {
    throw forbidden('You do not have access to this document');
  }
}

export function canManageDocument(user: AuthUser, doc: DocumentRow): boolean {
  return user.role === 'admin' || doc.uploader_id === user.id;
}

/**
 * Full ingestion pipeline:
 *   extract text → clean → chunk → embed → store vectors → mark READY
 * Runs in the background; status is observable through the documents API.
 */
export async function processDocument(db: DbAdapter, documentId: string): Promise<void> {
  const { rows } = await db.query<DocumentRow>('SELECT * FROM documents WHERE id = $1', [documentId]);
  if (rows.length === 0) return;
  const doc = rows[0];
  try {
    const filePath = path.join(config.uploadDir, doc.stored_filename);
    const { text } = await extractText(filePath, doc.mime_type, doc.original_filename);
    const chunks = chunkText(text);
    if (chunks.length === 0) {
      await db.query("UPDATE documents SET status = 'failed', error = $1, updated_at = now() WHERE id = $2", [
        'No readable text content was found in this file',
        documentId,
      ]);
      await notifyProcessed(db, doc, false);
      return;
    }
    const embedder = getEmbeddingProvider();
    const embeddings = await embedder.embed(chunks.map((c) => c.content));

    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM document_chunks WHERE document_id = $1', [documentId]);
      for (let i = 0; i < chunks.length; i++) {
        await tx.query('INSERT INTO document_chunks (document_id, chunk_index, content, embedding) VALUES ($1, $2, $3, $4::vector)', [
          documentId,
          chunks[i].index,
          chunks[i].content,
          toVectorText(embeddings[i]),
        ]);
      }
      await tx.query("UPDATE documents SET status = 'ready', chunk_count = $1, embedding_model = $2, error = NULL, updated_at = now() WHERE id = $3", [
        chunks.length,
        embedder.name,
        documentId,
      ]);
    });
    await notifyProcessed(db, doc, true);
  } catch (err) {
    logger.error(`Document processing failed for ${documentId}`, err instanceof Error ? err.message : String(err));
    await db
      .query("UPDATE documents SET status = 'failed', error = $1, updated_at = now() WHERE id = $2", [
        'Processing failed. The file may be corrupted or in an unsupported format.',
        documentId,
      ])
      .catch(() => undefined);
    await notifyProcessed(db, doc, false).catch(() => undefined);
  }
}

async function notifyProcessed(db: DbAdapter, doc: DocumentRow, success: boolean): Promise<void> {
  await notifications.create(db, {
    userId: doc.uploader_id,
    type: success ? 'document.ready' : 'document.failed',
    title: success ? `Document ready: ${doc.title}` : `Document processing failed: ${doc.title}`,
    body: success ? `${doc.chunk_count ?? ''} searchable sections are now available to the AI assistant.` : 'Please check the file format and try again.',
    link: '/materials',
  });
}

export async function deleteDocument(db: DbAdapter, doc: DocumentRow): Promise<void> {
  await db.query('DELETE FROM documents WHERE id = $1', [doc.id]);
  await fs.unlink(path.join(config.uploadDir, doc.stored_filename)).catch(() => undefined);
}

export function filePathFor(doc: DocumentRow): string {
  return path.join(config.uploadDir, doc.stored_filename);
}

export function newStoredFilename(originalName: string): string {
  const ext = path.extname(originalName).toLowerCase().slice(0, 10);
  return `${randomUUID()}${ext || '.bin'}`;
}
