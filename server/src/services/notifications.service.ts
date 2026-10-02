import type { DbAdapter } from '../db/adapter.js';

export interface NotificationInput {
  userId: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
}

export const notifications = {
  async create(db: DbAdapter, input: NotificationInput): Promise<void> {
    await db.query('INSERT INTO notifications (user_id, type, title, body, link) VALUES ($1, $2, $3, $4, $5)', [
      input.userId,
      input.type,
      input.title,
      input.body ?? null,
      input.link ?? null,
    ]);
  },

  /** Creates a notification only if an identical unread one doesn't already exist (dedupe for deadline reminders). */
  async createOnce(db: DbAdapter, input: NotificationInput): Promise<boolean> {
    const existing = await db.query(
      'SELECT id FROM notifications WHERE user_id = $1 AND type = $2 AND link IS NOT DISTINCT FROM $3 AND read_at IS NULL',
      [input.userId, input.type, input.link ?? null],
    );
    if (existing.rows.length > 0) return false;
    await notifications.create(db, input);
    return true;
  },

  async unreadCount(db: DbAdapter, userId: string): Promise<number> {
    const { rows } = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL', [
      userId,
    ]);
    return rows[0].count;
  },
};
