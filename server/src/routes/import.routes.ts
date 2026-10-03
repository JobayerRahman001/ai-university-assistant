import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { parseCsv } from '../utils/csv.js';
import { gradePointFor, VALID_GRADES } from '../utils/gradeScale.js';
import { audit } from '../services/audit.js';
import { unprocessable } from '../utils/errors.js';

const REQUIRED_COLUMNS = ['course_code', 'course_name', 'credits'];
const EXAMPLE_CSV = `course_code,course_name,credits,grade
CSE301,Automata and Computability,3,A-
CSE313,Compiler Design,3,B+
CSE216,Data Structures,3,`;

interface ValidatedRow {
  rowNumber: number;
  courseCode: string;
  courseName: string;
  credits: number;
  grade: string | null;
  status: 'valid' | 'error' | 'duplicate';
  errors: string[];
}

interface ParseOutcome {
  rows: ValidatedRow[];
  fatalError: string | null;
}

interface ParsedCourse {
  code: string;
  title: string;
  credits: number;
}

/** Parses + validates CSV text against the grade-import schema. No DB writes. */
async function parseAndValidate(db: DbAdapter, userId: string, csvText: string): Promise<ParseOutcome> {
  const parsed = parseCsv(csvText);
  if (parsed.fatalError) return { rows: [], fatalError: parsed.fatalError };

  const missing = REQUIRED_COLUMNS.filter((c) => !parsed.headers.includes(c));
  if (missing.length > 0) {
    return {
      rows: [],
      fatalError: `Missing required column(s): ${missing.join(', ')}. Found: ${parsed.headers.join(', ') || 'none'}`,
    };
  }

  // Duplicate check: the user's existing personal courses by code.
  const existing = await db.query<{ code: string; grade: string | null }>(
    `SELECT c.code, g.letter AS grade
     FROM courses c
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1
     LEFT JOIN grades g ON g.enrollment_id = e.id
     WHERE c.is_personal = true AND c.owner_id = $1`,
    [userId],
  );
  const existingByCode = new Map(existing.rows.map((r) => [r.code.toUpperCase(), r]));

  const rows: ValidatedRow[] = [];
  for (const row of parsed.rows) {
    const errors: string[] = [];
    const courseCode = row.data.course_code?.toUpperCase() ?? '';
    const courseName = row.data.course_name ?? '';
    const creditsRaw = row.data.credits ?? '';
    const gradeRaw = (row.data.grade ?? '').trim().toUpperCase();

    if (!/^[A-Z0-9-]{2,20}$/.test(courseCode)) errors.push('course_code must be 2-20 letters/digits/dashes');
    if (courseName.length < 3 || courseName.length > 150) errors.push('course_name must be 3-150 characters');
    const credits = Number(creditsRaw);
    if (!Number.isInteger(credits) || credits < 1 || credits > 12) errors.push('credits must be a whole number between 1 and 12');
    let grade: string | null = null;
    if (gradeRaw.length > 0) {
      if (!(VALID_GRADES as string[]).includes(gradeRaw)) {
        errors.push(`grade must be one of: ${VALID_GRADES.join(', ')}`);
      } else {
        grade = gradeRaw;
      }
    }
    const isDuplicate = errors.length === 0 && existingByCode.has(courseCode);
    rows.push({
      rowNumber: row.rowNumber,
      courseCode,
      courseName,
      credits: Number.isInteger(credits) ? credits : 0,
      grade,
      status: errors.length > 0 ? 'error' : isDuplicate ? 'duplicate' : 'valid',
      errors,
    });
  }
  return { rows, fatalError: null };
}

