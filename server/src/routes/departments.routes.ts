import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { audit } from '../services/audit.js';
import { conflict, notFound } from '../utils/errors.js';

const departmentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(20).toUpperCase(),
});

export function departmentRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const { rows } = await db.query(`
        SELECT d.*, count(s.user_id)::int AS student_count
        FROM departments d
        LEFT JOIN students s ON s.department_id = d.id
        GROUP BY d.id
        ORDER BY d.name
      `);
      res.json({ departments: rows });
    }),
  );

  router.post(
    '/',
    requireRole('admin'),
    validateBody(departmentSchema),
    asyncHandler(async (req, res) => {
      const existing = await db.query('SELECT id FROM departments WHERE code = $1 OR name = $2', [req.body.code, req.body.name]);
      if (existing.rows.length > 0) throw conflict('A department with this name or code already exists');
      const { rows } = await db.query<{ id: string }>('INSERT INTO departments (name, code) VALUES ($1, $2) RETURNING *', [req.body.name, req.body.code]);
      await audit(db, req.user!.id, 'admin.department_create', 'department', rows[0].id, undefined, req.ip);
      res.status(201).json({ department: rows[0] });
    }),
  );

  router.patch(
    '/:id',
    requireRole('admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(departmentSchema.partial()),
    asyncHandler(async (req, res) => {
      const existing = await db.query('SELECT id FROM departments WHERE id = $1', [req.params.id]);
      if (existing.rows.length === 0) throw notFound('Department not found');
      const { rows } = await db.query(
        'UPDATE departments SET name = COALESCE($1, name), code = COALESCE($2, code) WHERE id = $3 RETURNING *',
        [req.body.name ?? null, req.body.code ?? null, req.params.id],
      );
      await audit(db, req.user!.id, 'admin.department_update', 'department', req.params.id, undefined, req.ip);
      res.json({ department: rows[0] });
    }),
  );

  router.delete(
    '/:id',
    requireRole('admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const inUse = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM courses WHERE department_id = $1', [req.params.id]);
      if (inUse.rows[0].count > 0) {
        throw conflict('Cannot delete a department that still has courses assigned');
      }
      const result = await db.query('DELETE FROM departments WHERE id = $1 RETURNING id', [req.params.id]);
      if (result.rows.length === 0) throw notFound('Department not found');
      await audit(db, req.user!.id, 'admin.department_delete', 'department', req.params.id, undefined, req.ip);
      res.json({ ok: true });
    }),
  );

  return router;
}
