import type { DbAdapter } from '../../db/adapter.js';
import { toVectorText, parseVector, cosineSimilarity } from '../../db/vector.js';
import { getEmbeddingModelName } from './embeddings.js';
import { logger } from '../../utils/logger.js';

export interface RetrievedChunk {
  documentId: string;
  documentTitle: string;
  courseCode: string | null;
  courseTitle: string | null;
  chunkIndex: number;
  content: string;
  similarity: number;
}

export interface RetrievalScope {
  /** Restrict to one course (course assistant mode). */
  courseId?: string;
  /** Student/instructor whose course set defines the search space. */
  userId: string;
  role: 'student' | 'instructor' | 'admin';
}

async function allowedCourseIds(db: DbAdapter, scope: RetrievalScope): Promise<{ courseIds: string[]; uploaderId: string | null }> {
  if (scope.role === 'admin') {
    if (scope.courseId) return { courseIds: [scope.courseId], uploaderId: null };
    return { courseIds: [], uploaderId: null }; // empty arrays → unrestricted below
  }
  let courseIds: string[] = [];
  if (scope.role === 'student') {
    const { rows } = await db.query<{ course_id: string }>(
      "SELECT course_id FROM enrollments WHERE student_id = $1 AND status != 'dropped'",
      [scope.userId],
    );
    courseIds = rows.map((r) => r.course_id);
  } else {
    const { rows } = await db.query<{ id: string }>('SELECT id FROM courses WHERE instructor_id = $1', [scope.userId]);
    courseIds = rows.map((r) => r.id);
  }
  if (scope.courseId) {
    courseIds = courseIds.filter((id) => id === scope.courseId);
    return { courseIds, uploaderId: scope.userId };
  }
  return { courseIds, uploaderId: scope.userId };
}

export async function retrieveChunks(db: DbAdapter, queryEmbedding: number[], scope: RetrievalScope, topK = 6, minSimilarity = 0.05): Promise<RetrievedChunk[]> {
  const { courseIds, uploaderId } = await allowedCourseIds(db, scope);

  const vectorSql = `
    SELECT dc.id, dc.content, dc.chunk_index AS "chunkIndex", d.id AS "documentId", d.title AS "documentTitle",
           c.code AS "courseCode", c.title AS "courseTitle",
           1 - (dc.embedding <=> $1::vector) AS similarity
    FROM document_chunks dc
    JOIN documents d ON d.id = dc.document_id
    LEFT JOIN courses c ON c.id = d.course_id
    WHERE d.status = 'ready' AND d.embedding_model = $2
      AND ($5::boolean OR d.uploader_id = $3 OR d.course_id = ANY($4))
    ORDER BY similarity DESC
    LIMIT $6
  `;
  const unrestricted = scope.role === 'admin' && !scope.courseId;
  try {
    const { rows } = await db.query<RetrievedChunk & { similarity: number }>(vectorSql, [
      toVectorText(queryEmbedding),
      getEmbeddingModelName(),
      uploaderId,
      courseIds,
      unrestricted,
      topK,
    ]);
    return rows.filter((r) => r.similarity >= minSimilarity);
  } catch (err) {
    // pgvector might be unavailable on an external Postgres without the extension.
    logger.warn('Vector search failed, falling back to in-process cosine ranking', err instanceof Error ? err.message : String(err));
    return await fallbackScan(db, queryEmbedding, scope, topK, minSimilarity);
  }
}

async function fallbackScan(db: DbAdapter, queryEmbedding: number[], scope: RetrievalScope, topK: number, minSimilarity: number): Promise<RetrievedChunk[]> {
  const { courseIds, uploaderId } = await allowedCourseIds(db, scope);
  const unrestricted = scope.role === 'admin' && !scope.courseId;
  const { rows } = await db.query<{ content: string; chunkIndex: number; documentId: string; documentTitle: string; courseCode: string | null; courseTitle: string | null; embedding: string | null }>(
    `SELECT dc.content, dc.chunk_index AS "chunkIndex", d.id AS "documentId", d.title AS "documentTitle",
            c.code AS "courseCode", c.title AS "courseTitle", dc.embedding::text AS embedding
     FROM document_chunks dc
     JOIN documents d ON d.id = dc.document_id
     LEFT JOIN courses c ON c.id = d.course_id
     WHERE d.status = 'ready' AND d.embedding_model = $1
       AND ($4::boolean OR d.uploader_id = $2 OR d.course_id = ANY($3))
     LIMIT 800`,
    [getEmbeddingModelName(), uploaderId, courseIds, unrestricted],
  );
  const scored = rows
    .map((r) => {
      const vec = r.embedding ? parseVector(r.embedding) : [];
      return {
        documentId: r.documentId,
        documentTitle: r.documentTitle,
        courseCode: r.courseCode,
        courseTitle: r.courseTitle,
        chunkIndex: r.chunkIndex,
        content: r.content,
        similarity: vec.length > 0 ? cosineSimilarity(queryEmbedding, vec) : 0,
      };
    })
    .filter((r) => r.similarity >= minSimilarity)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
  return scored;
}
