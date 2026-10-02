import type { DbAdapter } from '../db/adapter.js';

export async function audit(
  db: DbAdapter,
  userId: string | null,
  action: string,
  entity?: string,
  entityId?: string,
  meta?: Record<string, unknown>,
  ip?: unknown,
): Promise<void> {
  try {
    await db.query('INSERT INTO audit_logs (user_id, action, entity, entity_id, meta, ip) VALUES ($1, $2, $3, $4, $5, $6)', [
      userId,
      action,
      entity ?? null,
      entityId ?? null,
      meta ? JSON.stringify(meta) : null,
      typeof ip === 'string' ? ip : null,
    ]);
  } catch {
    // Auditing must never break the request path.
  }
}
