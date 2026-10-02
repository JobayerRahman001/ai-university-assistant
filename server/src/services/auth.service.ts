import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { signToken } from '../utils/jwt.js';
import { badRequest, conflict, unauthorized, notFound } from '../utils/errors.js';
import type { Role } from '../types.js';

export interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  email_verified?: boolean;
  onboarding_completed?: boolean;
  student_number?: string | null;
  department_id?: string | null;
  department_name?: string | null;
  enrollment_year?: number | null;
  instructor_title?: string | null;
  office?: string | null;
}

export function serializeUser(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    isActive: row.is_active !== false,
    emailVerified: row.email_verified === true,
    onboardingCompleted: row.onboarding_completed === true,
    createdAt: row.created_at,
    studentNumber: row.student_number ?? null,
    departmentId: row.department_id ?? null,
    departmentName: row.department_name ?? null,
    enrollmentYear: row.enrollment_year ?? null,
    instructorTitle: row.instructor_title ?? null,
    office: row.office ?? null,
  };
}

const USER_WITH_PROFILE_SQL = `
  SELECT u.id, u.email, u.full_name, u.role, u.is_active, u.created_at,
         u.email_verified, u.onboarding_completed,
         s.student_number, s.department_id, s.enrollment_year, d.name AS department_name,
         i.title AS instructor_title, i.office
  FROM users u
  LEFT JOIN students s ON s.user_id = u.id
  LEFT JOIN instructors i ON i.user_id = u.id
  LEFT JOIN departments d ON d.id = COALESCE(s.department_id, i.department_id)
`;

export async function getUserById(db: DbAdapter, id: string): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>(`${USER_WITH_PROFILE_SQL} WHERE u.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function getUserByEmail(db: DbAdapter, email: string): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow & { password_hash: string }>(`${USER_WITH_PROFILE_SQL}, u.password_hash WHERE u.email = $1`, [email]);
  return rows[0] ?? null;
}

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  studentNumber: z.string().trim().max(30).optional(),
  departmentId: z.string().uuid().optional(),
  enrollmentYear: z.number().int().min(2000).max(2100).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export async function registerStudent(db: DbAdapter, input: RegisterInput, ip?: string) {
  const existing = await db.query('SELECT id FROM users WHERE email = $1', [input.email]);
  if (existing.rows.length > 0) {
    throw conflict('An account with this email already exists', 'EMAIL_TAKEN');
  }

  const passwordHash = await hashPassword(input.password);
  const created = await db.transaction(async (tx) => {
    const userResult = await tx.query<{ id: string; email: string; full_name: string; role: Role }>(
      'INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, $4) RETURNING id, email, full_name, role',
      [input.email, passwordHash, input.fullName, 'student'],
    );
    const user = userResult.rows[0];
    await tx.query(
      'INSERT INTO students (user_id, student_number, department_id, enrollment_year) VALUES ($1, $2, $3, $4)',
      [user.id, input.studentNumber ?? null, input.departmentId ?? null, input.enrollmentYear ?? null],
    );
    await tx.query(
      'INSERT INTO audit_logs (user_id, action, entity, entity_id, ip) VALUES ($1, $2, $3, $4, $5)',
      [user.id, 'auth.register', 'user', user.id, ip ?? null],
    );
    return user;
  });

  return { token: signToken({ sub: created.id, role: created.role, name: created.full_name }), user: serializeUser((await getUserById(db, created.id))!) };
}

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export async function login(db: DbAdapter, input: { email: string; password: string }, ip?: string) {
  const { rows } = await db.query<UserRow & { password_hash: string }>(
    `SELECT u.*, s.student_number, s.department_id, s.enrollment_year, d.name AS department_name,
            i.title AS instructor_title, i.office
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id
     LEFT JOIN instructors i ON i.user_id = u.id
     LEFT JOIN departments d ON d.id = COALESCE(s.department_id, i.department_id)
     WHERE u.email = $1`,
    [input.email],
  );
  const row = rows[0];
  if (!row || !(await verifyPassword(input.password, row.password_hash))) {
    throw unauthorized('Incorrect email or password', 'INVALID_CREDENTIALS');
  }
  if (!row.is_active) {
    throw unauthorized('This account has been deactivated. Contact your administrator.', 'ACCOUNT_DISABLED');
  }
  await db.query('INSERT INTO audit_logs (user_id, action, entity, entity_id, ip) VALUES ($1, $2, $3, $4, $5)', [
    row.id,
    'auth.login',
    'user',
    row.id,
    ip ?? null,
  ]);
  return {
    token: signToken({ sub: row.id, role: row.role, name: row.full_name }),
    user: serializeUser(row),
  };
}

export const updatePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(100),
});

export async function updatePassword(db: DbAdapter, userId: string, input: { currentPassword: string; newPassword: string }) {
  const { rows } = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (rows.length === 0) throw notFound('User not found');
  const ok = await verifyPassword(input.currentPassword, rows[0].password_hash);
  if (!ok) throw badRequest('Current password is incorrect', 'WRONG_PASSWORD');
  if (await verifyPassword(input.newPassword, rows[0].password_hash)) {
    throw badRequest('New password must be different from the current password', 'SAME_PASSWORD');
  }
  const hash = await hashPassword(input.newPassword);
  await db.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [hash, userId]);
  await db.query('INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, $2, $3, $4)', [
    userId,
    'auth.password_change',
    'user',
    userId,
  ]);
}
