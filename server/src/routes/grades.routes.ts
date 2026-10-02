import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { getCourseOr404, assertCanManageCourse } from '../services/access.js';
import { notifications } from '../services/notifications.service.js';
import { gradePointFor, VALID_GRADES } from '../utils/gradeScale.js';
import { computeCgpa, semesterGpas, whatIfCgpa, type GradedCourse } from '../services/cgpa.service.js';
import { unprocessable, notFound, forbidden } from '../utils/errors.js';

export function gradeRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  /** Student: full transcript with per-semester GPA trend, CGPA and credits. */
  router.get(
    '/me',
    requireRole('student'),
    asyncHandler(async (req, res) => {
      const rows = await db.query<{
        course_code: string;
        course_title: string;
        credits: number;
        letter: string;
        points: number;
        semester_name: string;
        session_start: string | null;
      }>(
        `SELECT c.code AS course_code, c.title AS course_title, c.credits, g.letter, g.grade_point::float8 AS points,
                COALESCE(s.name, 'Unassigned') AS semester_name, s.start_date AS session_start
         FROM grades g
         JOIN enrollments e ON e.id = g.enrollment_id
         JOIN courses c ON c.id = e.course_id
         LEFT JOIN academic_sessions s ON s.id = c.session_id
         WHERE e.student_id = $1
         ORDER BY s.start_date ASC NULLS LAST, c.code ASC`,
        [req.user!.id],
      );
      const courses: GradedCourse[] = rows.rows.map((r) => ({
        courseCode: r.course_code,
        courseTitle: r.course_title,
        credits: r.credits,
        letter: r.letter,
        points: r.points,
        semesterName: r.semester_name,
      }));
      const totals = computeCgpa(courses);
      const semesters = semesterGpas(courses);
      // Count credits currently in progress (enrolled, not yet graded).
      const inProgress = await db.query<{ credits: number; courses: number }>(
        `SELECT COALESCE(sum(c.credits), 0)::int AS credits, count(*)::int AS courses
         FROM enrollments e JOIN courses c ON c.id = e.course_id
         WHERE e.student_id = $1 AND e.status = 'active' AND NOT EXISTS (SELECT 1 FROM grades g WHERE g.enrollment_id = e.id)`,
        [req.user!.id],
      );
      res.json({
        courses,
        cgpa: totals.cgpa,
        totalCredits: totals.totalCredits,
        earnedCredits: totals.earnedCredits,
        semesters,
        inProgressCredits: inProgress.rows[0].credits,
        inProgressCourses: inProgress.rows[0].courses,
      });
    }),
  );

  /** Deterministic what-if CGPA projection. */
  router.post(
    '/what-if',
    requireRole('student'),
    validateBody(
      z.object({
        hypothetical: z
          .array(
            z.object({
              courseId: z.string().uuid(),
              letter: z.enum(VALID_GRADES as [string, ...string[]]),
            }),
          )
          .min(1)
          .max(20),
      }),
    ),
    asyncHandler(async (req, res) => {
      const gradedRows = await db.query<{
        course_id: string;
        course_code: string;
        course_title: string;
        credits: number;
        letter: string;
        points: number;
        semester_name: string;
      }>(
        `SELECT c.id AS course_id, c.code AS course_code, c.title AS course_title, c.credits, g.letter, g.grade_point::float8 AS points,
                COALESCE(s.name, 'Unassigned') AS semester_name
         FROM grades g
         JOIN enrollments e ON e.id = g.enrollment_id
         JOIN courses c ON c.id = e.course_id
         LEFT JOIN academic_sessions s ON s.id = c.session_id
         WHERE e.student_id = $1`,
        [req.user!.id],
      );
      const graded: GradedCourse[] = gradedRows.rows.map((r) => ({
        courseCode: r.course_code,
        courseTitle: r.course_title,
        credits: r.credits,
        letter: r.letter,
        points: r.points,
        semesterName: r.semester_name,
      }));

      const hypothetical: Array<{ courseCode: string; courseTitle: string; credits: number; semesterName: string; letter: string; points: number }> = [];
      for (const item of req.body.hypothetical) {
        const courseRow = await db.query<{ id: string; code: string; title: string; credits: number; instructor_id: string | null }>(
          `SELECT c.id, c.code, c.title, c.credits FROM courses c
           JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1
           WHERE c.id = $2`,
          [req.user!.id, item.courseId],
        );
        if (courseRow.rows.length === 0) throw forbidden('You can only project grades for courses you are enrolled in');
        const points = gradePointFor(item.letter);
        if (points === null) throw unprocessable(`Unknown grade letter: ${item.letter}`);
        const c = courseRow.rows[0];
        hypothetical.push({
          courseCode: c.code,
          courseTitle: c.title,
          credits: c.credits,
          semesterName: 'Projected',
          letter: item.letter,
          points,
        });
      }

      res.json(whatIfCgpa(graded, hypothetical));
    }),
  );

  /** Instructor/admin: assign a final letter grade for a student's enrollment. */
  router.post(
    '/',
    requireAuth,
    validateBody(
      z.object({
        enrollmentId: z.string().uuid(),
        letter: z.enum(VALID_GRADES as [string, ...string[]]),
      }),
    ),
    asyncHandler(async (req, res) => {
      const points = gradePointFor(req.body.letter);
      if (points === null) throw unprocessable(`Unknown grade letter: ${req.body.letter}`);
      const enr = await db.query<{ id: string; course_id: string; student_id: string }>('SELECT id, course_id, student_id FROM enrollments WHERE id = $1', [
        req.body.enrollmentId,
      ]);
      if (enr.rows.length === 0) throw notFound('Enrollment not found');
      const course = await getCourseOr404(db, enr.rows[0].course_id);
      assertCanManageCourse(req.user!, course);
      // Personal-course owners may only grade their own enrollment.
      if (course.is_personal === true && enr.rows[0].student_id !== req.user!.id) {
        throw forbidden('You can only set grades on your own enrollment in a personal course');
      }

      await db.query(
        `INSERT INTO grades (enrollment_id, letter, grade_point, graded_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (enrollment_id) DO UPDATE SET letter = $2, grade_point = $3, graded_by = $4, updated_at = now()`,
        [req.body.enrollmentId, req.body.letter, points, req.user!.id],
      );
      await notifications.create(db, {
        userId: enr.rows[0].student_id,
        type: 'grade.posted',
        title: `Grade posted for ${course.code}`,
        body: `You received a ${req.body.letter} (${points.toFixed(1)} grade points) in ${course.title}.`,
        link: '/grades',
      });
      res.status(201).json({ ok: true });
    }),
  );

  return router;
}
