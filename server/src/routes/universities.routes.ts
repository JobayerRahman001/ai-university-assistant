import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { audit } from '../services/audit.js';
import { conflict, notFound } from '../utils/errors.js';

const universitySchema = z.object({
  name: z.string().trim().min(3).max(150),
  shortName: z.string().trim().max(20).optional(),
  country: z.string().trim().max(60).optional(),
  city: z.string().trim().max(60).optional(),
  website: z.string().trim().max(200).optional(),
  status: z.enum(['active', 'demo', 'community']).optional(),
});

const programSchema = z.object({
  name: z.string().trim().min(3).max(150),
  code: z.string().trim().max(20).optional(),
  degreeType: z.string().trim().max(40).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  isOfficial: z.boolean().optional(),
});

export function universityRoutes(db: DbAdapter): Router {
  const router = Router();

  // Public: registration/onboarding needs the supported university list.
  router.get(
    '/',
    validateQuery(z.object({ includeDemo: z.string().optional() })),
    asyncHandler(async (req, res) => {
      const includeDemo = req.query.includeDemo === 'true';
      const { rows } = await db.query(
        `SELECT un.id, un.name, un.short_name, un.country, un.city, un.website, un.logo_url, un.status,
                (SELECT count(*)::int FROM programs p WHERE p.university_id = un.id AND p.status = 'active') AS program_count
         FROM universities un
         WHERE un.status IN ('active', 'community') ${includeDemo ? "OR un.status = 'demo'" : ''}
         ORDER BY CASE WHEN un.status = 'active' THEN 0 WHEN un.status = 'community' THEN 1 ELSE 2 END, un.name`,
      );
      res.json({ universities: rows });
    }),
  );

  router.get(
    '/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const { rows } = await db.query('SELECT id, name, short_name, country, city, website, logo_url, status FROM universities WHERE id = $1', [
        req.params.id,
      ]);
      if (rows.length === 0) throw notFound('University not found');
      res.json({ university: rows[0] });
    }),
  );

  // Public: programs for the onboarding wizard. Community-suggested entries are
  // labeled is_official=false — the platform never claims official integration.
  router.get(
    '/:id/programs',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const uni = await db.query<{ id: string }>('SELECT id FROM universities WHERE id = $1', [req.params.id]);
      if (uni.rows.length === 0) throw notFound('University not found');
      const { rows } = await db.query(
        `SELECT p.id, p.name, p.code, p.degree_type, p.is_official, p.status,
                d.id AS department_id, d.name AS department_name
         FROM programs p
         LEFT JOIN departments d ON d.id = p.department_id
         WHERE p.university_id = $1 AND p.status = 'active'
         ORDER BY p.name`,
        [req.params.id],
      );
      res.json({ programs: rows });
    }),
  );

  router.post(
    '/',
    requireAuth,
    requireRole('admin'),
    validateBody(universitySchema),
    asyncHandler(async (req, res) => {
      const existing = await db.query('SELECT id FROM universities WHERE lower(name) = lower($1)', [req.body.name]);
      if (existing.rows.length > 0) throw conflict('A university with this name already exists');
      const { rows } = await db.query<{ id: string }>(
        'INSERT INTO universities (name, short_name, country, city, website, status) VALUES ($1, $2, $3, $4, $5, COALESCE($6, $7)) RETURNING *',
        [req.body.name, req.body.shortName ?? null, req.body.country ?? null, req.body.city ?? null, req.body.website ?? null, req.body.status ?? null, 'active'],
      );
      await audit(db, req.user!.id, 'university.create', 'university', rows[0].id, undefined, req.ip);
      res.status(201).json({ university: rows[0] });
    }),
  );

  router.patch(
    '/:id',
    requireAuth,
    requireRole('admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(universitySchema.partial()),
    asyncHandler(async (req, res) => {
      const existing = await db.query('SELECT id FROM universities WHERE id = $1', [req.params.id]);
      if (existing.rows.length === 0) throw notFound('University not found');
      const { rows } = await db.query<{ id: string }>(
        `UPDATE universities SET name = COALESCE($1, name), short_name = COALESCE($2, short_name),
           country = COALESCE($3, country), city = COALESCE($4, city), website = COALESCE($5, website),
           status = COALESCE($6, status), updated_at = now()
         WHERE id = $7 RETURNING *`,
        [req.body.name ?? null, req.body.shortName ?? null, req.body.country ?? null, req.body.city ?? null, req.body.website ?? null, req.body.status ?? null, req.params.id],
      );
      await audit(db, req.user!.id, 'university.update', 'university', req.params.id, undefined, req.ip);
      res.json({ university: rows[0] });
    }),
  );

  router.post(
    '/:id/programs',
    requireAuth,
    requireRole('admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(programSchema),
    asyncHandler(async (req, res) => {
      const uni = await db.query('SELECT id FROM universities WHERE id = $1', [req.params.id]);
      if (uni.rows.length === 0) throw notFound('University not found');
      if (req.body.departmentId) {
        const dept = await db.query<{ university_id: string | null }>('SELECT university_id FROM departments WHERE id = $1', [req.body.departmentId]);
        if (dept.rows.length === 0 || dept.rows[0].university_id !== req.params.id) {
          throw conflict('Department does not belong to this university');
        }
      }
      const dup = await db.query('SELECT id FROM programs WHERE university_id = $1 AND lower(name) = lower($2)', [req.params.id, req.body.name]);
      if (dup.rows.length > 0) throw conflict('This program already exists for the university');
      const { rows } = await db.query<{ id: string }>(
        'INSERT INTO programs (university_id, name, code, degree_type, department_id, is_official) VALUES ($1, $2, $3, $4, $5, COALESCE($6, false)) RETURNING *',
        [req.params.id, req.body.name, req.body.code ?? null, req.body.degreeType ?? null, req.body.departmentId ?? null, req.body.isOfficial ?? null],
      );
      await audit(db, req.user!.id, 'program.create', 'program', rows[0].id, undefined, req.ip);
      res.status(201).json({ program: rows[0] });
    }),
  );

  router.patch(
    '/programs/:id',
    requireAuth,
    requireRole('admin'),
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(programSchema.partial().extend({ status: z.enum(['active', 'archived']).optional() })),
    asyncHandler(async (req, res) => {
      const { rows } = await db.query(
        `UPDATE programs SET name = COALESCE($1, name), code = COALESCE($2, code), degree_type = COALESCE($3, degree_type),
           department_id = COALESCE($4, department_id), is_official = COALESCE($5, is_official),
           status = COALESCE($6, status), updated_at = now()
         WHERE id = $7 RETURNING *`,
        [req.body.name ?? null, req.body.code ?? null, req.body.degreeType ?? null, req.body.departmentId ?? null, req.body.isOfficial ?? null, req.body.status ?? null, req.params.id],
      );
      if (rows.length === 0) throw notFound('Program not found');
      await audit(db, req.user!.id, 'program.update', 'program', req.params.id, undefined, req.ip);
      res.json({ program: rows[0] });
    }),
  );

  return router;
}
