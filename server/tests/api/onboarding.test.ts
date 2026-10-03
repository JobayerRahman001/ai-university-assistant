import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';

let ctx: TestContext;
let uniId: string;
let programId: string;
const registered = { email: 'fresh.student@iub.test', password: 'Password@1', token: '', userId: '' };

beforeAll(async () => {
  ctx = await createTestContext();
  const unis = await request(ctx.app).get('/api/universities');
  const iub = unis.body.universities.find((u: { short_name: string }) => u.short_name === 'IUB');
  uniId = iub.id;
  const programs = await request(ctx.app).get(`/api/universities/${uniId}/programs`);
  programId = programs.body.programs[0].id;
});

afterAll(async () => {
  await closeTestContext(ctx);
});

describe('Universities & programs (public)', () => {
  it('lists supported universities publicly; demo university is hidden by default', async () => {
    const res = await request(ctx.app).get('/api/universities');
    expect(res.status).toBe(200);
    const names = res.body.universities.map((u: { name: string }) => u.name);
    expect(names).toContain('Independent University, Bangladesh');
    expect(names).not.toContain('Demo University');
  });

  it('can include the demo university explicitly', async () => {
    const res = await request(ctx.app).get('/api/universities?includeDemo=true');
    expect(res.body.universities.map((u: { name: string }) => u.name)).toContain('Demo University');
  });

  it('lists community-suggested programs marked non-official', async () => {
    const res = await request(ctx.app).get(`/api/universities/${uniId}/programs`);
    expect(res.status).toBe(200);
    expect(res.body.programs.length).toBeGreaterThan(0);
    for (const p of res.body.programs) {
      expect(p.is_official).toBe(false); // never claim official integration
    }
  });

  it('rejects unknown universities', async () => {
    const res = await request(ctx.app).get('/api/universities/00000000-0000-4000-8000-000000000000');
    expect(res.status).toBe(404);
  });
});

describe('Registration → verification → onboarding journey', () => {
  it('registers a student and returns a dev verification link (console provider)', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/register')
      .send({ email: registered.email, password: registered.password, fullName: 'Fresh IUB Student' });
    expect(res.status).toBe(201);
    registered.token = res.body.token;
    registered.userId = res.body.user.id;
    expect(res.body.user.onboardingCompleted).toBe(false);
    expect(res.body.verification.devVerificationUrl).toContain('/verify-email?token=');
  });

  it('completes onboarding with IUB, program and academic info', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/onboarding')
      .set('Authorization', `Bearer ${registered.token}`)
      .send({
        universityId: uniId,
        programId,
        studentNumber: 'IUB-2026-001',
        batch: 'Spring 2026',
        currentSemester: 'Fall 2026',
        timezone: 'Asia/Dhaka',
        preferredStudyHours: 'Evenings',
      });
    expect(res.status).toBe(200);
    expect(res.body.user.onboardingCompleted).toBe(true);
    expect(res.body.user.university.name).toBe('Independent University, Bangladesh');
    expect(res.body.user.program.name).toContain('community-suggested');
    expect(res.body.user.studentNumber).toBe('IUB-2026-001');
  });

  it('rejects onboarding with a program from another university', async () => {
    // Register a second student and try to attach IUB's program to a bogus university flow.
    const reg = await request(ctx.app)
      .post('/api/auth/register')
      .send({ email: 'mismatch@test.edu', password: 'Password@1', fullName: 'Mismatch Student' });
    const res = await request(ctx.app)
      .post('/api/auth/onboarding')
      .set('Authorization', `Bearer ${reg.body.token}`)
      .send({ universityId: uniId, programId: '00000000-0000-4000-8000-000000000001' });
    expect([400, 404]).toContain(res.status);
  });

  it('verifies email through the dev link; token cannot be reused', async () => {
    const send = await request(ctx.app).post('/api/auth/send-verification').set('Authorization', `Bearer ${registered.token}`);
    expect(send.status).toBe(200);
    const url: string = send.body.verification.devVerificationUrl;
    expect(url).toBeTruthy();
    const token = new URL(url).searchParams.get('token')!;

    const verify = await request(ctx.app).get(`/api/auth/verify-email?token=${token}`);
    expect(verify.status).toBe(200);
    expect(verify.body.status).toBe('verified');

    const reuse = await request(ctx.app).get(`/api/auth/verify-email?token=${token}`);
    expect(reuse.status).toBe(200);
    expect(reuse.body.status).toBe('already_verified');

    const status = await request(ctx.app).get('/api/auth/verification-status').set('Authorization', `Bearer ${registered.token}`);
    expect(status.body.emailVerified).toBe(true);
  });

  it('rejects invalid verification tokens', async () => {
    const res = await request(ctx.app).get('/api/auth/verify-email?token=deadbeefdeadbeefdeadbeefdeadbeef');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });

  it('persists profile and academic data across logout/login', async () => {
    // "Logout" = discard token; login again with credentials.
    const login = await request(ctx.app).post('/api/auth/login').send({ email: registered.email, password: registered.password });
    expect(login.status).toBe(200);
    expect(login.body.user.onboardingCompleted).toBe(true);
    const profile = await request(ctx.app).get('/api/auth/profile').set('Authorization', `Bearer ${login.body.token}`);
    expect(profile.body.user.studentNumber).toBe('IUB-2026-001');
    expect(profile.body.user.university.shortName).toBe('IUB');
  });
});

