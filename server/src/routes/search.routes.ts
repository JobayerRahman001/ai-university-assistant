import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';

export function searchRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    validateQuery(z.object({ q: z.string().trim().min(2).max(100) })),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const q = `%${req.query.q}%`;
      // Scope subquery restricts to courses the user may see. $1 is always q,
      // $2 is the user id when a scope applies.
      const scopeSql =
        user.role === 'student'
          ? `AND c.id IN (SELECT course_id FROM enrollments WHERE student_id = $2 AND status != 'dropped')`
          : user.role === 'instructor'
            ? `AND c.instructor_id = $2`
            : '';

      const courses = await db.query(`SELECT id, code, title, credits FROM courses c WHERE (code ILIKE $1 OR title ILIKE $1) ${scopeSql} LIMIT 8`, [q, user.id]);
      const assignments = await db.query(
        `SELECT a.id, a.title, a.due_at, c.code AS course_code FROM assignments a
         JOIN courses c ON c.id = a.course_id
         WHERE (a.title ILIKE $1 OR a.description ILIKE $1) ${scopeSql} LIMIT 8`,
        [q, user.id],
      );
      const exams = await db.query(
        `SELECT x.id, x.title, x.exam_date, c.code AS course_code FROM exams x
         JOIN courses c ON c.id = x.course_id
         WHERE (x.title ILIKE $1 OR x.topics ILIKE $1) ${scopeSql} LIMIT 8`,
        [q, user.id],
      );
      const docScope =
        user.role === 'student'
          ? 'AND (d.uploader_id = $2 OR d.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $2 AND status != \'dropped\'))'
          : user.role === 'instructor'
            ? 'AND (d.uploader_id = $2 OR d.course_id IN (SELECT id FROM courses WHERE instructor_id = $2))'
            : '';
      const documents = await db.query(`SELECT d.id, d.title, d.status, c.code AS course_code FROM documents d LEFT JOIN courses c ON c.id = d.course_id WHERE d.title ILIKE $1 ${docScope} LIMIT 8`, [q, user.id]);
      const annScope =
        user.role === 'student'
          ? 'AND (a.course_id IS NULL OR a.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $2 AND status != \'dropped\'))'
          : user.role === 'instructor'
            ? 'AND (a.course_id IS NULL OR a.course_id IN (SELECT id FROM courses WHERE instructor_id = $2))'
            : '';
      const announcements = await db.query(
        `SELECT a.id, a.title, a.created_at, c.code AS course_code FROM announcements a
         LEFT JOIN courses c ON c.id = a.course_id
         WHERE (a.title ILIKE $1 OR a.body ILIKE $1) ${annScope} LIMIT 8`,
        [q, user.id],
      );

      res.json({
        courses: courses.rows,
        assignments: assignments.rows,
        exams: exams.rows,
        documents: documents.rows,
        announcements: announcements.rows,
      });
    }),
  );

  return router;
}
