import { Router } from 'express';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { config } from '../config.js';
import { notifications } from '../services/notifications.service.js';

export function dashboardRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const user = req.user!;
      if (user.role === 'student') return res.json(await studentDashboard(db, user.id, user.name));
      if (user.role === 'instructor') return res.json(await instructorDashboard(db, user.id, user.name));
      return res.json(await adminDashboard(db, user.name));
    }),
  );

  return router;
}

async function currentSession(db: DbAdapter) {
  const { rows } = await db.query<{ id: string; name: string; start_date: string | null; end_date: string | null }>(
    'SELECT id, name, start_date, end_date FROM academic_sessions WHERE is_current = true LIMIT 1',
  );
  return rows[0] ?? null;
}

/** Lazily syncs deadline reminders (due within 3 days, not yet submitted). */
async function syncDeadlineNotifications(db: DbAdapter, userId: string): Promise<void> {
  const assignments = await db.query<{ id: string; title: string; due_at: string; course_code: string }>(
    `SELECT a.id, a.title, a.due_at, c.code AS course_code
     FROM assignments a
     JOIN courses c ON c.id = a.course_id
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
     LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1
     WHERE a.due_at IS NOT NULL
       AND a.due_at BETWEEN now() AND now() + interval '3 days'
       AND (s.status IS NULL OR s.status IN ('not_started', 'in_progress'))`,
    [userId],
  );
  for (const a of assignments.rows) {
    await notifications.createOnce(db, {
      userId,
      type: 'assignment.deadline',
      title: `Due soon: ${a.title}`,
      body: `${a.course_code} — deadline ${new Date(a.due_at).toLocaleString()}`,
      link: '/assignments',
    });
  }
  const exams = await db.query<{ id: string; title: string; exam_date: string; course_code: string }>(
    `SELECT x.id, x.title, x.exam_date, c.code AS course_code
     FROM exams x
     JOIN courses c ON c.id = x.course_id
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
     WHERE x.exam_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 3`,
    [userId],
  );
  for (const x of exams.rows) {
    await notifications.createOnce(db, {
      userId,
      type: 'exam.reminder',
      title: `Exam coming up: ${x.title}`,
      body: `${x.course_code} — ${new Date(x.exam_date).toLocaleDateString()}`,
      link: '/exams',
    });
  }
}

