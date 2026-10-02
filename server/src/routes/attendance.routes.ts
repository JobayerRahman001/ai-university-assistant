import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { getCourseOr404, assertCanManageCourse, assertEnrolled } from '../services/access.js';
import { attendancePercent, isBelowThreshold, type AttendanceStatus } from '../services/attendance.service.js';
import { notifications } from '../services/notifications.service.js';
import { config } from '../config.js';
import { notFound, forbidden } from '../utils/errors.js';

const recordSchema = z.object({
  courseId: z.string().uuid(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entries: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        status: z.enum(['present', 'absent', 'late', 'excused']),
      }),
    )
    .min(1)
    .max(500),
});

const ATTENDANCE_SELECT = `
  SELECT a.*, u.full_name AS student_name, s.student_number, c.code AS course_code, c.title AS course_title
  FROM attendance a
  JOIN users u ON u.id = a.student_id
  JOIN courses c ON c.id = a.course_id
  LEFT JOIN students s ON s.user_id = u.id
`;

export function attendanceRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  /** Student: own per-course summaries + threshold warnings. */
  router.get(
    '/me',
    requireRole('student'),
    asyncHandler(async (req, res) => {
      const rows = await db.query<{ course_id: string; course_code: string; course_title: string; status: AttendanceStatus }>(
        `SELECT a.course_id, c.code AS course_code, c.title AS course_title, a.status
         FROM attendance a
         JOIN courses c ON c.id = a.course_id
         WHERE a.student_id = $1
           AND a.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $1 AND status != 'dropped')
         ORDER BY c.code`,
        [req.user!.id],
      );
      const byCourse = new Map<string, { courseId: string; courseCode: string; courseTitle: string; counts: Record<AttendanceStatus, number> }>();
      for (const r of rows.rows) {
        let entry = byCourse.get(r.course_id);
        if (!entry) {
          entry = {
            courseId: r.course_id,
            courseCode: r.course_code,
            courseTitle: r.course_title,
            counts: { present: 0, absent: 0, late: 0, excused: 0 },
          };
          byCourse.set(r.course_id, entry);
        }
        entry.counts[r.status] += 1;
      }
      const summaries = [...byCourse.values()].map((c) => {
        const percent = attendancePercent(c.counts as never);
        return {
          ...c,
          percent,
          total: c.counts.present + c.counts.absent + c.counts.late + c.counts.excused,
          belowThreshold: isBelowThreshold(percent, config.attendanceThreshold),
        };
      });
      res.json({ summaries, threshold: config.attendanceThreshold });
    }),
  );

  /** Course-scoped records. Instructors/admins see the whole roster; students only their own rows. */
  router.get(
    '/course/:courseId',
    validateParams(z.object({ courseId: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const user = req.user!;
      const course = await getCourseOr404(db, req.params.courseId);
      const isInstructor = course.instructor_id === user.id;
      if (user.role === 'student') {
        await assertEnrolled(db, user.id, course.id);
        const rows = await db.query(`${ATTENDANCE_SELECT} WHERE a.course_id = $1 AND a.student_id = $2 ORDER BY a.session_date DESC`, [
          course.id,
          user.id,
        ]);
        const counts = { present: 0, absent: 0, late: 0, excused: 0 };
        for (const r of rows.rows as Array<{ status: AttendanceStatus }>) counts[r.status] += 1;
        const percent = attendancePercent(counts);
        res.json({
          records: rows.rows,
          summary: { counts, percent, total: rows.rows.length, belowThreshold: isBelowThreshold(percent, config.attendanceThreshold) },
          threshold: config.attendanceThreshold,
          canManage: false,
        });
        return;
      }
      if (!isInstructor && user.role !== 'admin') throw notFound('Course not found');
      const rows = await db.query(`${ATTENDANCE_SELECT} WHERE a.course_id = $1 ORDER BY a.session_date DESC, u.full_name`, [course.id]);
      res.json({ records: rows.rows, threshold: config.attendanceThreshold, canManage: isInstructor || user.role === 'admin' });
    }),
  );

  /** Course managers (instructors/admins/personal owners) record attendance (upsert). Warns below threshold. */
  router.post(
    '/',
    requireAuth,
    validateBody(recordSchema),
    asyncHandler(async (req, res) => {
      const course = await getCourseOr404(db, req.body.courseId);
      assertCanManageCourse(req.user!, course);
      const { sessionDate } = req.body;

      // Personal-course owners record their own attendance only. Instructors can
      // only record for students actually enrolled in the course.
      let entries: Array<{ studentId: string; status: string }>;
      if (course.is_personal === true) {
        entries = [{ studentId: req.user!.id, status: req.body.entries[0]?.status ?? 'present' }];
      } else {
        entries = req.body.entries;
        for (const entry of entries) {
          const enrolled = await db.query(
            "SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2 AND status != 'dropped'",
            [entry.studentId, course.id],
          );
          if (enrolled.rows.length === 0) throw forbidden('Attendance can only be recorded for enrolled students');
        }
      }

      for (const entry of entries) {
        await db.query(
          `INSERT INTO attendance (course_id, student_id, session_date, status, recorded_by)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (course_id, student_id, session_date) DO UPDATE SET status = $4, recorded_by = $5`,
          [course.id, entry.studentId, sessionDate, entry.status, req.user!.id],
        );
      }

      // Re-evaluate threshold warnings for the affected students.
      let warned = 0;
      for (const entry of entries) {
        const stats = await db.query<{ status: AttendanceStatus }>('SELECT status FROM attendance WHERE course_id = $1 AND student_id = $2', [
          course.id,
          entry.studentId,
        ]);
        const counts = { present: 0, absent: 0, late: 0, excused: 0 };
        for (const r of stats.rows) counts[r.status] += 1;
        const percent = attendancePercent(counts);
        if (isBelowThreshold(percent, config.attendanceThreshold)) {
          const created = await notifications.createOnce(db, {
            userId: entry.studentId,
            type: 'attendance.low',
            title: `Low attendance in ${course.code}`,
            body: `Your attendance is ${percent}% which is below the ${config.attendanceThreshold}% requirement.`,
            link: '/attendance',
          });
          if (created) warned += 1;
        }
      }

      res.status(201).json({ ok: true, recorded: entries.length, warned });
    }),
  );

  return router;
}
