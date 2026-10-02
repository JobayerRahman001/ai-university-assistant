import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateQuery, validateParams } from '../middleware/validate.js';
import { parsePagination, pageMeta } from '../utils/pagination.js';
import { hashPassword } from '../utils/password.js';
import { audit } from '../services/audit.js';
import { serializeUser, type UserRow } from '../services/auth.service.js';
import { conflict, notFound, badRequest } from '../utils/errors.js';

const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(100),
  fullName: z.string().trim().min(2).max(120),
  role: z.enum(['student', 'instructor', 'admin']),
  studentNumber: z.string().trim().max(30).optional(),
  departmentId: z.string().uuid().optional(),
  enrollmentYear: z.number().int().min(2000).max(2100).optional(),
  title: z.string().trim().max(80).optional(),
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  role: z.enum(['student', 'instructor', 'admin']).optional(),
  isActive: z.boolean().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  studentNumber: z.string().trim().max(30).nullable().optional(),
  title: z.string().trim().max(80).nullable().optional(),
  password: z.string().min(8).max(100).optional(),
});

export function userRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  router.get(
    '/',
    validateQuery(
      z.object({
        role: z.enum(['student', 'instructor', 'admin']).optional(),
        q: z.string().trim().max(100).optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    ),
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req);
      const filters: string[] = [];
      const params: unknown[] = [];
      if (req.query.role) {
        params.push(req.query.role);
        filters.push(`u.role = $${params.length}`);
      }
      if (req.query.q) {
        params.push(`%${req.query.q}%`);
        filters.push(`(u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
      }
      const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
      const countResult = await db.query<{ count: number }>(`SELECT count(*)::int AS count FROM users u ${where}`, params);
      const rows = await db.query<UserRow>(
        `SELECT u.id, u.email, u.full_name, u.role, u.is_active, u.created_at,
                s.student_number, s.department_id, s.enrollment_year, d.name AS department_name,
                i.title AS instructor_title, i.office
         FROM users u
         LEFT JOIN students s ON s.user_id = u.id
         LEFT JOIN instructors i ON i.user_id = u.id
         LEFT JOIN departments d ON d.id = COALESCE(s.department_id, i.department_id)
         ${where}
         ORDER BY u.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      );
      res.json({ users: rows.rows.map(serializeUser), meta: pageMeta(page, limit, countResult.rows[0].count) });
    }),
  );

  router.post(
    '/',
    validateBody(createUserSchema),
    asyncHandler(async (req, res) => {
      const body = req.body;
      const existing = await db.query('SELECT id FROM users WHERE email = $1', [body.email]);
      if (existing.rows.length > 0) throw conflict('An account with this email already exists', 'EMAIL_TAKEN');

      const hash = await hashPassword(body.password);
      const created = await db.transaction(async (tx) => {
        const user = await tx.query<{ id: string; email: string; full_name: string; role: string }>(
          'INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, $4) RETURNING id, email, full_name, role',
          [body.email, hash, body.fullName, body.role],
        );
        if (body.role === 'student') {
          await tx.query('INSERT INTO students (user_id, student_number, department_id, enrollment_year) VALUES ($1, $2, $3, $4)', [
            user.rows[0].id,
            body.studentNumber ?? null,
            body.departmentId ?? null,
            body.enrollmentYear ?? null,
          ]);
        } else if (body.role === 'instructor') {
          await tx.query('INSERT INTO instructors (user_id, department_id, title) VALUES ($1, $2, $3)', [
            user.rows[0].id,
            body.departmentId ?? null,
            body.title ?? null,
          ]);
        }
        return user.rows[0];
      });
      await audit(db, req.user!.id, 'admin.user_create', 'user', created.id, { role: body.role }, req.ip);
      res.status(201).json({ user: { id: created.id, email: created.email, fullName: created.full_name, role: created.role } });
    }),
  );

  router.patch(
    '/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(updateUserSchema),
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const body = req.body;
      const existing = await db.query<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = $1', [id]);
      if (existing.rows.length === 0) throw notFound('User not found');
      if (id === req.user!.id && body.isActive === false) {
        throw badRequest('You cannot deactivate your own account', 'SELF_DEACTIVATE');
      }
      if (body.role && body.role !== existing.rows[0].role && id === req.user!.id) {
        throw badRequest('You cannot change your own role', 'SELF_ROLE_CHANGE');
      }

      await db.transaction(async (tx) => {
        const sets: string[] = [];
        const params: unknown[] = [];
        const add = (col: string, val: unknown) => {
          params.push(val);
          sets.push(`${col} = $${params.length}`);
        };
        if (body.fullName !== undefined) add('full_name', body.fullName);
        if (body.role !== undefined) add('role', body.role);
        if (body.isActive !== undefined) add('is_active', body.isActive);
        if (body.password !== undefined) add('password_hash', await hashPassword(body.password));
        if (sets.length > 0) {
          params.push(id);
          await tx.query(`UPDATE users SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`, params);
        }

        if (body.departmentId !== undefined || body.studentNumber !== undefined) {
          await tx.query(
            `INSERT INTO students (user_id, student_number, department_id)
             VALUES ($1, $2, $3)
             ON CONFLICT (user_id) DO UPDATE SET student_number = COALESCE($2, students.student_number), department_id = COALESCE($3, students.department_id)`,
            [id, body.studentNumber ?? null, body.departmentId ?? null],
          );
        }
        if (body.title !== undefined) {
          await tx.query(
            `INSERT INTO instructors (user_id, title) VALUES ($1, $2)
             ON CONFLICT (user_id) DO UPDATE SET title = $2`,
            [id, body.title ?? null],
          );
        }
      });
      await audit(db, req.user!.id, 'admin.user_update', 'user', id, { fields: Object.keys(body) }, req.ip);
      res.json({ ok: true });
    }),
  );

  return router;
}
