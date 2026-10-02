import { Router } from 'express';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function analyticsRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/student',
    requireRole('student'),
    asyncHandler(async (req, res) => {
      const userId = req.user!.id;

      const gpaTrend = await db.query<{ semester_name: string; gpa: number; credits: number }>(
        `SELECT COALESCE(s.name, 'Other') AS semester_name,
                ROUND(sum(c.credits * g.grade_point) / NULLIF(sum(c.credits), 0), 2)::float8 AS gpa,
                sum(c.credits)::int AS credits
         FROM grades g
         JOIN enrollments e ON e.id = g.enrollment_id
         JOIN courses c ON c.id = e.course_id
         LEFT JOIN academic_sessions s ON s.id = c.session_id
         WHERE e.student_id = $1
         GROUP BY s.name, s.start_date, s.id
         ORDER BY s.start_date ASC NULLS LAST`,
        [userId],
      );
      const attendanceByCourse = await db.query<{ course_code: string; percent: number; total: number }>(
        `SELECT c.code AS course_code,
                ROUND(100.0 * count(*) FILTER (WHERE a.status IN ('present','late','excused')) / NULLIF(count(*), 0), 1)::float8 AS percent,
                count(*)::int AS total
         FROM attendance a
         JOIN courses c ON c.id = a.course_id
         WHERE a.student_id = $1
           AND a.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $1 AND status != 'dropped')
         GROUP BY c.id, c.code ORDER BY c.code`,
        [userId],
      );
      const assignmentCompletion = await db.query<{ course_code: string; submitted: number; total: number }>(
        `SELECT c.code AS course_code,
                count(s.id) FILTER (WHERE s.status IN ('submitted','graded'))::int AS submitted,
                count(a.id)::int AS total
         FROM assignments a
         JOIN courses c ON c.id = a.course_id
         JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
         LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1
         GROUP BY c.id, c.code ORDER BY c.code`,
        [userId],
      );
      const quizPerformance = await db.query<{ score: number; total: number; submitted_at: string }>(
        `SELECT qa.score, qa.total, qa.submitted_at
         FROM quiz_attempts qa
         WHERE qa.user_id = $1
         ORDER BY qa.submitted_at DESC LIMIT 10`,
        [userId],
      );
      const studyHours = await db.query<{ day: string; hours: number }>(
        `SELECT to_char(t.task_date, 'YYYY-MM-DD') AS day, sum(t.hours)::float8 AS hours
         FROM study_tasks t JOIN study_plans p ON p.id = t.plan_id
         WHERE p.user_id = $1 AND t.status = 'completed' AND t.task_date >= CURRENT_DATE - 14
         GROUP BY t.task_date ORDER BY day`,
        [userId],
      );
      const creditProgress = await db.query<{ earned: number; in_progress: number }>(
        `SELECT
           COALESCE((SELECT sum(c.credits)::int FROM grades g JOIN enrollments e ON e.id = g.enrollment_id JOIN courses c ON c.id = e.course_id WHERE e.student_id = $1), 0) AS earned,
           COALESCE((SELECT sum(c.credits)::int FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = $1 AND e.status = 'active' AND NOT EXISTS (SELECT 1 FROM grades g WHERE g.enrollment_id = e.id)), 0) AS in_progress`,
        [userId],
      );

      res.json({
        gpaTrend: gpaTrend.rows,
        attendanceByCourse: attendanceByCourse.rows,
        assignmentCompletion: assignmentCompletion.rows,
        quizPerformance: quizPerformance.rows.reverse(),
        studyHours: studyHours.rows,
        creditProgress: creditProgress.rows[0],
      });
    }),
  );

  router.get(
    '/instructor',
    requireRole('instructor'),
    asyncHandler(async (req, res) => {
      const instructorId = req.user!.id;
      const attendanceByCourse = await db.query<{ course_code: string; percent: number }>(
        `SELECT c.code AS course_code,
                ROUND(100.0 * count(*) FILTER (WHERE a.status IN ('present','late','excused')) / NULLIF(count(*), 0), 1)::float8 AS percent
         FROM attendance a JOIN courses c ON c.id = a.course_id
         WHERE c.instructor_id = $1 GROUP BY c.id, c.code ORDER BY c.code`,
        [instructorId],
      );
      const assignmentCompletion = await db.query<{ course_code: string; assignment_title: string; submitted: number; total_students: number }>(
        `SELECT c.code AS course_code, a.title AS assignment_title,
                (SELECT count(*)::int FROM submissions s WHERE s.assignment_id = a.id AND s.status IN ('submitted','graded')) AS submitted,
                (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id AND e.status != 'dropped') AS total_students
         FROM assignments a JOIN courses c ON c.id = a.course_id
         WHERE c.instructor_id = $1 ORDER BY a.due_at DESC LIMIT 15`,
        [instructorId],
      );
      const gradeDistribution = await db.query<{ letter: string; count: number }>(
        `SELECT g.letter, count(*)::int AS count
         FROM grades g
         JOIN enrollments e ON e.id = g.enrollment_id
         JOIN courses c ON c.id = e.course_id
         WHERE c.instructor_id = $1
         GROUP BY g.letter ORDER BY g.letter`,
        [instructorId],
      );
      const courseSizes = await db.query<{ course_code: string; students: number }>(
        `SELECT c.code AS course_code, count(e.id)::int AS students
         FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id AND e.status != 'dropped'
         WHERE c.instructor_id = $1 GROUP BY c.id, c.code ORDER BY c.code`,
        [instructorId],
      );

      res.json({
        attendanceByCourse: attendanceByCourse.rows,
        assignmentCompletion: assignmentCompletion.rows,
        gradeDistribution: gradeDistribution.rows,
        courseSizes: courseSizes.rows,
      });
    }),
  );

  router.get(
    '/admin',
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      const usersByRole = await db.query<{ role: string; count: number }>('SELECT role, count(*)::int AS count FROM users GROUP BY role');
      const docsByStatus = await db.query<{ status: string; count: number }>('SELECT status, count(*)::int AS count FROM documents GROUP BY status');
      const aiByDay = await db.query<{ day: string; count: number }>(
        `SELECT to_char(created_at::date, 'YYYY-MM-DD') AS day, count(*)::int AS count
         FROM messages WHERE role = 'user' AND created_at >= now() - interval '14 days'
         GROUP BY created_at::date ORDER BY day`,
      );
      const enrollmentTrend = await db.query<{ code: string; students: number }>(
        `SELECT c.code, count(e.id)::int AS students FROM courses c
         LEFT JOIN enrollments e ON e.course_id = c.id AND e.status != 'dropped'
         GROUP BY c.id ORDER BY students DESC LIMIT 10`,
      );
      const documentsByCourse = await db.query<{ course_code: string; documents: number }>(
        `SELECT COALESCE(c.code, 'Unassigned') AS course_code, count(d.id)::int AS documents
         FROM documents d LEFT JOIN courses c ON c.id = d.course_id
         GROUP BY c.code ORDER BY documents DESC LIMIT 10`,
      );

      res.json({
        usersByRole: usersByRole.rows,
        docsByStatus: docsByStatus.rows,
        aiByDay: aiByDay.rows,
        enrollmentTrend: enrollmentTrend.rows,
        documentsByCourse: documentsByCourse.rows,
      });
    }),
  );

  return router;
}