async function importConfirmed(
  db: DbAdapter,
  userId: string,
  universityId: string | null,
  outcome: ParseOutcome,
  mode: 'skip' | 'update',
) {
  let created = 0;
  let gradesSet = 0;
  let skipped = 0;
  const errors: string[] = [];

  await db.transaction(async (tx) => {
    for (const row of outcome.rows) {
      if (row.status === 'error') {
        errors.push(`Row ${row.rowNumber}: ${row.errors.join('; ')}`);
        continue;
      }
      const existing = await tx.query<{ id: string; enrollment_id: string | null; grade: string | null }>(
        `SELECT c.id,
                e.id AS enrollment_id,
                g.letter AS grade
         FROM courses c
         JOIN enrollments e ON e.course_id = c.id AND e.student_id = $2
         LEFT JOIN grades g ON g.enrollment_id = e.id
         WHERE c.is_personal = true AND c.owner_id = $2 AND c.code = $1`,
        [row.courseCode, userId],
      );

      if (existing.rows.length > 0) {
        if (mode === 'skip') {
          skipped += 1;
          continue;
        }
        // update mode: only set/replace the grade.
        if (row.grade) {
          const points = gradePointFor(row.grade)!;
          await tx.query(
            `INSERT INTO grades (enrollment_id, letter, grade_point, graded_by)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (enrollment_id) DO UPDATE SET letter = $2, grade_point = $3, graded_by = $4, updated_at = now()`,
            [existing.rows[0].enrollment_id, row.grade, points, userId],
          );
          gradesSet += 1;
        } else {
          skipped += 1;
        }
        continue;
      }

      const course = await tx.query<{ id: string }>(
        `INSERT INTO courses (code, title, credits, university_id, is_personal, owner_id)
         VALUES ($1, $2, $3, $4, true, $5) RETURNING id`,
        [row.courseCode, row.courseName, row.credits, universityId, userId],
      );
      const enrollment = await tx.query<{ id: string }>(
        'INSERT INTO enrollments (student_id, course_id) VALUES ($1, $2) RETURNING id',
        [userId, course.rows[0].id],
      );
      created += 1;
      if (row.grade) {
        const points = gradePointFor(row.grade)!;
        await tx.query('INSERT INTO grades (enrollment_id, letter, grade_point, graded_by) VALUES ($1, $2, $3, $4)', [
          enrollment.rows[0].id,
          row.grade,
          points,
          userId,
        ]);
        gradesSet += 1;
      }
    }
  });
  return { created, gradesSet, skipped, errors };
}

export function importRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/grades/template',
    asyncHandler(async (_req, res) => {
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="grades-import-template.csv"');
      res.send(EXAMPLE_CSV);
    }),
  );

  router.post(
    '/grades/preview',
    validateBody(z.object({ csv: z.string().min(1).max(500_000) })),
    asyncHandler(async (req, res) => {
      const outcome = await parseAndValidate(db, req.user!.id, req.body.csv);
      if (outcome.fatalError) throw unprocessable(outcome.fatalError, 'CSV_INVALID');
      const summary = {
        total: outcome.rows.length,
        valid: outcome.rows.filter((r) => r.status === 'valid').length,
        errors: outcome.rows.filter((r) => r.status === 'error').length,
        duplicates: outcome.rows.filter((r) => r.status === 'duplicate').length,
      };
      res.json({ rows: outcome.rows, summary });
    }),
  );

  router.post(
    '/grades/confirm',
    validateBody(
      z.object({
        csv: z.string().min(1).max(500_000),
        mode: z.enum(['skip', 'update']).default('skip'),
      }),
    ),
    asyncHandler(async (req, res) => {
      // Server re-validates the CSV — the client preview is never trusted.
      const outcome = await parseAndValidate(db, req.user!.id, req.body.csv);
      if (outcome.fatalError) throw unprocessable(outcome.fatalError, 'CSV_INVALID');
      const uni = await db.query<{ university_id: string | null }>('SELECT university_id FROM users WHERE id = $1', [req.user!.id]);
      const result = await importConfirmed(db, req.user!.id, uni.rows[0]?.university_id ?? null, outcome, req.body.mode);
      await audit(db, req.user!.id, 'import.grades_csv', 'user', req.user!.id, result, req.ip);
      res.status(201).json(result);
    }),
  );

  return router;
}
