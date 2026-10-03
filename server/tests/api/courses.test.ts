import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';

let ctx: TestContext;
let courseId: string;
let personalCourseId: string;
let instructor2Token: string;
let instructor2Id: string;

beforeAll(async () => {
  ctx = await createTestContext();
  // A second instructor to test cross-instructor access denial.
  const created = await request(ctx.app)
    .post('/api/users')
    .set('Authorization', `Bearer ${ctx.adminToken}`)
    .send({ email: 'prof2@test.edu', password: 'Password@1', fullName: 'Other Prof', role: 'instructor' });
  const login = await request(ctx.app).post('/api/auth/login').send({ email: 'prof2@test.edu', password: 'Password@1' });
  instructor2Token = login.body.token;
  instructor2Id = created.body.user.id;
});

afterAll(async () => {
  await closeTestContext(ctx);
});

async function createCourse(token: string, overrides: Record<string, unknown> = {}) {
  const res = await request(ctx.app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${token}`)
    .send({
      code: 'TST101',
      title: 'Introduction to Testing',
      credits: 3,
      description: 'A course about testing.',
      ...overrides,
    });
  return res;
}

describe('Courses', () => {
  it('lets an instructor create a course', async () => {
    const res = await createCourse(ctx.instructorToken, { code: 'TST101' });
    expect(res.status).toBe(201);
    courseId = res.body.course.id;
    expect(res.body.course.instructor_id).toBe(ctx.instructorId);
  });

  it('rejects duplicate code in the same (null) session', async () => {
    const res = await createCourse(ctx.instructorToken, { code: 'TST101' });
    expect(res.status).toBe(409);
  });

  it('prevents instructors from creating courses for someone else', async () => {
    const res = await createCourse(ctx.instructorToken, { code: 'HACK101', instructorId: instructor2Id });
    expect(res.status).toBe(403);
  });

  it('lets a student create a PERSONAL course (auto-enrolled, owned)', async () => {
    const res = await createCourse(ctx.studentToken, { code: 'STU999' });
    expect(res.status).toBe(201);
    personalCourseId = res.body.course.id;
    expect(res.body.course.is_personal).toBe(true);
    expect(res.body.course.owner_id).toBeTruthy();
    // Owner is auto-enrolled and sees it in their enrolled list.
    const mine = await request(ctx.app).get('/api/courses').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(mine.body.courses.some((c: { id: string }) => c.id === personalCourseId)).toBe(true);
    // Other students never see someone else's personal course, even browsing all.
    const other = await request(ctx.app).get('/api/courses?scope=all').set('Authorization', `Bearer ${ctx.student2Token}`);
    expect(other.body.courses.some((c: { id: string }) => c.id === personalCourseId)).toBe(false);
    // Direct GET by another student is a 404 (hidden — existence not revealed).
    const direct = await request(ctx.app).get(`/api/courses/${personalCourseId}`).set('Authorization', `Bearer ${ctx.student2Token}`);
    expect(direct.status).toBe(404);
  });

  it('lets a student enroll and see the course', async () => {
    const res = await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(201);
    const mine = await request(ctx.app).get('/api/courses').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(mine.body.courses.some((c: { id: string }) => c.id === courseId)).toBe(true);
  });

  it('rejects double enrollment', async () => {
    const res = await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(409);
  });

  it('gives the course detail with stats and enrollment info', async () => {
    const res = await request(ctx.app).get(`/api/courses/${courseId}`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.course.code).toBe('TST101');
    expect(res.body.stats.students).toBe(1);
    expect(res.body.myEnrollment).toBeTruthy();
    expect(res.body.canManage).toBe(false);
  });

  it('lists the roster for the managing instructor only', async () => {
    const owner = await request(ctx.app).get(`/api/courses/${courseId}/students`).set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(owner.status).toBe(200);
    expect(owner.body.students[0].email).toBe('student@test.edu');
    const other = await request(ctx.app).get(`/api/courses/${courseId}/students`).set('Authorization', `Bearer ${instructor2Token}`);
    expect(other.status).toBe(403);
    const student = await request(ctx.app).get(`/api/courses/${courseId}/students`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(student.status).toBe(403);
  });

  it('blocks a non-enrolled student from course assistant features', async () => {
    const chat = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${ctx.student2Token}`)
      .send({ mode: 'course', courseId, message: 'hello' });
    expect(chat.status).toBe(403);
  });

  it('lets the student drop and re-enroll', async () => {
    await request(ctx.app).delete(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);
    const again = await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(again.status).toBe(201);
  });

  it('supports course search by code and title', async () => {
    const res = await request(ctx.app)
      .get('/api/courses?scope=all&q=TST101')
      .set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(res.body.courses.some((c: { code: string }) => c.code === 'TST101')).toBe(true);
  });
});

describe('Departments and sessions', () => {
  it('only admins can create departments', async () => {
    const denied = await request(ctx.app)
      .post('/api/departments')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ name: 'Physics', code: 'PHY' });
    expect(denied.status).toBe(403);
    const ok = await request(ctx.app).post('/api/departments').set('Authorization', `Bearer ${ctx.adminToken}`).send({ name: 'Physics', code: 'PHY' });
    expect(ok.status).toBe(201);
  });

  it('only admins can create academic sessions and set the current one', async () => {
    const ok = await request(ctx.app)
      .post('/api/academic-sessions')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ name: 'Summer 2026', startDate: '2026-06-01', endDate: '2026-08-31' });
    expect(ok.status).toBe(201);
    const set = await request(ctx.app)
      .patch(`/api/academic-sessions/${ok.body.session.id}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ isCurrent: true });
    expect(set.status).toBe(200);
    const list = await request(ctx.app).get('/api/academic-sessions').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(list.body.sessions.filter((s: { is_current: boolean }) => s.is_current)).toHaveLength(1);
  });
});
