import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await closeTestContext(ctx);
});

describe('Authentication', () => {
  it('rejects bad credentials', async () => {
    const res = await request(ctx.app).post('/api/auth/login').send({ email: 'student@test.edu', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rejects unknown routes without auth', async () => {
    const res = await request(ctx.app).get('/api/courses');
    expect(res.status).toBe(401);
  });

  it('returns the current user profile', async () => {
    const res = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('student@test.edu');
    expect(res.body.user.role).toBe('student');
  });

  it('self-registers a student with a student profile', async () => {
    const res = await request(ctx.app).post('/api/auth/register').send({
      email: 'newbie@test.edu',
      password: 'Password@1',
      fullName: 'New Student',
      studentNumber: '2026-CSE-999',
    });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('student');
    expect(res.body.token).toBeTruthy();

    const dup = await request(ctx.app).post('/api/auth/register').send({
      email: 'newbie@test.edu',
      password: 'Password@1',
      fullName: 'New Student',
    });
    expect(dup.status).toBe(409);
  });

  it('rejects weak passwords on register', async () => {
    const res = await request(ctx.app).post('/api/auth/register').send({
      email: 'weak@test.edu',
      password: 'short',
      fullName: 'Weak Password',
    });
    expect(res.status).toBe(422);
  });

  it('changes password and logs in with the new one', async () => {
    await request(ctx.app)
      .post('/api/auth/register')
      .send({ email: 'pwchange@test.edu', password: 'Password@1', fullName: 'Pw Change' });
    const login1 = await request(ctx.app).post('/api/auth/login').send({ email: 'pwchange@test.edu', password: 'Password@1' });
    const token = login1.body.token;

    const bad = await request(ctx.app)
      .patch('/api/auth/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'wrong', newPassword: 'NewPassword@1' });
    expect(bad.status).toBe(400);

    const ok = await request(ctx.app)
      .patch('/api/auth/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Password@1', newPassword: 'NewPassword@1' });
    expect(ok.status).toBe(200);

    const login2 = await request(ctx.app).post('/api/auth/login').send({ email: 'pwchange@test.edu', password: 'NewPassword@1' });
    expect(login2.status).toBe(200);
  });
});

describe('Role-based access control', () => {
  it('forbids students from admin endpoints', async () => {
    const res = await request(ctx.app).get('/api/users').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(403);
  });

  it('forbids instructors from admin endpoints', async () => {
    const res = await request(ctx.app).get('/api/users').set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(res.status).toBe(403);
  });

  it('allows admins to manage users', async () => {
    const res = await request(ctx.app).get('/api/users').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.users.length).toBeGreaterThanOrEqual(4);
    expect(res.body.meta).toBeTruthy();
  });

  it('allows admins to create an instructor account', async () => {
    const res = await request(ctx.app)
      .post('/api/users')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ email: 'prof@test.edu', password: 'Password@1', fullName: 'New Prof', role: 'instructor', title: 'Lecturer' });
    expect(res.status).toBe(201);
    const login = await request(ctx.app).post('/api/auth/login').send({ email: 'prof@test.edu', password: 'Password@1' });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('instructor');
  });

  it('prevents self-deactivation and self role change', async () => {
    const me = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${ctx.adminToken}`);
    const id = me.body.user.id;
    const de = await request(ctx.app)
      .patch(`/api/users/${id}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ isActive: false });
    expect(de.status).toBe(400);
    const role = await request(ctx.app)
      .patch(`/api/users/${id}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ role: 'student' });
    expect(role.status).toBe(400);
  });

  it('rejects tampered tokens', async () => {
    const res = await request(ctx.app).get('/api/auth/me').set('Authorization', 'Bearer garbage.token.here');
    expect(res.status).toBe(401);
  });
});
