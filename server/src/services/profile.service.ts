import { z } from 'zod';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { DbAdapter } from '../db/adapter.js';
import { config } from '../config.js';
import { badRequest, notFound, unauthorized, conflict } from '../utils/errors.js';import { verifyPassword } from '../utils/password.js';
import type { UserRow } from './auth.service.js';
import { serializeUser } from './auth.service.js';

// ─────────────────────────── Onboarding ───────────────────────────

export const onboardingSchema = z.object({
  universityId: z.string().uuid().optional(),
  otherUniversityName: z.string().trim().min(3).max(150).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  programId: z.string().uuid().nullable().optional(),
  programName: z.string().trim().max(120).nullable().optional(),
  studentNumber: z.string().trim().max(40).nullable().optional(),
  batch: z.string().trim().max(30).nullable().optional(),
  currentSemester: z.string().trim().max(40).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  timezone: z.string().trim().max(60).nullable().optional(),
  preferredStudyHours: z.string().trim().max(60).nullable().optional(),
});

export type OnboardingInput = z.infer<typeof onboardingSchema>;

async function assertUniversityExists(db: DbAdapter, universityId: string) {
  const { rows } = await db.query<{ id: string; status: string }>('SELECT id, status FROM universities WHERE id = $1', [universityId]);
  if (rows.length === 0) throw notFound('University not found');
  return rows[0];
}

