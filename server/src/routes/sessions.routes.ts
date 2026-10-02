import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { audit } from '../services/audit.js';
import { conflict, notFound } from '../utils/errors.js';

const sessionSchema = z.object({
  name: z.string().trim().min(3).max(60),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export function sessionRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const { rows } = await db.query(`
        SELECT s.*, count(c.id)::int AS course_count
        FROM academic_sessions s
        LEFT JOIN courses c ON c.session_id = s.id
        GROUP BY s.id
        ORDER BY s.start_date DESC NULLS LAST, s.name DESC
      `);
      res.json({ sessions: rows });
    }),
  );

  router.post(
    '/',
    requireRole('admin'),
    validateBody(sessionSchema),
    asyncHandler(async (req, res) => {
      const existing = await db.query('SELECT id FROM academic_sessions WHERE name = $1', [req.body.name]);
      if (existing.rows.length > 0) throw conflict('A session with this name already exists');
      const { rows } = await db.query<{ id: string }>(
        'INSERT INTO academic_sessions (name, start_date, end_date) VALUES ($1, $2, $3) RETURNING *',
        [req.body.name, req.body.startDate ?? null, req.body.endDate ?? null],
      );
      await audit(db, req.user!.id, 'admin.session_create', 'academic_session', rows[0].id, undefined, req.ip);
      res.status(201).json({ session: rows[0] });
    }),
  );

  router.patch(
    '/:id',
    requireRole('admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(sessionSchema.partial().extend({ isCurrent: z.boolean().optional() })),
    asyncHandler(async (req, res) => {
      const existing = await db.query('SELECT id FROM academic_sessions WHERE id = $1', [req.params.id]);
      if (existing.rows.length === 0) throw notFound('Session not found');
      await db.transaction(async (tx) => {
        if (req.body.isCurrent) {
          await tx.query('UPDATE academic_sessions SET is_current = false WHERE is_current = true');
          await tx.query('UPDATE academic_sessions SET is_current = true WHERE id = $1', [req.params.id]);
        }
        await tx.query(
          'UPDATE academic_sessions SET name = COALESCE($1, name), start_date = COALESCE($2, start_date), end_date = COALESCE($3, end_date) WHERE id = $4',
          [req.body.name ?? null, req.body.startDate ?? null, req.body.endDate ?? null, req.params.id],
        );
      });
      await audit(db, req.user!.id, 'admin.session_update', 'academic_session', req.params.id, undefined, req.ip);
      const { rows } = await db.query('SELECT * FROM academic_sessions WHERE id = $1', [req.params.id]);
      res.json({ session: rows[0] });
    }),
  );

  router.delete(
    '/:id',
    requireRole('admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const inUse = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM courses WHERE session_id = $1', [req.params.id]);
      if (inUse.rows[0].count > 0) throw conflict('Cannot delete a session that still has courses');
      const result = await db.query('DELETE FROM academic_sessions WHERE id = $1 RETURNING id', [req.params.id]);
      if (result.rows.length === 0) throw notFound('Session not found');
      await audit(db, req.user!.id, 'admin.session_delete', 'academic_session', req.params.id, undefined, req.ip);
      res.json({ ok: true });
    }),
  );

  return router;
}
