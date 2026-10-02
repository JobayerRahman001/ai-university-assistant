import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validateParams } from '../middleware/validate.js';
import { notifications } from '../services/notifications.service.js';
import { parsePagination, pageMeta } from '../utils/pagination.js';
import { notFound } from '../utils/errors.js';

export function notificationRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req, 20);
      const unreadOnly = req.query.unread === 'true';
      const params: unknown[] = [req.user!.id];
      let where = 'WHERE user_id = $1';
      if (unreadOnly) where += ' AND read_at IS NULL';
      const count = await db.query<{ count: number }>(`SELECT count(*)::int AS count FROM notifications ${where}`, params);
      params.push(limit, offset);
      const { rows } = await db.query(`SELECT * FROM notifications ${where} ORDER BY created_at DESC LIMIT $2 OFFSET $3`, params);
      res.json({ notifications: rows, unreadCount: await notifications.unreadCount(db, req.user!.id), meta: pageMeta(page, limit, count.rows[0].count) });
    }),
  );

  router.get(
    '/unread-count',
    asyncHandler(async (req, res) => {
      res.json({ count: await notifications.unreadCount(db, req.user!.id) });
    }),
  );

  router.patch(
    '/:id/read',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const result = await db.query('UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 RETURNING id', [
        req.params.id,
        req.user!.id,
      ]);
      if (result.rows.length === 0) throw notFound('Notification not found');
      res.json({ ok: true });
    }),
  );

  router.post(
    '/read-all',
    asyncHandler(async (req, res) => {
      await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user!.id]);
      res.json({ ok: true });
    }),
  );

  router.delete(
    '/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const result = await db.query('DELETE FROM notifications WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, req.user!.id]);
      if (result.rows.length === 0) throw notFound('Notification not found');
      res.json({ ok: true });
    }),
  );

  return router;
}
