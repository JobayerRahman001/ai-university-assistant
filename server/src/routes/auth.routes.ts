import { Router } from 'express';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { audit } from '../services/audit.js';
import {
  getUserById,
  login,
  registerSchema,
  registerStudent,
  loginSchema,
  serializeUser,
  updatePassword,
  updatePasswordSchema,
} from '../services/auth.service.js';
import { z } from 'zod';
import { badRequest } from '../utils/errors.js';

export function authRoutes(db: DbAdapter): Router {
  const router = Router();

  router.post(
    '/register',
    authLimiter,
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const result = await registerStudent(db, req.body, req.ip);
      res.status(201).json(result);
    }),
  );

  router.post(
    '/login',
    authLimiter,
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const result = await login(db, req.body, req.ip);
      res.json(result);
    }),
  );

  router.post(
    '/logout',
    requireAuth,
    asyncHandler(async (req, res) => {
      await audit(db, req.user!.id, 'auth.logout', 'user', req.user!.id, undefined, req.ip);
      res.json({ ok: true });
    }),
  );

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const row = await getUserById(db, req.user!.id);
      if (!row || !row.is_active) {
        throw badRequest('Account not found or deactivated', 'ACCOUNT_MISSING');
      }
      res.json({ user: serializeUser(row) });
    }),
  );

  router.patch(
    '/me',
    requireAuth,
    validateBody(z.object({ fullName: z.string().trim().min(2).max(120) })),
    asyncHandler(async (req, res) => {
      await db.query('UPDATE users SET full_name = $1, updated_at = now() WHERE id = $2', [req.body.fullName, req.user!.id]);
      const row = await getUserById(db, req.user!.id);
      res.json({ user: serializeUser(row!) });
    }),
  );

  router.patch(
    '/password',
    requireAuth,
    validateBody(updatePasswordSchema),
    asyncHandler(async (req, res) => {
      await updatePassword(db, req.user!.id, req.body);
      res.json({ ok: true });
    }),
  );

  return router;
}