async function studentDashboard(db: DbAdapter, userId: string, name: string) {
  await syncDeadlineNotifications(db, userId);

  const session = await currentSession(db);
  const courses = await db.query<{ id: string; code: string; title: string; credits: number; instructor_name: string | null; schedule: unknown }>(
    `SELECT c.id, c.code, c.title, c.credits, u.full_name AS instructor_name, c.schedule
     FROM enrollments e JOIN courses c ON c.id = e.course_id LEFT JOIN users u ON u.id = c.instructor_id
     WHERE e.student_id = $1 AND e.status = 'active' ORDER BY c.code`,
    [userId],
  );
  const upcomingAssignments = await db.query<{ id: string; title: string; due_at: string; course_code: string; submission_status: string | null }>(
    `SELECT a.id, a.title, a.due_at, c.code AS course_code, s.status AS submission_status
     FROM assignments a
     JOIN courses c ON c.id = a.course_id
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
     LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1
     WHERE a.due_at >= now() AND (s.status IS NULL OR s.status IN ('not_started','in_progress'))
     ORDER BY a.due_at ASC LIMIT 5`,
    [userId],
  );
  const upcomingExams = await db.query<{ id: string; title: string; exam_date: string; start_time: string | null; room: string | null; course_code: string }>(
    `SELECT x.id, x.title, x.exam_date, x.start_time, x.room, c.code AS course_code
     FROM exams x JOIN courses c ON c.id = x.course_id
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
     WHERE x.exam_date >= CURRENT_DATE ORDER BY x.exam_date ASC LIMIT 5`,
    [userId],
  );
  const overdue = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count
     FROM assignments a
     JOIN courses c ON c.id = a.course_id
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
     LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1
     WHERE a.due_at < now() AND (s.status IS NULL OR s.status IN ('not_started','in_progress'))`,
    [userId],
  );
  const attendance = await db.query<{ status: string; course_id: string }>(
    `SELECT a.status, a.course_id FROM attendance a
     WHERE a.student_id = $1
       AND a.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $1 AND status != 'dropped')`,
    [userId],
  );
  const presentCount = attendance.rows.filter((r) => r.status !== 'absent').length;
  const attendancePercent = attendance.rows.length > 0 ? Math.round((presentCount / attendance.rows.length) * 1000) / 10 : null;

  const grades = await db.query<{ credits: number; points: number; course_code: string; semester_name: string }>(
    `SELECT c.credits, g.grade_point::float8 AS points, c.code AS course_code, COALESCE(s.name, 'Other') AS semester_name
     FROM grades g
     JOIN enrollments e ON e.id = g.enrollment_id
     JOIN courses c ON c.id = e.course_id
     LEFT JOIN academic_sessions s ON s.id = c.session_id
     WHERE e.student_id = $1`,
    [userId],
  );
  const totalPoints = grades.rows.reduce((acc, g) => acc + g.credits * g.points, 0);
  const gradedCredits = grades.rows.reduce((acc, g) => acc + g.credits, 0);
  const inProgress = await db.query<{ credits: number }>(
    `SELECT COALESCE(sum(c.credits), 0)::int AS credits
     FROM enrollments e JOIN courses c ON c.id = e.course_id
     WHERE e.student_id = $1 AND e.status = 'active' AND NOT EXISTS (SELECT 1 FROM grades g WHERE g.enrollment_id = e.id)`,
    [userId],
  );
  const cgpa = gradedCredits > 0 ? Math.round((totalPoints / gradedCredits) * 100) / 100 : null;

  const announcements = await db.query<{ id: string; title: string; body: string; created_at: string; course_code: string | null; author_name: string | null }>(
    `SELECT a.id, a.title, a.body, a.created_at, c.code AS course_code, u.full_name AS author_name
     FROM announcements a
     LEFT JOIN courses c ON c.id = a.course_id
     LEFT JOIN users u ON u.id = a.author_id
     WHERE a.course_id IS NULL OR a.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $1 AND status != 'dropped')
     ORDER BY a.created_at DESC LIMIT 5`,
    [userId],
  );
  const recentAi = await db.query<{ id: string; title: string; mode: string; updated_at: string }>(
    'SELECT id, title, mode, updated_at FROM conversations WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 3',
    [userId],
  );
  const studyProgress = await db.query<{ active_plans: number; completed_tasks: number; total_tasks: number; planned_hours: number }>(
    `SELECT
       (SELECT count(*)::int FROM study_plans WHERE user_id = $1 AND status = 'active') AS active_plans,
       (SELECT count(*)::int FROM study_tasks t JOIN study_plans p ON p.id = t.plan_id WHERE p.user_id = $1 AND t.status = 'completed') AS completed_tasks,
       (SELECT count(*)::int FROM study_tasks t JOIN study_plans p ON p.id = t.plan_id WHERE p.user_id = $1) AS total_tasks,
       (SELECT COALESCE(sum(t.hours), 0)::float8 FROM study_tasks t JOIN study_plans p ON p.id = t.plan_id WHERE p.user_id = $1 AND t.status = 'completed') AS planned_hours`,
    [userId],
  );

  return {
    role: 'student',
    name,
    session: session?.name ?? null,
    courses: courses.rows,
    upcomingAssignments: upcomingAssignments.rows,
    upcomingExams: upcomingExams.rows,
    overdueCount: overdue.rows[0].count,
    attendancePercent,
    cgpa,
    gradedCredits,
    inProgressCredits: inProgress.rows[0].credits,
    announcements: announcements.rows,
    recentAi: recentAi.rows,
    studyProgress: studyProgress.rows[0],
  };
}

async function instructorDashboard(db: DbAdapter, userId: string, name: string) {
  const courses = await db.query<{ id: string; code: string; title: string; students: number; assignments: number; documents: number }>(
    `SELECT c.id, c.code, c.title,
            (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id AND e.status != 'dropped') AS students,
            (SELECT count(*)::int FROM assignments a WHERE a.course_id = c.id) AS assignments,
            (SELECT count(*)::int FROM documents d WHERE d.course_id = c.id AND d.status = 'ready') AS documents
     FROM courses c WHERE c.instructor_id = $1 ORDER BY c.code`,
    [userId],
  );
  const upcomingAssignments = await db.query<{ id: string; title: string; due_at: string; course_code: string; submitted: number; total_students: number }>(
    `SELECT a.id, a.title, a.due_at, c.code AS course_code,
            (SELECT count(*)::int FROM submissions s WHERE s.assignment_id = a.id AND s.status IN ('submitted','graded')) AS submitted,
            (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id AND e.status != 'dropped') AS total_students
     FROM assignments a JOIN courses c ON c.id = a.course_id
     WHERE c.instructor_id = $1 AND a.due_at >= now() ORDER BY a.due_at ASC LIMIT 5`,
    [userId],
  );
  const upcomingExams = await db.query<{ id: string; title: string; exam_date: string; course_code: string }>(
    `SELECT x.id, x.title, x.exam_date, c.code AS course_code
     FROM exams x JOIN courses c ON c.id = x.course_id
     WHERE c.instructor_id = $1 AND x.exam_date >= CURRENT_DATE ORDER BY x.exam_date ASC LIMIT 5`,
    [userId],
  );
  const ungraded = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM submissions s
     JOIN assignments a ON a.id = s.assignment_id
     JOIN courses c ON c.id = a.course_id
     WHERE c.instructor_id = $1 AND s.status = 'submitted'`,
    [userId],
  );
  const announcements = await db.query<{ id: string; title: string; created_at: string; course_code: string | null }>(
    `SELECT a.id, a.title, a.created_at, c.code AS course_code
     FROM announcements a LEFT JOIN courses c ON c.id = a.course_id
     WHERE a.author_id = $1 ORDER BY a.created_at DESC LIMIT 5`,
    [userId],
  );

  return {
    role: 'instructor',
    name,
    courses: courses.rows,
    upcomingAssignments: upcomingAssignments.rows,
    upcomingExams: upcomingExams.rows,
    ungradedCount: ungraded.rows[0].count,
    announcements: announcements.rows,
  };
}