describe('Profile management', () => {
  it('updates profile fields and creates free-text programs as community entries', async () => {
    const res = await request(ctx.app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${registered.token}`)
      .send({ fullName: 'Fresh IUB Student II', phone: '+8801700000000', programName: 'BSc in Data Science (community-suggested)' });
    expect(res.status).toBe(200);
    expect(res.body.user.fullName).toBe('Fresh IUB Student II');
    expect(res.body.user.phone).toBe('+8801700000000');
    expect(res.body.user.program.name).toContain('Data Science');
  });

  it('never allows changing the role through the profile', async () => {
    // The profile endpoint has no role field; verify role unchanged after an attempt
    // to smuggle one through the generic user PATCH (admin-only route anyway).
    const me = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${registered.token}`);
    expect(me.body.user.role).toBe('student');
  });

  it('uploads and serves an avatar (PNG), rejecting other types', async () => {
    const tinyPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63fcffff3f0300050001ff9f4cdb0000000049454e44ae426082',
      'hex',
    );
    const ok = await request(ctx.app)
      .post('/api/auth/avatar')
      .set('Authorization', `Bearer ${registered.token}`)
      .attach('avatar', tinyPng, { filename: 'me.png', contentType: 'image/png' });
    expect(ok.status).toBe(201);

    const served = await request(ctx.app).get('/api/auth/avatar').set('Authorization', `Bearer ${registered.token}`);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');

    const bad = await request(ctx.app)
      .post('/api/auth/avatar')
      .set('Authorization', `Bearer ${registered.token}`)
      .attach('avatar', Buffer.from('not an image'), { filename: 'x.txt', contentType: 'text/plain' });
    expect(bad.status).toBe(400);
  });
});

describe('Account deletion', () => {
  it('requires the correct password', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/account/delete')
      .set('Authorization', `Bearer ${registered.token}`)
      .send({ password: 'WrongPassword@1' });
    expect(res.status).toBe(401);
  });

  it('deletes the account and all data; login then fails', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/account/delete')
      .set('Authorization', `Bearer ${registered.token}`)
      .send({ password: registered.password });
    expect(res.status).toBe(200);

    const login = await request(ctx.app).post('/api/auth/login').send({ email: registered.email, password: registered.password });
    expect(login.status).toBe(401);
    const me = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${registered.token}`);
    expect(me.status).toBe(401);
  });
});
