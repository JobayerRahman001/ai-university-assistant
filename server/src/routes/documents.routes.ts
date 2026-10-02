import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { config, ALLOWED_UPLOAD_TYPES } from '../config.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validateParams, validateQuery } from '../middleware/validate.js';
import { getCourseOr404, canManageCourse, isEnrolled } from '../services/access.js';
import {
  assertCanAccessDocument,
  canManageDocument,
  deleteDocument,
  filePathFor,
  getDocumentOr404,
  newStoredFilename,
  processDocument,
  type DocumentRow,
} from '../services/documents.service.js';
import { audit } from '../services/audit.js';
import { parsePagination, pageMeta } from '../utils/pagination.js';
import { badRequest, forbidden } from '../utils/errors.js';
import fs from 'node:fs';

export function documentRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        fs.mkdir(config.uploadDir, { recursive: true }, (err) => cb(err, config.uploadDir));
      },
      filename: (_req, file, cb) => cb(null, newStoredFilename(file.originalname)),
    }),
    limits: { fileSize: config.maxUploadBytes, files: 1 },
  });

  router.get(
    '/',
    validateQuery(
      z.object({
        courseId: z.string().uuid().optional(),
        status: z.enum(['processing', 'ready', 'failed']).optional(),
        scope: z.enum(['mine', 'accessible']).optional(),
        q: z.string().trim().max(100).optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    ),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const { page, limit, offset } = parsePagination(req);
      const params: unknown[] = [];
      let where = ' WHERE 1=1';

      if (user.role === 'admin') {
        if (req.query.scope === 'mine') {
          params.push(user.id);
          where += ` AND d.uploader_id = $${params.length}`;
        }
      } else {
        // Students: docs in their courses + their own uploads.
        // Instructors: docs in courses they teach + their own uploads.
        params.push(user.id);
        if (user.role === 'student') {
          where += ` AND (d.uploader_id = $${params.length} OR d.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $${params.length} AND status != 'dropped'))`;
        } else {
          where += ` AND (d.uploader_id = $${params.length} OR d.course_id IN (SELECT id FROM courses WHERE instructor_id = $${params.length}))`;
        }
      }
      if (req.query.courseId) {
        params.push(req.query.courseId);
        where += ` AND d.course_id = $${params.length}`;
      }
      if (req.query.status) {
        params.push(req.query.status);
        where += ` AND d.status = $${params.length}`;
      }
      if (req.query.q) {
        params.push(`%${req.query.q}%`);
        where += ` AND d.title ILIKE $${params.length}`;
      }

      const count = await db.query<{ count: number }>(`SELECT count(*)::int AS count FROM documents d ${where}`, params);
      params.push(limit, offset);
      const rows = await db.query<DocumentRow>(
        `SELECT d.*, c.code AS course_code, c.title AS course_title, u.full_name AS uploader_name
         FROM documents d
         LEFT JOIN courses c ON c.id = d.course_id
         LEFT JOIN users u ON u.id = d.uploader_id
         ${where} ORDER BY d.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      res.json({ documents: rows.rows, meta: pageMeta(page, limit, count.rows[0].count) });
    }),
  );

  router.post(
    '/',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      if (!req.file) throw badRequest('Attach a file in the "file" field', 'FILE_MISSING');
      const ext = path.extname(req.file.originalname).toLowerCase().replace('.', '');
      if (!Object.values(ALLOWED_UPLOAD_TYPES).includes(ext) || !req.file.originalname.toLowerCase().endsWith(`.${ext}`)) {
        await fs.promises.unlink(req.file.path).catch(() => undefined);
        throw badRequest('Unsupported file type. Allowed: PDF, DOCX, PPTX, TXT.', 'UNSUPPORTED_TYPE');
      }

      const courseId = typeof req.body.courseId === 'string' && req.body.courseId.length > 0 ? req.body.courseId : null;
      if (courseId) {
        const course = await getCourseOr404(db, courseId);
        if (!canManageCourse(user, course) && !(user.role === 'student' && (await isEnrolled(db, user.id, course.id)))) {
          throw forbidden('You cannot attach documents to this course');
        }
      }
      const title = typeof req.body.title === 'string' && req.body.title.trim().length > 0 ? req.body.title.trim().slice(0, 200) : req.file.originalname;

      const { rows } = await db.query<DocumentRow>(
        `INSERT INTO documents (course_id, uploader_id, title, original_filename, stored_filename, mime_type, size_bytes, doc_type, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'processing') RETURNING *`,
        [courseId, user.id, title, req.file.originalname, req.file.filename, req.file.mimetype, req.file.size, ext],
      );
      const doc = rows[0];
      await audit(db, user.id, 'document.upload', 'document', doc.id, { size: req.file.size, course: courseId }, req.ip);

      // Process in the background; the client polls for status.
      void processDocument(db, doc.id);

      res.status(202).json({ document: { ...doc, course_code: null, course_title: null, uploader_name: user.name } });
    }),
  );

  router.get(
    '/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const doc = await getDocumentOr404(db, req.params.id);
      await assertCanAccessDocument(db, req.user!, doc);
      res.json({ document: doc });
    }),
  );

  router.get(
    '/:id/download',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const doc = await getDocumentOr404(db, req.params.id);
      await assertCanAccessDocument(db, req.user!, doc);
      res.download(filePathFor(doc), doc.original_filename);
    }),
  );

  router.delete(
    '/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const doc = await getDocumentOr404(db, req.params.id);
      if (!canManageDocument(req.user!, doc)) throw forbidden('Only the uploader or an administrator can delete this document');
      await deleteDocument(db, doc);
      await audit(db, req.user!.id, 'document.delete', 'document', doc.id, undefined, req.ip);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/:id/reprocess',
    requireAuth,
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const doc = await getDocumentOr404(db, req.params.id);
      if (!canManageDocument(req.user!, doc)) throw forbidden('Only the uploader or an administrator can reprocess this document');
      await db.query("UPDATE documents SET status = 'processing', error = NULL, updated_at = now() WHERE id = $1", [doc.id]);
      void processDocument(db, doc.id);
      res.status(202).json({ ok: true });
    }),
  );

  return router;
}
