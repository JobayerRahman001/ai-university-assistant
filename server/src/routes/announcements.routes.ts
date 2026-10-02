import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { notifications } from '../services/notifications.service.js';
import { getCourseOr404, assertCanManageCourse } from '../services/access.js';
import { parsePagination, pageMeta } from '../utils/pagination.js';
import { notFound } from '../utils/errors.js';

export function announcementRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const { page, limit, offset } = parsePagination(req, 20);
      const params: unknown[] = [];
      let scopeSql: string;
      if (user.role === 'admin') {
        scopeSql = 'WHERE 1=1';
      } else if (user.role === 'instructor') {
        params.push(user.id);
        scopeSql = `WHERE (a.course_id IS NULL OR a.course_id IN (SELECT id FROM courses WHERE instructor_id = $1) OR a.author_id = $1)`;
      } else {
        params.push(user.id);
        scopeSql = `WHERE (a.course_id IS NULL OR a.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $1 AND status != 'dropped'))`;
      }
      if (req.query.courseId) {
        params.push(req.query.courseId);
        scopeSql += ` AND a.course_id = $${params.length}`;
      }
      const count = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM announcements a ${scopeSql}`,
        params,
      );
      params.push(limit, offset);
      const { rows } = await db.query(
        `SELECT a.*, u.full_name AS author_name, c.code AS course_code
         FROM announcements a
         LEFT JOIN users u ON u.id = a.author_id
         LEFT JOIN courses c ON c.id = a.course_id
         ${scopeSql}
         ORDER BY a.created_at DESC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      res.json({ announcements: rows, meta: pageMeta(page, limit, count.rows[0].count) });
    }),
  );

  router.post(
    '/',
    requireRole('instructor', 'admin'),
    validateBody(
      z.object({
        courseId: z.string().uuid().nullable().optional(),
        title: z.string().trim().min(3).max(150),
        body: z.string().trim().min(3).max(10000),
      }),
    ),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      let courseId = req.body.courseId ?? null;
      if (courseId) {
        const course = await getCourseOr404(db, courseId);
        assertCanManageCourse(user, course);
      } else if (user.role !== 'admin') {
        courseId = null;
      }
      const { rows } = await db.query('INSERT INTO announcements (course_id, author_id, title, body) VALUES ($1, $2, $3, $4) RETURNING *', [
        courseId,
        user.id,
        req.body.title,
        req.body.body,
      ]);
      if (courseId) {
        const students = await db.query<{ student_id: string }>(
          "SELECT student_id FROM enrollments WHERE course_id = $1 AND status != 'dropped'",
          [courseId],
        );
        for (const s of students.rows) {
          await notifications.create(db, {
            userId: s.student_id,
            type: 'announcement.new',
            title: `Announcement: ${req.body.title}`,
            body: req.body.body.slice(0, 140),
            link: '/announcements',
          });
        }
      }
      res.status(201).json({ announcement: rows[0] });
    }),
  );

  router.delete(
    '/:id',
    requireRole('instructor', 'admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const existing = await db.query<{ id: string; author_id: string | null; course_id: string | null; instructor_id: string | null }>(
        'SELECT a.id, a.author_id, a.course_id, c.instructor_id FROM announcements a LEFT JOIN courses c ON c.id = a.course_id WHERE a.id = $1',
        [req.params.id],
      );
      if (existing.rows.length === 0) throw notFound('Announcement not found');
      const row = existing.rows[0];
      const allowed = req.user!.role === 'admin' || row.author_id === req.user!.id || (row.instructor_id !== null && row.instructor_id === req.user!.id);
      if (!allowed) throw notFound('Announcement not found');
      await db.query('DELETE FROM announcements WHERE id = $1', [req.params.id]);
      res.json({ ok: true });
    }),
  );

  return router;
}
