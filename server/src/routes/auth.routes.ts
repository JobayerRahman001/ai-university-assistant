import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { audit } from '../services/audit.js';
import { config } from '../config.js';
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
import {
  onboardingSchema,
  completeOnboarding,
  getProfile,
  updateProfile,
  updateProfileSchema,
  saveAvatar,
  readAvatar,
  createVerificationToken,
  verifyEmailToken,
  deleteAccount,
  deleteAccountSchema,
  AVATAR_DIR,
} from '../services/profile.service.js';
import { sendEmail, verificationEmailBody } from '../services/email.service.js';
import { badRequest, unauthorized } from '../utils/errors.js';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

const ALLOWED_AVATAR_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function authRoutes(db: DbAdapter): Router {
  const router = Router();

  const avatarUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  });

  /** Sends the verification email. Dev console provider returns the link for the local journey. */
  async function sendVerification(db2: DbAdapter, userId: string, email: string, fullName: string) {
    const { token } = await createVerificationToken(db2, userId);
    const verifyUrl = `${config.appUrl}/verify-email?token=${token}`;
    const body = verificationEmailBody(fullName, verifyUrl);
    const result = await sendEmail({ to: email, ...body });
    return { sent: result.delivered, provider: result.provider, devVerificationUrl: result.devUrl, error: result.error };
  }

  router.post(
    '/register',
    authLimiter,
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const result = await registerStudent(db, req.body, req.ip);
      // Auto-send verification (dev console provider logs it and returns the link).
      const verification = await sendVerification(db, result.user.id, result.user.email, result.user.fullName);
      res.status(201).json({ ...result, verification });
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

  // ─────────────────────────── Onboarding (completes the 5-step wizard) ───────────────────────────

  router.post(
    '/onboarding',
    requireAuth,
    validateBody(onboardingSchema),
    asyncHandler(async (req, res) => {
      const profile = await completeOnboarding(db, req.user!.id, req.body);
      await audit(db, req.user!.id, 'onboarding.complete', 'user', req.user!.id, undefined, req.ip);
      res.json({ user: profile });
    }),
  );

  // ─────────────────────────── Profile & avatar ───────────────────────────

  router.get(
    '/profile',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ user: await getProfile(db, req.user!.id) });
    }),
  );

  router.patch(
    '/profile',
    requireAuth,
    validateBody(updateProfileSchema),
    asyncHandler(async (req, res) => {
      const profile = await updateProfile(db, req.user!.id, req.body);
      res.json({ user: profile });
    }),
  );

  router.post(
    '/avatar',
    requireAuth,
    avatarUpload.single('avatar'),
    asyncHandler(async (req, res) => {
      if (!req.file) throw badRequest('Attach an image in the "avatar" field', 'FILE_MISSING');
      const ext = ALLOWED_AVATAR_TYPES[req.file.mimetype];
      if (!ext || !req.file.originalname.toLowerCase().match(/\.(jpe?g|png|webp)$/)) {
        throw badRequest('Avatar must be a JPG, PNG or WebP image', 'UNSUPPORTED_TYPE');
      }
      fs.mkdirSync(AVATAR_DIR, { recursive: true });
      const storedName = `${randomUUID()}${ext}`;
      fs.writeFileSync(path.join(AVATAR_DIR, storedName), req.file.buffer);
      await saveAvatar(db, req.user!.id, storedName);
      res.status(201).json({ ok: true, avatarPath: `/api/auth/avatar?v=${Date.now()}` });
    }),
  );

  router.get(
    '/avatar',
    requireAuth,
    asyncHandler(async (req, res) => {
      const avatar = await readAvatar(db, req.user!.id);
      if (!avatar) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No avatar uploaded' } });
        return;
      }
      res.setHeader('Content-Type', avatar.mime);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.send(avatar.buffer);
    }),
  );

  // ─────────────────────────── Email verification ───────────────────────────

  router.get(
    '/verification-status',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = await getUserById(db, req.user!.id);
      if (!user) throw badRequest('Account not found', 'ACCOUNT_MISSING');
      res.json({ emailVerified: (user as unknown as { email_verified?: boolean }).email_verified === true });
    }),
  );

  router.post(
    '/send-verification',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = await getUserById(db, req.user!.id);
      if (!user) throw badRequest('Account not found', 'ACCOUNT_MISSING');
      const verification = await sendVerification(db, user.id, user.email, user.full_name);
      res.json({ ok: true, verification });
    }),
  );

  // Public: the link from the verification email lands here.
  router.get(
    '/verify-email',
    asyncHandler(async (req, res) => {
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      if (!token) throw badRequest('Verification token is missing', 'TOKEN_MISSING');
      const result = await verifyEmailToken(db, token);
      res.json({ ok: true, status: result.status, email: result.email });
    }),
  );

  // ─────────────────────────── Account management ───────────────────────────

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const row = await getUserById(db, req.user!.id);
      if (!row || !row.is_active) {
        // Deleted/deactivated accounts invalidate the token → force re-auth.
        throw unauthorized('Account not found or deactivated. Please sign in again.', 'ACCOUNT_MISSING');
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

  router.post(
    '/account/delete',
    requireAuth,
    validateBody(deleteAccountSchema),
    asyncHandler(async (req, res) => {
      await deleteAccount(db, req.user!.id, req.body.password);
      res.json({ ok: true });
    }),
  );

  return router;
}