/** "Other university" flow: find-or-create a community university by name. */
async function resolveOtherUniversity(db: DbAdapter, name: string): Promise<string> {
  const existing = await db.query<{ id: string }>('SELECT id FROM universities WHERE lower(name) = lower($1)', [name.trim()]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const created = await db.query<{ id: string }>(
    "INSERT INTO universities (name, status) VALUES ($1, 'community') RETURNING id",
    [name.trim()],
  );
  return created.rows[0].id;
}

async function resolveProgram(db: DbAdapter, universityId: string, programId?: string | null, programName?: string | null): Promise<string | null> {
  if (programId) {
    const { rows } = await db.query<{ id: string }>('SELECT id FROM programs WHERE id = $1 AND university_id = $2', [programId, universityId]);
    if (rows.length === 0) throw badRequest('Selected program does not belong to the chosen university');
    return rows[0].id;
  }
  if (programName && programName.trim().length > 0) {
    // Free-text program: find-or-create a community-suggested entry (is_official=false).
    const existing = await db.query<{ id: string }>('SELECT id FROM programs WHERE university_id = $1 AND lower(name) = lower($2)', [
      universityId,
      programName.trim(),
    ]);
    if (existing.rows.length > 0) return existing.rows[0].id;
    const created = await db.query<{ id: string }>(
      "INSERT INTO programs (university_id, name, is_official) VALUES ($1, $2, false) RETURNING id",
      [universityId, programName.trim()],
    );
    return created.rows[0].id;
  }
  return null;
}

export async function completeOnboarding(db: DbAdapter, userId: string, input: OnboardingInput) {
  let universityId = input.universityId;
  if (!universityId && input.otherUniversityName) {
    universityId = await resolveOtherUniversity(db, input.otherUniversityName);
  }
  if (!universityId) throw badRequest('Select a university or enter its name');
  await assertUniversityExists(db, universityId);
  if (input.departmentId) {
    const dept = await db.query<{ university_id: string | null }>('SELECT university_id FROM departments WHERE id = $1', [input.departmentId]);
    if (dept.rows.length === 0) throw notFound('Department not found');
    if (dept.rows[0].university_id !== universityId) {
      throw badRequest('Selected department does not belong to the chosen university');
    }
  }
  const programId = await resolveProgram(db, universityId, input.programId, input.programName);

  // Student IDs are globally unique — surface a friendly conflict instead of a 500.
  if (input.studentNumber) {
    const taken = await db.query(
      'SELECT user_id FROM students WHERE student_number = $1 AND user_id != $2',
      [input.studentNumber, userId],
    );
    if (taken.rows.length > 0) {
      throw conflict('This student ID is already linked to another account', 'STUDENT_NUMBER_TAKEN');
    }
  }

  await db.transaction(async (tx) => {
    await tx.query(
      `UPDATE users SET university_id = $1, phone = COALESCE($2, phone), timezone = COALESCE($3, timezone),
         preferred_study_hours = COALESCE($4, preferred_study_hours),
         onboarding_completed = true, onboarding_completed_at = now(), updated_at = now()
       WHERE id = $5`,
      [universityId, input.phone ?? null, input.timezone ?? null, input.preferredStudyHours ?? null, userId],
    );
    await tx.query(
      `UPDATE students SET student_number = COALESCE($1, student_number), batch = COALESCE($2, batch),
         current_semester = COALESCE($3, current_semester), program_id = COALESCE($4, program_id)
       WHERE user_id = $5`,
      [input.studentNumber ?? null, input.batch ?? null, input.currentSemester ?? null, programId, userId],
    );
  });
  return getProfile(db, userId);
}

// ─────────────────────────── Profile ───────────────────────────

export const PROFILE_SELECT = `
  SELECT u.id, u.email, u.full_name, u.role, u.is_active, u.created_at, u.updated_at,
         u.university_id, u.onboarding_completed, u.onboarding_completed_at,
         u.email_verified, u.email_verified_at, u.phone, u.timezone,
         u.preferred_study_hours, u.avatar_path,
         s.student_number, s.batch, s.current_semester, s.program_id, s.enrollment_year,
         p.name AS program_name, p.is_official AS program_is_official,
         un.name AS university_name, un.short_name AS university_short_name, un.status AS university_status,
         COALESCE(s.department_id, i.department_id) AS department_id,
         d.name AS department_name
  FROM users u
  LEFT JOIN students s ON s.user_id = u.id
  LEFT JOIN instructors i ON i.user_id = u.id
  LEFT JOIN programs p ON p.id = s.program_id
  LEFT JOIN universities un ON un.id = u.university_id
  LEFT JOIN departments d ON d.id = COALESCE(s.department_id, i.department_id)
`;

export interface ProfileRow extends UserRow {
  university_id: string | null;
  onboarding_completed: boolean;
  onboarding_completed_at: string | null;
  email_verified: boolean;
  email_verified_at: string | null;
  phone: string | null;
  timezone: string | null;
  preferred_study_hours: string | null;
  avatar_path: string | null;
  batch: string | null;
  current_semester: string | null;
  program_id: string | null;
  program_name: string | null;
  program_is_official: boolean | null;
  university_name: string | null;
  university_short_name: string | null;
  university_status: string | null;
  department_id: string | null;
  department_name: string | null;
}

export function serializeProfile(row: ProfileRow) {
  return {
    ...serializeUser(row),
    university: row.university_id
      ? { id: row.university_id, name: row.university_name, shortName: row.university_short_name, status: row.university_status }
      : null,
    department: row.department_name ?? null,
    program: row.program_id
      ? { id: row.program_id, name: row.program_name, isOfficial: row.program_is_official === true }
      : null,
    studentNumber: row.student_number ?? null,
    batch: row.batch ?? null,
    currentSemester: row.current_semester ?? null,
    phone: row.phone ?? null,
    timezone: row.timezone ?? null,
    preferredStudyHours: row.preferred_study_hours ?? null,
    onboardingCompleted: row.onboarding_completed,
    onboardingCompletedAt: row.onboarding_completed_at ?? null,
    emailVerified: row.email_verified,
    emailVerifiedAt: row.email_verified_at ?? null,
    avatarPath: row.avatar_path ?? null,
  };
}

export async function getProfile(db: DbAdapter, userId: string) {
  const { rows } = await db.query<ProfileRow>(`${PROFILE_SELECT} WHERE u.id = $1`, [userId]);
  if (rows.length === 0) throw notFound('User not found');
  return serializeProfile(rows[0]);
}

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  timezone: z.string().trim().max(60).nullable().optional(),
  preferredStudyHours: z.string().trim().max(60).nullable().optional(),
  studentNumber: z.string().trim().max(40).nullable().optional(),
  batch: z.string().trim().max(30).nullable().optional(),
  currentSemester: z.string().trim().max(40).nullable().optional(),
  programId: z.string().uuid().nullable().optional(),
  programName: z.string().trim().max(120).nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
});

