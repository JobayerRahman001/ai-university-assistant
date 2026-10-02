import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';

let ctx: TestContext;
let courseId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  const course = await request(ctx.app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${ctx.instructorToken}`)
    .send({ code: 'MISC101', title: 'Misc Workflows', credits: 3 });
  courseId = course.body.course.id;
  await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);
});

afterAll(async () => {
  await closeTestContext(ctx);
});

describe('Announcements', () => {
  it('instructor posts a course announcement; students get notified', async () => {
    const res = await request(ctx.app)
      .post('/api/announcements')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ courseId, title: 'Lab moved', body: 'The lab session moves to Friday.' });
    expect(res.status).toBe(201);

    const notes = await request(ctx.app).get('/api/notifications').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(notes.body.notifications.some((n: { type: string }) => n.type === 'announcement.new')).toBe(true);
  });

  it('admin posts a global announcement visible to everyone', async () => {
    await request(ctx.app)
      .post('/api/announcements')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ title: 'Campus closed', body: 'The campus is closed on Monday.' });

    const studentView = await request(ctx.app).get('/api/announcements').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(studentView.body.announcements.some((a: { title: string }) => a.title === 'Campus closed')).toBe(true);
  });

  it('students cannot post announcements', async () => {
    const res = await request(ctx.app)
      .post('/api/announcements')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ courseId, title: 'Spam', body: 'Students should not post.' });
    expect(res.status).toBe(403);
  });

  it('respects course visibility for enrolled students only', async () => {
    const student2View = await request(ctx.app).get('/api/announcements').set('Authorization', `Bearer ${ctx.student2Token}`);
    expect(student2View.body.announcements.some((a: { course_id: string | null }) => a.course_id === courseId)).toBe(false);
  });
});

describe('Notifications', () => {
  it('tracks unread count and supports read/read-all', async () => {
    const before = await request(ctx.app).get('/api/notifications/unread-count').set('Authorization', `Bearer ${ctx.studentToken}`);
    const countBefore = before.body.count;
    expect(countBefore).toBeGreaterThan(0);

    const list = await request(ctx.app).get('/api/notifications').set('Authorization', `Bearer ${ctx.studentToken}`);
    const first = list.body.notifications[0];
    await request(ctx.app).patch(`/api/notifications/${first.id}/read`).set('Authorization', `Bearer ${ctx.studentToken}`);
    const after = await request(ctx.app).get('/api/notifications/unread-count').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(after.body.count).toBe(countBefore - 1);

    const all = await request(ctx.app).post('/api/notifications/read-all').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(all.status).toBe(200);
    const zero = await request(ctx.app).get('/api/notifications/unread-count').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(zero.body.count).toBe(0);
  });
});

describe('Global search', () => {
  it('finds courses and assignments by query with role scoping', async () => {
    await request(ctx.app)
      .post('/api/assignments')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ courseId, title: 'Zephyr Project SearchTask', dueAt: new Date(Date.now() + 86400000).toISOString() });

    const res = await request(ctx.app).get('/api/search?q=zephyr').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.assignments).toHaveLength(1);

    const courseRes = await request(ctx.app).get('/api/search?q=MISC101').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(courseRes.body.courses).toHaveLength(1);
  });
});

describe('Dashboards & analytics', () => {
  it('student dashboard aggregates everything', async () => {
    const res = await request(ctx.app).get('/api/dashboard').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('student');
    expect(res.body.courses).toHaveLength(1);
    expect(res.body).toHaveProperty('cgpa');
    expect(res.body).toHaveProperty('attendancePercent');
    expect(res.body).toHaveProperty('studyProgress');
  });

  it('instructor dashboard shows their courses', async () => {
    const res = await request(ctx.app).get('/api/dashboard').set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('instructor');
    expect(res.body.courses).toHaveLength(1);
  });

  it('admin dashboard shows totals and system health', async () => {
    const res = await request(ctx.app).get('/api/dashboard').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('admin');
    expect(res.body.totals.students).toBeGreaterThanOrEqual(2);
    expect(res.body.systemHealth.database).toBeTruthy();
  });

  it('student analytics returns chart data', async () => {
    const res = await request(ctx.app).get('/api/analytics/student').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('attendanceByCourse');
    expect(res.body).toHaveProperty('assignmentCompletion');
    expect(res.body.creditProgress.earned).toBeGreaterThanOrEqual(0);
  });

  it('analytics endpoints are role-guarded', async () => {
    const a = await request(ctx.app).get('/api/analytics/student').set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(a.status).toBe(403);
    const b = await request(ctx.app).get('/api/analytics/admin').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(b.status).toBe(403);
  });
});

describe('Audit logging', () => {
  it('records sensitive operations', async () => {
    const res = await ctx.db.query<{ action: string }>(
      "SELECT action FROM audit_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10",
      [ctx.studentToken ? ctx.studentId : null],
    );
    const actions = res.rows.map((r) => r.action);
    expect(actions).toContain('auth.login');
  });
});
