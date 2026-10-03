import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { parsePagination, pageMeta } from '../utils/pagination.js';
import { audit } from '../services/audit.js';
import { COURSE_SELECT, assertCanManageCourse, canManageCourse, getCourseOr404 } from '../services/access.js';
import { conflict, forbidden, notFound } from '../utils/errors.js';

const courseSchema = z.object({
  code: z.string().trim().min(2).max(20).toUpperCase(),
  title: z.string().trim().min(3).max(150),
  credits: z.number().int().min(1).max(12),
  description: z.string().trim().max(4000).optional(),
  syllabus: z.string().trim().max(20000).optional(),
  schedule: z
    .object({
      days: z.array(z.string()).optional(),
      time: z.string().max(60).optional(),
      room: z.string().max(60).optional(),
    })
    .optional(),
  departmentId: z.string().uuid().nullable().optional(),
  sessionId: z.string().uuid().nullable().optional(),
  instructorId: z.string().uuid().nullable().optional(),
});

export function courseRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    validateQuery(
      z.object({
        scope: z.enum(['enrolled', 'teaching', 'all']).optional(),
        q: z.string().trim().max(100).optional(),
        sessionId: z.string().uuid().optional(),
        departmentId: z.string().uuid().optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    ),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const { page, limit, offset } = parsePagination(req);
      const params: unknown[] = [];
      let base: string;

      if (user.role === 'student') {
        const scope = req.query.scope === 'all' ? 'all' : 'enrolled';
        if (scope === 'enrolled') {
          base = `${COURSE_SELECT} JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'`;
          params.push(user.id);
        } else {
          // Browsing never exposes other students' personal courses.
          base = `${COURSE_SELECT} WHERE (c.is_personal = false OR c.owner_id = $1)`;
          params.push(user.id);
        }
      } else if (user.role === 'instructor') {
        const scope = req.query.scope === 'all' ? 'all' : 'teaching';
        if (scope === 'teaching') {
          base = `${COURSE_SELECT} WHERE c.instructor_id = $1`;
          params.push(user.id);
        } else {
          base = `${COURSE_SELECT} WHERE (c.is_personal = false OR c.owner_id = $1)`;
          params.push(user.id);
        }
      } else {
        base = `${COURSE_SELECT} WHERE 1=1`;
      }

      if (req.query.q) {
        params.push(`%${req.query.q}%`);
        base += ` AND (c.code ILIKE $${params.length} OR c.title ILIKE $${params.length})`;
      }
      if (req.query.sessionId) {
        params.push(req.query.sessionId);
        base += ` AND c.session_id = $${params.length}`;
      }
      if (req.query.departmentId) {
        params.push(req.query.departmentId);
        base += ` AND c.department_id = $${params.length}`;
      }

      const countSql = `SELECT count(*)::int AS count FROM (${base}) AS q`;
      const count = await db.query<{ count: number }>(countSql, params);
      params.push(limit, offset);
      const rows = await db.query(`${base} ORDER BY c.code LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
      res.json({ courses: rows.rows, meta: pageMeta(page, limit, count.rows[0].count) });
    }),
  );

  router.post(
    '/',
    requireAuth,
    validateBody(courseSchema),
    asyncHandler(async (req, res) => {
      const body = req.body;
      const user = req.user!;

      // Students create PERSONAL courses: no instructor, no session, auto-enrolled,
      // scoped to their university. Ownership is derived server-side, never from the client.
      if (user.role === 'student') {
        const dup = await db.query('SELECT id FROM courses WHERE code = $1 AND is_personal = true AND owner_id = $2', [
          body.code,
          user.id,
        ]);
        if (dup.rows.length > 0) throw conflict(`You already have a personal course with code ${body.code}`);
        const uni = await db.query<{ university_id: string | null }>('SELECT university_id FROM users WHERE id = $1', [user.id]);
        const created = await db.transaction(async (tx) => {
          const { rows } = await tx.query<{ id: string }>(
            `INSERT INTO courses (code, title, credits, description, syllabus, schedule, instructor_id, session_id, university_id, is_personal, owner_id)
             VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, $7, true, $8) RETURNING *`,
            [
              body.code,
              body.title,
              body.credits,
              body.description ?? null,
              body.syllabus ?? null,
              body.schedule ? JSON.stringify(body.schedule) : null,
              uni.rows[0]?.university_id ?? null,
              user.id,
            ],
          );
          const course = rows[0];
          await tx.query('INSERT INTO enrollments (student_id, course_id) VALUES ($1, $2)', [user.id, course.id]);
          return course;
        });
        await audit(db, user.id, 'course.create_personal', 'course', created.id, { code: body.code }, req.ip);
        res.status(201).json({ course: created });
        return;
      }

      const instructorId = body.instructorId ?? (user.role === 'instructor' ? user.id : null);
      if (user.role === 'instructor' && body.instructorId && body.instructorId !== user.id) {
        throw forbidden('Instructors can only create courses assigned to themselves');
      }
      if (body.code) {
        const dup = await db.query('SELECT id FROM courses WHERE code = $1 AND session_id IS NOT DISTINCT FROM $2', [
          body.code,
          body.sessionId ?? null,
        ]);
        if (dup.rows.length > 0) throw conflict(`Course ${body.code} already exists${body.sessionId ? ' in this session' : ''}`);
      }
      const uni = await db.query<{ university_id: string | null }>('SELECT university_id FROM users WHERE id = $1', [user.id]);
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO courses (code, title, credits, description, syllabus, schedule, department_id, instructor_id, session_id, university_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [
          body.code,
          body.title,
          body.credits,
          body.description ?? null,
          body.syllabus ?? null,
          body.schedule ? JSON.stringify(body.schedule) : null,
          body.departmentId ?? null,
          instructorId,
          body.sessionId ?? null,
          body.universityId ?? uni.rows[0]?.university_id ?? null,
        ],
      );
      await audit(db, user.id, 'course.create', 'course', rows[0].id, { code: body.code }, req.ip);
      res.status(201).json({ course: rows[0] });
    }),
  );

  router.get(
    '/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const course = await getCourseOr404(db, req.params.id);
      // Personal courses are hidden from everyone except the owner (and admins).
      if (course.is_personal === true && course.owner_id !== user.id && user.role !== 'admin') {
        throw notFound('Course not found');
      }
      const counts = await db.query<{ students: number; assignments: number; exams: number; documents: number }>(
        `SELECT
           (SELECT count(*)::int FROM enrollments e WHERE e.course_id = $1 AND e.status != 'dropped') AS students,
           (SELECT count(*)::int FROM assignments a WHERE a.course_id = $1) AS assignments,
           (SELECT count(*)::int FROM exams x WHERE x.course_id = $1) AS exams,
           (SELECT count(*)::int FROM documents doc WHERE doc.course_id = $1 AND doc.status = 'ready') AS documents`,
        [course.id],
      );
      let myEnrollment: { id: string; status: string; enrolledAt: string } | null = null;
      if (user.role === 'student') {
        const enr = await db.query<{ id: string; status: string; enrolled_at: string }>(
          'SELECT id, status, enrolled_at FROM enrollments WHERE student_id = $1 AND course_id = $2',
          [user.id, course.id],
        );
        myEnrollment = enr.rows[0] ? { id: enr.rows[0].id, status: enr.rows[0].status, enrolledAt: enr.rows[0].enrolled_at } : null;
      }
      res.json({ course, stats: counts.rows[0], myEnrollment, canManage: canManageCourse(user, course) });
    }),
  );

  router.patch(
    '/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(courseSchema.partial()),
    asyncHandler(async (req, res) => {
      const course = await getCourseOr404(db, req.params.id);
      assertCanManageCourse(req.user!, course);
      const body = req.body;
      const { rows } = await db.query(
        `UPDATE courses SET
           code = COALESCE($1, code), title = COALESCE($2, title), credits = COALESCE($3, credits),
           description = COALESCE($4, description), syllabus = COALESCE($5, syllabus),
           schedule = COALESCE($6, schedule), department_id = COALESCE($7, department_id),
           session_id = COALESCE($8, session_id), updated_at = now()
         WHERE id = $9 RETURNING *`,
        [
          body.code ?? null,
          body.title ?? null,
          body.credits ?? null,
          body.description ?? null,
          body.syllabus ?? null,
          body.schedule ? JSON.stringify(body.schedule) : null,
          body.departmentId ?? null,
          body.sessionId ?? null,
          course.id,
        ],
      );
      if (body.instructorId) {
        await db.query('UPDATE courses SET instructor_id = $1 WHERE id = $2', [body.instructorId, course.id]);
      }
      await audit(db, req.user!.id, 'course.update', 'course', course.id, undefined, req.ip);
      res.json({ course: rows[0] });
    }),
  );

  router.delete(
    '/:id',
    requireRole('admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const result = await db.query('DELETE FROM courses WHERE id = $1 RETURNING id', [req.params.id]);
      if (result.rows.length === 0) throw notFound('Course not found');
      await audit(db, req.user!.id, 'course.delete', 'course', req.params.id, undefined, req.ip);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/:id/enroll',
    requireRole('student'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const course = await getCourseOr404(db, req.params.id);
      // Personal courses are hidden from everyone except the owner — enrollment
      // is the gate for every downstream read path, so block it here (404).
      if (course.is_personal === true && course.owner_id !== req.user!.id && req.user!.role !== 'admin') {
        throw notFound('Course not found');
      }
      const existing = await db.query('SELECT id, status FROM enrollments WHERE student_id = $1 AND course_id = $2', [
        req.user!.id,
        course.id,
      ]);
      if (existing.rows.length > 0) {
        if (existing.rows[0].status !== 'dropped') throw conflict('You are already enrolled in this course');
        await db.query("UPDATE enrollments SET status = 'active', enrolled_at = now() WHERE id = $1", [existing.rows[0].id]);
      } else {
        await db.query('INSERT INTO enrollments (student_id, course_id) VALUES ($1, $2)', [req.user!.id, course.id]);
      }
      res.status(201).json({ ok: true });
    }),
  );

  router.delete(
    '/:id/enroll',
    requireRole('student'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const result = await db.query(
        "UPDATE enrollments SET status = 'dropped' WHERE student_id = $1 AND course_id = $2 RETURNING id",
        [req.user!.id, req.params.id],
      );
      if (result.rows.length === 0) throw notFound('Enrollment not found');
      res.json({ ok: true });
    }),
  );

  router.get(
    '/:id/students',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const course = await getCourseOr404(db, req.params.id);
      if (req.user!.role === 'student') throw forbidden('Only instructors and administrators can view the course roster');
      assertCanManageCourse(req.user!, course);
      const { rows } = await db.query(
        `SELECT u.id, u.full_name, u.email, s.student_number, e.enrolled_at, e.status AS enrollment_status,
                g.letter AS grade,
                ROUND(
                  CASE WHEN count(att.id) = 0 THEN NULL
                       ELSE 100.0 * count(att.id) FILTER (WHERE att.status IN ('present','late','excused')) / count(att.id)
                  END
                , 1) AS attendance_percent
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         LEFT JOIN students s ON s.user_id = u.id
         LEFT JOIN grades g ON g.enrollment_id = e.id
         LEFT JOIN attendance att ON att.course_id = e.course_id AND att.student_id = u.id
         WHERE e.course_id = $1 AND e.status != 'dropped'
         GROUP BY u.id, s.student_number, e.enrolled_at, e.status, g.letter
         ORDER BY u.full_name`,
        [course.id],
      );
      res.json({ students: rows });
    }),
  );

  return router;
}