export async function updateProfile(db: DbAdapter, userId: string, input: z.infer<typeof updateProfileSchema>) {
  const profileRow = await db.query<{ university_id: string | null; role: string }>('SELECT university_id, role FROM users WHERE id = $1', [userId]);
  if (profileRow.rows.length === 0) throw notFound('User not found');
  const universityId = profileRow.rows[0].university_id;

  let programId: string | null | undefined;
  if (input.programId !== undefined || input.programName !== undefined) {
    if (!universityId) throw badRequest('Select a university before choosing a program');
    programId = await resolveProgram(db, universityId, input.programId ?? null, input.programName ?? null);
  }
  if (input.departmentId) {
    const dept = await db.query<{ university_id: string | null }>('SELECT university_id FROM departments WHERE id = $1', [input.departmentId]);
    if (dept.rows.length === 0) throw notFound('Department not found');
    if (universityId && dept.rows[0].university_id !== universityId) {
      throw badRequest('Selected department does not belong to your university');
    }
  }

  await db.transaction(async (tx) => {
    const userSets: string[] = [];
    const userParams: unknown[] = [];
    const add = (col: string, val: unknown) => {
      userParams.push(val);
      userSets.push(`${col} = $${userParams.length}`);
    };
    if (input.fullName !== undefined) add('full_name', input.fullName);
    if (input.phone !== undefined) add('phone', input.phone);
    if (input.timezone !== undefined) add('timezone', input.timezone);
    if (input.preferredStudyHours !== undefined) add('preferred_study_hours', input.preferredStudyHours);
    if (userSets.length > 0) {
      userParams.push(userId);
      await tx.query(`UPDATE users SET ${userSets.join(', ')}, updated_at = now() WHERE id = $${userParams.length}`, userParams);
    }
    const studentSets: string[] = [];
    const studentParams: unknown[] = [];
    const addS = (col: string, val: unknown) => {
      studentParams.push(val);
      studentSets.push(`${col} = $${studentParams.length}`);
    };
    if (input.studentNumber !== undefined) addS('student_number', input.studentNumber);
    if (input.batch !== undefined) addS('batch', input.batch);
    if (input.currentSemester !== undefined) addS('current_semester', input.currentSemester);
    if (programId !== undefined) addS('program_id', programId);
    if (input.departmentId !== undefined) addS('department_id', input.departmentId);
    if (studentSets.length > 0) {
      studentParams.push(userId);
      const res = await tx.query(
        `UPDATE students SET ${studentSets.join(', ')} WHERE user_id = $${studentParams.length} RETURNING user_id`,
        studentParams,
      );
      if (res.rows.length === 0) {
        if (profileRow.rows[0].role === 'student') {
          throw notFound('Student profile not found');
        }
        // Instructors keep department on the instructors table.
        if (profileRow.rows[0].role === 'instructor' && input.departmentId !== undefined) {
          await tx.query(
            `INSERT INTO instructors (user_id, department_id) VALUES ($1, $2)
             ON CONFLICT (user_id) DO UPDATE SET department_id = $2`,
            [userId, input.departmentId],
          );
        }
      }
    }
  });
  return getProfile(db, userId);
}

// ─────────────────────────── Avatar ───────────────────────────

export const AVATAR_DIR = path.join(config.uploadDir, 'avatars');

