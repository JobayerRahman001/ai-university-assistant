import type { DbAdapter } from '../db/adapter.js';
import { forbidden, notFound } from '../utils/errors.js';
import type { AuthUser } from '../types.js';

export interface CourseRow {
  id: string;
  code: string;
  title: string;
  credits: number;
  description: string | null;
  syllabus: string | null;
  schedule: unknown;
  department_id: string | null;
  department_name: string | null;
  instructor_id: string | null;
  instructor_name: string | null;
  session_id: string | null;
  session_name: string | null;
  is_current_session: boolean;
  is_personal?: boolean;
  owner_id?: string | null;
  university_id?: string | null;
  created_at: string;
}

export const COURSE_SELECT = `
  SELECT c.*, d.name AS department_name,
         u.full_name AS instructor_name,
         s.name AS session_name, s.is_current AS is_current_session
  FROM courses c
  LEFT JOIN departments d ON d.id = c.department_id
  LEFT JOIN users u ON u.id = c.instructor_id
  LEFT JOIN academic_sessions s ON s.id = c.session_id
`;

export async function getCourseOr404(db: DbAdapter, courseId: string): Promise<CourseRow> {
  const { rows } = await db.query<CourseRow>(`${COURSE_SELECT} WHERE c.id = $1`, [courseId]);
  if (rows.length === 0) throw notFound('Course not found');
  return rows[0];
}

export function canManageCourse(user: AuthUser, course: CourseRow): boolean {
  if (user.role === 'admin') return true;
  // Personal courses belong to the student who created them.
  if (course.is_personal === true && course.owner_id === user.id) return true;
  return user.role === 'instructor' && course.instructor_id === user.id;
}

export function assertCanManageCourse(user: AuthUser, course: CourseRow): void {
  if (!canManageCourse(user, course)) {
    throw forbidden('Only the course instructor or an administrator can perform this action');
  }
}

export async function assertEnrolled(db: DbAdapter, userId: string, courseId: string): Promise<void> {
  const { rows } = await db.query(
    "SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2 AND status != 'dropped'",
    [userId, courseId],
  );
  if (rows.length === 0) {
    throw forbidden('You are not enrolled in this course');
  }
}

export async function isEnrolled(db: DbAdapter, userId: string, courseId: string): Promise<boolean> {
  const { rows } = await db.query("SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2 AND status != 'dropped'", [
    userId,
    courseId,
  ]);
  return rows.length > 0;
}
