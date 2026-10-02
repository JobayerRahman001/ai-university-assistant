import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { getCourseOr404, assertCanManageCourse } from '../services/access.js';
import { notifications } from '../services/notifications.service.js';
import { notFound } from '../utils/errors.js';

const examSchema = z.object({
  courseId: z.string().uuid(),
  title: z.string().trim().min(3).max(150),
  examType: z.enum(['quiz', 'midterm', 'final', 'other']).default('other'),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  durationMinutes: z.number().int().min(10).max(600).optional(),
  room: z.string().trim().max(60).optional(),
  topics: z.string().trim().max(4000).optional(),
});

export function examRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  const EXAM_SELECT = `
    SELECT x.*, c.code AS course_code, c.title AS course_title
    FROM exams x JOIN courses c ON c.id = x.course_id
  `;

  router.get(
    '/',
    validateQuery(
      z.object({
        courseId: z.string().uuid().optional(),
        scope: z.enum(['upcoming', 'past', 'all']).optional(),
      }),
    ),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const params: unknown[] = [];
      let where = ' WHERE 1=1';
      if (user.role === 'student') {
        where = ` JOIN enrollments e ON e.course_id = x.course_id AND e.student_id = $1 AND e.status != 'dropped' WHERE 1=1`;
        params.push(user.id);
      } else if (user.role === 'instructor') {
        where = ' WHERE c.instructor_id = $1';
        params.push(user.id);
      }
      if (req.query.courseId) {
        params.push(req.query.courseId);
        where += ` AND x.course_id = $${params.length}`;
      }
      if (req.query.scope === 'upcoming') where += ` AND x.exam_date >= CURRENT_DATE`;
      if (req.query.scope === 'past') where += ` AND x.exam_date < CURRENT_DATE`;
      const rows = await db.query(`${EXAM_SELECT} ${where} ORDER BY x.exam_date ASC`, params);
      res.json({ exams: rows.rows });
    }),
  );

  router.post(
    '/',
    requireRole('instructor', 'admin'),
    validateBody(examSchema),
    asyncHandler(async (req, res) => {
      const course = await getCourseOr404(db, req.body.courseId);
      assertCanManageCourse(req.user!, course);
      const { rows } = await db.query(
        'INSERT INTO exams (course_id, title, exam_type, exam_date, start_time, duration_minutes, room, topics) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [
          course.id,
          req.body.title,
          req.body.examType,
          req.body.examDate,
          req.body.startTime ?? null,
          req.body.durationMinutes ?? null,
          req.body.room ?? null,
          req.body.topics ?? null,
        ],
      );
      const students = await db.query<{ student_id: string }>(
        "SELECT student_id FROM enrollments WHERE course_id = $1 AND status != 'dropped'",
        [course.id],
      );
      for (const s of students.rows) {
        await notifications.create(db, {
          userId: s.student_id,
          type: 'exam.new',
          title: `Exam scheduled: ${req.body.title}`,
          body: `${course.code} — ${req.body.examDate}${req.body.room ? ` at ${req.body.room}` : ''}`,
          link: '/exams',
        });
      }
      res.status(201).json({ exam: rows[0] });
    }),
  );

  router.patch(
    '/:id',
    requireRole('instructor', 'admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(examSchema.omit({ courseId: true }).partial()),
    asyncHandler(async (req, res) => {
      const existing = await db.query<{ id: string; course_id: string }>('SELECT id, course_id FROM exams WHERE id = $1', [req.params.id]);
      if (existing.rows.length === 0) throw notFound('Exam not found');
      const course = await getCourseOr404(db, existing.rows[0].course_id);
      assertCanManageCourse(req.user!, course);
      const b = req.body;
      const current = await db.query('SELECT * FROM exams WHERE id = $1', [req.params.id]);
      const cur = current.rows[0];
      await db.query(
        'UPDATE exams SET title = COALESCE($1, title), exam_type = COALESCE($2, exam_type), exam_date = COALESCE($3, exam_date), start_time = COALESCE($4, start_time), duration_minutes = COALESCE($5, duration_minutes), room = COALESCE($6, room), topics = COALESCE($7, topics) WHERE id = $8',
        [b.title ?? null, b.examType ?? null, b.examDate ?? null, b.startTime ?? cur.start_time, b.durationMinutes ?? null, b.room ?? null, b.topics ?? null, req.params.id],
      );
      res.json({ ok: true });
    }),
  );

  router.delete(
    '/:id',
    requireRole('instructor', 'admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const existing = await db.query('SELECT x.id, c.instructor_id FROM exams x JOIN courses c ON c.id = x.course_id WHERE x.id = $1', [
        req.params.id,
      ]);
      if (existing.rows.length === 0) throw notFound('Exam not found');
      assertCanManageCourse(req.user!, { instructor_id: existing.rows[0].instructor_id } as never);
      await db.query('DELETE FROM exams WHERE id = $1', [req.params.id]);
      res.json({ ok: true });
    }),
  );

  return router;
}