async function adminDashboard(db: DbAdapter, name: string) {
  const totals = await db.query<{
    students: number;
    instructors: number;
    courses: number;
    documents: number;
    documents_ready: number;
    active_users: number;
  }>(
    `SELECT
       (SELECT count(*)::int FROM users WHERE role = 'student') AS students,
       (SELECT count(*)::int FROM users WHERE role = 'instructor') AS instructors,
       (SELECT count(*)::int FROM courses) AS courses,
       (SELECT count(*)::int FROM documents) AS documents,
       (SELECT count(*)::int FROM documents WHERE status = 'ready') AS documents_ready,
       (SELECT count(*)::int FROM users WHERE is_active = true) AS active_users`,
  );
  const aiUsage = await db.query<{ chats: number; quizzes: number; flashcards: number; plans: number }>(
    `SELECT
       (SELECT count(*)::int FROM messages WHERE role = 'user') AS chats,
       (SELECT count(*)::int FROM quizzes) AS quizzes,
       (SELECT count(*)::int FROM flashcards) AS flashcards,
       (SELECT count(*)::int FROM study_plans) AS plans`,
  );
  const recentActivity = await db.query<{ id: number; action: string; entity: string | null; created_at: string; user_name: string | null }>(
    `SELECT l.id, l.action, l.entity, l.created_at, u.full_name AS user_name
     FROM audit_logs l LEFT JOIN users u ON u.id = l.user_id
     ORDER BY l.created_at DESC LIMIT 12`,
  );
  const usersByRole = await db.query<{ role: string; count: number }>('SELECT role, count(*)::int AS count FROM users GROUP BY role');
  const docsByStatus = await db.query<{ status: string; count: number }>('SELECT status, count(*)::int AS count FROM documents GROUP BY status');
  const enrollmentTrend = await db.query<{ code: string; students: number }>(
    `SELECT c.code, count(e.id)::int AS students FROM courses c
     LEFT JOIN enrollments e ON e.course_id = c.id AND e.status != 'dropped'
     GROUP BY c.id ORDER BY students DESC LIMIT 8`,
  );
  const aiByDay = await db.query<{ day: string; count: number }>(
    `SELECT to_char(created_at::date, 'YYYY-MM-DD') AS day, count(*)::int AS count
     FROM messages WHERE role = 'user' AND created_at >= now() - interval '14 days'
     GROUP BY created_at::date ORDER BY day`,
  );
  const session = await currentSession(db);

  return {
    role: 'admin',
    name,
    totals: totals.rows[0],
    aiUsage: aiUsage.rows[0],
    recentActivity: recentActivity.rows,
    usersByRole: usersByRole.rows,
    docsByStatus: docsByStatus.rows,
    enrollmentTrend: enrollmentTrend.rows,
    aiByDay: aiByDay.rows,
    session: session?.name ?? null,
    systemHealth: {
      nodeVersion: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      database: config.databaseUrl ? 'postgresql' : 'embedded-pglite',
    },
  };
}
