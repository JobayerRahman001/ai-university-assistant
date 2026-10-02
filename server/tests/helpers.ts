import { createPgliteAdapter } from '../src/db/pglite-adapter.js';
import { runMigrations } from '../src/db/migrate.js';
import { createApp } from '../src/app.js';
import type { DbAdapter } from '../src/db/adapter.js';
import type { Express } from 'express';
import request from 'supertest';

export interface TestContext {
  db: DbAdapter;
  app: Express;
  studentToken: string;
  student2Token: string;
  instructorToken: string;
  adminToken: string;
  studentId: string;
  student2Id: string;
  instructorId: string;
  adminId: string;
}

export async function createTestContext(): Promise<TestContext> {
  const db = await createPgliteAdapter(); // in-memory, isolated per test file
  await runMigrations(db);

  // Seed users directly (fast and deterministic).
  const { hashPassword } = await import('../src/utils/password.js');
  const hash = await hashPassword('Test@12345');

  const mkUser = async (email: string, fullName: string, role: string) => {
    const { rows } = await db.query<{ id: string }>(
      'INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [email, hash, fullName, role],
    );
    return rows[0].id;
  };

  const studentId = await mkUser('student@test.edu', 'Test Student', 'student');
  const student2Id = await mkUser('student2@test.edu', 'Second Student', 'student');  const instructorId = await mkUser('instructor@test.edu', 'Test Instructor', 'instructor');
  const adminId = await mkUser('admin@test.edu', 'Test Admin', 'admin');

  const login = async (email: string) => {
    const app = createApp(db);
    const res = await request(app).post('/api/auth/login').send({ email, password: 'Test@12345' });
    if (res.status !== 200) throw new Error(`login failed for ${email}: ${JSON.stringify(res.body)}`);
    return res.body.token as string;
  };

  const studentToken = await login('student@test.edu');
  const student2Token = await login('student2@test.edu');
  const instructorToken = await login('instructor@test.edu');
  const adminToken = await login('admin@test.edu');

  return {
    db,
    app: createApp(db),
    studentToken,
    student2Token,
    instructorToken,
    adminToken,
    studentId,
    student2Id,
    instructorId,
    adminId,
  };
}

export async function closeTestContext(ctx: TestContext): Promise<void> {
  await ctx.db.close();
}