export function avatarFullPath(storedName: string): string {
  const resolved = path.resolve(AVATAR_DIR, path.basename(storedName)); // basename kills traversal
  if (!resolved.startsWith(path.resolve(AVATAR_DIR))) throw badRequest('Invalid avatar path');
  return resolved;
}

export async function saveAvatar(db: DbAdapter, userId: string, storedName: string): Promise<void> {
  const previous = await db.query<{ avatar_path: string | null }>('SELECT avatar_path FROM users WHERE id = $1', [userId]);
  await db.query('UPDATE users SET avatar_path = $1, updated_at = now() WHERE id = $2', [storedName, userId]);
  const old = previous.rows[0]?.avatar_path;
  if (old && old !== storedName) {
    await fs.unlink(avatarFullPath(old)).catch(() => undefined);
  }
}

export async function readAvatar(db: DbAdapter, userId: string): Promise<{ buffer: Buffer; mime: string } | null> {
  const { rows } = await db.query<{ avatar_path: string | null }>('SELECT avatar_path FROM users WHERE id = $1', [userId]);
  const stored = rows[0]?.avatar_path;
  if (!stored) return null;
  try {
    const buffer = await fs.readFile(avatarFullPath(stored));
    const ext = path.extname(stored).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { buffer, mime };
  } catch {
    return null;
  }
}

// ─────────────────────────── Email verification ───────────────────────────

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** Creates a single-use verification token (previous unused tokens are invalidated). */
export async function createVerificationToken(db: DbAdapter, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
  await db.transaction(async (tx) => {
    await tx.query('UPDATE verification_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
    await tx.query('INSERT INTO verification_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
      userId,
      hashToken(token),
      expiresAt,
    ]);
  });
  return { token, expiresAt };
}

export type VerifyEmailResult = { status: 'verified' | 'already_verified'; email: string };

/**
 * Consumes a verification token. Idempotent for already-verified users whose
 * token was used. Invalid / expired / used-without-verification throw clear errors.
 */
export async function verifyEmailToken(db: DbAdapter, rawToken: string): Promise<VerifyEmailResult> {
  const { rows } = await db.query<{
    id: string;
    user_id: string;
    expires_at: Date;
    used_at: Date | null;
    email: string;
    email_verified: boolean;
  }>(
    `SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email, u.email_verified
     FROM verification_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1`,
    [hashToken(rawToken)],
  );
  const row = rows[0];
  if (!row) throw badRequest('This verification link is invalid.', 'TOKEN_INVALID');
  if (row.used_at && row.email_verified) {
    return { status: 'already_verified', email: row.email };
  }
  if (row.used_at) throw badRequest('This verification link was already used.', 'TOKEN_USED');
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw badRequest('This verification link has expired. Request a new one.', 'TOKEN_EXPIRED');
  }
  await db.transaction(async (tx) => {
    const updated = await tx.query(
      'UPDATE verification_tokens SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id',
      [row.id],
    );
    if (updated.rows.length === 0) throw conflict('This verification link was already used.', 'TOKEN_USED');
    await tx.query('UPDATE users SET email_verified = true, email_verified_at = now(), updated_at = now() WHERE id = $1', [
      row.user_id,
    ]);
  });
  return { status: 'verified', email: row.email };
}

// ─────────────────────────── Account deletion ───────────────────────────

export const deleteAccountSchema = z.object({ password: z.string().min(1) });

/** Requires password confirmation. Cascades remove all personal academic data. */
export async function deleteAccount(db: DbAdapter, userId: string, password: string): Promise<void> {
  const { rows } = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (rows.length === 0) throw notFound('Account not found');
  if (!(await verifyPassword(password, rows[0].password_hash))) {
    throw unauthorized('Password is incorrect. Account was not deleted.', 'WRONG_PASSWORD');
  }
  await db.query('INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, $2, $3, $4)', [
    userId,
    'account.delete',
    'user',
    userId,
  ]);
  await db.query('DELETE FROM users WHERE id = $1', [userId]);
}
