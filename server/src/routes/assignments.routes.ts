import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { getCourseOr404, assertCanManageCourse } from '../services/access.js';
import { notifications } from '../services/notifications.service.js';
import { parsePagination, pageMeta } from '../utils/pagination.js';
import { badRequest, notFound, forbidden } from '../utils/errors.js';

const assignmentSchema = z.object({
  courseId: z.string().uuid(),
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().max(10000).optional(),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  totalPoints: z.number().int().min(1).max(1000).optional(),
});

const submitSchema = z.object({
  status: z.enum(['not_started', 'in_progress', 'submitted']).optional(),
  notes: z.string().trim().max(10000).optional(),
});

export function assignmentRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  const ASSIGNMENT_SELECT = `
    SELECT a.*, c.code AS course_code, c.title AS course_title, c.instructor_id,
           s.id AS submission_id, s.status AS submission_status, s.submitted_at,
           s.grade, s.feedback, s.notes AS submission_notes
    FROM assignments a
    JOIN courses c ON c.id = a.course_id
  `;

  router.get(
    '/',
    validateQuery(
      z.object({
        courseId: z.string().uuid().optional(),
        scope: z.enum(['upcoming', 'overdue', 'all']).optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    ),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const { page, limit, offset } = parsePagination(req);
      const params: unknown[] = [];
      let where: string;

      if (user.role === 'student') {
        where = `JOIN enrollments e ON e.course_id = a.course_id AND e.student_id = $1 AND e.status != 'dropped'
                 LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1`;
        params.push(user.id);
      } else if (user.role === 'instructor') {
        where = `LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1 WHERE c.instructor_id = $1`;
        params.push(user.id);
      } else {
        where = `LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1 WHERE 1=1`;
        params.push(user.id);
      }

      if (req.query.courseId) {
        params.push(req.query.courseId);
        where += ` AND a.course_id = $${params.length}`;
      }
      if (req.query.scope === 'upcoming') {
        where += ` AND a.due_at >= now()`;
      } else if (req.query.scope === 'overdue') {
        where += ` AND a.due_at < now() AND (s.status IS NULL OR s.status IN ('not_started','in_progress'))`;
      }

      const countSql = `SELECT count(*)::int AS count FROM assignments a JOIN courses c ON c.id = a.course_id ${where}`;
      const count = await db.query<{ count: number }>(countSql, params);
      params.push(limit, offset);
      const rows = await db.query(`${ASSIGNMENT_SELECT} ${where} ORDER BY a.due_at ASC NULLS LAST LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
      res.json({ assignments: rows.rows, meta: pageMeta(page, limit, count.rows[0].count) });
    }),
  );

  router.post(
    '/',
    requireRole('instructor', 'admin'),
    validateBody(assignmentSchema),
    asyncHandler(async (req, res) => {
      const course = await getCourseOr404(db, req.body.courseId);
      assertCanManageCourse(req.user!, course);
      const { rows } = await db.query(
        'INSERT INTO assignments (course_id, title, description, due_at, total_points, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
        [course.id, req.body.title, req.body.description ?? null, req.body.dueAt ?? null, req.body.totalPoints ?? 100, req.user!.id],
      );
      // Notify enrolled students about the new assignment deadline.
      const students = await db.query<{ student_id: string }>(
        "SELECT student_id FROM enrollments WHERE course_id = $1 AND status != 'dropped'",
        [course.id],
      );
      for (const s of students.rows) {
        await notifications.create(db, {
          userId: s.student_id,
          type: 'assignment.new',
          title: `New assignment: ${req.body.title}`,
          body: `${course.code} — ${req.body.dueAt ? `Due ${new Date(req.body.dueAt).toLocaleDateString()}` : 'No deadline set'}`,
          link: '/assignments',
        });
      }
      res.status(201).json({ assignment: rows[0] });
    }),
  );

  router.patch(
    '/:id',
    requireRole('instructor', 'admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(assignmentSchema.omit({ courseId: true }).partial()),
    asyncHandler(async (req, res) => {
      const existing = await db.query<{ id: string; course_id: string; title: string }>('SELECT id, course_id, title FROM assignments WHERE id = $1', [
        req.params.id,
      ]);
      if (existing.rows.length === 0) throw notFound('Assignment not found');
      const course = await getCourseOr404(db, existing.rows[0].course_id);
      assertCanManageCourse(req.user!, course);
      const b = req.body;
      await db.query(
        'UPDATE assignments SET title = COALESCE($1, title), description = COALESCE($2, description), due_at = $3, total_points = COALESCE($4, total_points) WHERE id = $5',
        [b.title ?? null, b.description ?? null, b.dueAt === undefined ? (await db.query('SELECT due_at FROM assignments WHERE id = $1', [req.params.id])).rows[0].due_at : b.dueAt, b.totalPoints ?? null, req.params.id],
      );
      res.json({ ok: true });
    }),
  );

  router.delete(
    '/:id',
    requireRole('instructor', 'admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const existing = await db.query('SELECT a.id, c.instructor_id FROM assignments a JOIN courses c ON c.id = a.course_id WHERE a.id = $1', [
        req.params.id,
      ]);
      if (existing.rows.length === 0) throw notFound('Assignment not found');
      assertCanManageCourse(req.user!, { instructor_id: existing.rows[0].instructor_id } as never);
      await db.query('DELETE FROM assignments WHERE id = $1', [req.params.id]);
      res.json({ ok: true });
    }),
  );

  // Student records their own progress / submission.
  router.post(
    '/:id/submit',
    requireRole('student'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(submitSchema),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const assignment = await db.query<{ id: string; course_id: string; due_at: string | null }>(
        'SELECT id, course_id, due_at FROM assignments WHERE id = $1',
        [req.params.id],
      );
      if (assignment.rows.length === 0) throw notFound('Assignment not found');
      const enrolled = await db.query("SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2 AND status != 'dropped'", [
        user.id,
        assignment.rows[0].course_id,
      ]);
      if (enrolled.rows.length === 0) throw forbidden('You are not enrolled in this course');

      const status = req.body.status ?? 'submitted';
      if (status === 'submitted' && !req.body.notes) {
        throw badRequest('Provide your submission notes before submitting', 'SUBMISSION_EMPTY');
      }
      const { rows } = await db.query(
        `INSERT INTO submissions (assignment_id, student_id, status, submitted_at, notes)
         VALUES ($1, $2, $3, CASE WHEN $3 = 'submitted' THEN now() ELSE NULL END, $4)
         ON CONFLICT (assignment_id, student_id) DO UPDATE
           SET status = $3,
               submitted_at = CASE WHEN $3 = 'submitted' THEN now() ELSE submissions.submitted_at END,
               notes = COALESCE($4, submissions.notes),
               updated_at = now()
         RETURNING *`,
        [req.params.id, user.id, status, req.body.notes ?? null],
      );
      res.json({ submission: rows[0] });
    }),
  );

  router.get(
    '/:id/submissions',
    requireRole('instructor', 'admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const assignment = await db.query<{ id: string; course_id: string }>('SELECT id, course_id FROM assignments WHERE id = $1', [
        req.params.id,
      ]);
      if (assignment.rows.length === 0) throw notFound('Assignment not found');
      const course = await getCourseOr404(db, assignment.rows[0].course_id);
      assertCanManageCourse(req.user!, course);
      const { rows } = await db.query(
        `SELECT u.id AS student_id, u.full_name, u.email, s.student_number,
                sub.id AS submission_id, sub.status, sub.submitted_at, sub.notes, sub.grade, sub.feedback
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         LEFT JOIN students s ON s.user_id = u.id
         LEFT JOIN submissions sub ON sub.assignment_id = $1 AND sub.student_id = u.id
         WHERE e.course_id = $2 AND e.status != 'dropped'
         ORDER BY u.full_name`,
        [req.params.id, course.id],
      );
      res.json({ submissions: rows });
    }),
  );

  router.patch(
    '/submissions/:id/grade',
    requireRole('instructor', 'admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(z.object({ grade: z.number().min(0).max(1000), feedback: z.string().trim().max(5000).optional() })),
    asyncHandler(async (req, res) => {
      const sub = await db.query<{ id: string; student_id: string; assignment_id: string }>(
        'SELECT id, student_id, assignment_id FROM submissions WHERE id = $1',
        [req.params.id],
      );
      if (sub.rows.length === 0) throw notFound('Submission not found');
      const assignment = await db.query<{ course_id: string; title: string }>('SELECT course_id, title FROM assignments WHERE id = $1', [
        sub.rows[0].assignment_id,
      ]);
      const course = await getCourseOr404(db, assignment.rows[0].course_id);
      assertCanManageCourse(req.user!, course);
      await db.query(
        "UPDATE submissions SET grade = $1, feedback = COALESCE($2, feedback), status = 'graded', updated_at = now() WHERE id = $3",
        [req.body.grade, req.body.feedback ?? null, req.params.id],
      );
      await notifications.create(db, {
        userId: sub.rows[0].student_id,
        type: 'assignment.graded',
        title: `Assignment graded: ${assignment.rows[0].title}`,
        body: `You received ${req.body.grade} points${req.body.feedback ? ' — feedback available' : ''}`,
        link: '/assignments',
      });
      res.json({ ok: true });
    }),
  );

  return router;
}
