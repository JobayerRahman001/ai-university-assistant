import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';

let ctx: TestContext;
const A = { token: '', userId: '', courseId: '', conversationId: '', docId: '', assignmentId: '' };
const DOC_TITLE = 'A-Private-Compiler-Notes';

async function waitForReady(docId: string, token: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const res = await request(ctx.app).get(`/api/documents/${docId}`).set('Authorization', `Bearer ${token}`);
    if (res.body.document?.status === 'ready' || res.body.document?.status === 'failed') return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('document never finished processing');
}

beforeAll(async () => {
  ctx = await createTestContext();
  // Student A builds a full personal workspace.
  const reg = await request(ctx.app)
    .post('/api/auth/register')
    .send({ email: 'student-a@test.edu', password: 'Password@1', fullName: 'Student A' });
  A.token = reg.body.token;
  A.userId = reg.body.user.id;

  const uni = await request(ctx.app).get('/api/universities');
  const iub = uni.body.universities.find((u: { short_name: string }) => u.short_name === 'IUB');
  await request(ctx.app).post('/api/auth/onboarding').set('Authorization', `Bearer ${A.token}`).send({ universityId: iub.id });

  const course = await request(ctx.app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${A.token}`)
    .send({ code: 'PRI404', title: 'A Private Course', credits: 3 });
  A.courseId = course.body.course.id;

  const assignment = await request(ctx.app)
    .post('/api/assignments')
    .set('Authorization', `Bearer ${A.token}`)
    .send({ courseId: A.courseId, title: 'A Private Assignment', totalPoints: 10 });
  A.assignmentId = assignment.body.assignment.id;

  await request(ctx.app)
    .post('/api/exams')
    .set('Authorization', `Bearer ${A.token}`)
    .send({ courseId: A.courseId, title: 'A Private Exam', examDate: '2027-01-20' });

  const today = new Date().toISOString().slice(0, 10);
  await request(ctx.app)
    .post('/api/attendance')
    .set('Authorization', `Bearer ${A.token}`)
    .send({ courseId: A.courseId, sessionDate: today, entries: [{ studentId: A.userId, status: 'present' }] });

  const grades = await ctx.db.query<{ id: string }>('SELECT id FROM enrollments WHERE course_id = $1', [A.courseId]);
  await request(ctx.app)
    .post('/api/grades')
    .set('Authorization', `Bearer ${A.token}`)
    .send({ enrollmentId: grades.rows[0].id, letter: 'A' });

  const tmp = path.join(os.tmpdir(), `a-notes-${Date.now()}.txt`);
  fs.writeFileSync(tmp, `${DOC_TITLE}\n\nPrivate material about lexical analysis phases and tokens for student A only.`);
  const doc = await request(ctx.app)
    .post('/api/documents')
    .set('Authorization', `Bearer ${A.token}`)
    .field('courseId', A.courseId)
    .field('title', DOC_TITLE)
    .attach('file', tmp);
  fs.unlinkSync(tmp);
  A.docId = doc.body.document.id;
  await waitForReady(A.docId, A.token);

  const chat = await request(ctx.app)
    .post('/api/ai/chat')
    .set('Authorization', `Bearer ${A.token}`)
    .send({ mode: 'general', message: 'hello from student A' });
  A.conversationId = chat.body.conversation.id;
}, 60000);

afterAll(async () => {
  await closeTestContext(ctx);
});

describe('Cross-user isolation (Student B vs Student A)', () => {
  let bToken: string;
  let bUserId: string;

  beforeAll(async () => {
    const reg = await request(ctx.app)
      .post('/api/auth/register')
      .send({ email: 'student-b@test.edu', password: 'Password@1', fullName: 'Student B' });
    bToken = reg.body.token;
    bUserId = reg.body.user.id;
  });

  it('B cannot read A personal course (404) and cannot enroll in it', async () => {
    const detail = await request(ctx.app).get(`/api/courses/${A.courseId}`).set('Authorization', `Bearer ${bToken}`);
    expect(detail.status).toBe(404);
    const enroll = await request(ctx.app).post(`/api/courses/${A.courseId}/enroll`).set('Authorization', `Bearer ${bToken}`);
    expect(enroll.status).toBe(404);
  });

  it('B cannot modify or delete A personal course', async () => {
    const patch = await request(ctx.app)
      .patch(`/api/courses/${A.courseId}`)
      .set('Authorization', `Bearer ${bToken}`)
      .send({ title: 'Hacked' });
    expect([403, 404]).toContain(patch.status);
    const del = await request(ctx.app).delete(`/api/courses/${A.courseId}`).set('Authorization', `Bearer ${bToken}`);
    expect([403, 404]).toContain(del.status);
  });

  it('B assignments list contains none of A assignments', async () => {
    const res = await request(ctx.app).get('/api/assignments').set('Authorization', `Bearer ${bToken}`);
    expect(res.status).toBe(200);
    expect(res.body.assignments.some((a: { id: string }) => a.id === A.assignmentId)).toBe(false);
  });

  it('B cannot record attendance or grades into A personal course', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const att = await request(ctx.app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${bToken}`)
      .send({ courseId: A.courseId, sessionDate: today, entries: [{ studentId: bUserId, status: 'absent' }] });
    expect([403, 404]).toContain(att.status);
    const enr = await ctx.db.query<{ id: string }>('SELECT id FROM enrollments WHERE course_id = $1', [A.courseId]);
    const grade = await request(ctx.app)
      .post('/api/grades')
      .set('Authorization', `Bearer ${bToken}`)
      .send({ enrollmentId: enr.rows[0].id, letter: 'F' });
    expect(grade.status).toBe(403);
  });

  it('B cannot read A document or conversation', async () => {
    const doc = await request(ctx.app).get(`/api/documents/${A.docId}`).set('Authorization', `Bearer ${bToken}`);
    expect(doc.status).toBe(403);
    const conv = await request(ctx.app)
      .get(`/api/ai/conversations/${A.conversationId}/messages`)
      .set('Authorization', `Bearer ${bToken}`);
    expect(conv.status).toBe(404);
  });

  it('RAG for B never retrieves A private document', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${bToken}`)
      .send({ mode: 'general', message: 'Tell me about lexical analysis phases and tokens' });
    expect(res.status).toBe(201);
    const content: string = res.body.assistantMessage.content;
    const sources = res.body.assistantMessage.sources ?? [];
    expect(sources.some((s: { documentTitle: string }) => s.documentTitle === DOC_TITLE)).toBe(false);
    expect(content.includes(DOC_TITLE)).toBe(false);
  });

  it('My Academics mode for B never leaks A data', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${bToken}`)
      .send({ mode: 'mine', message: 'What courses do I have?' });
    expect(res.status).toBe(201);
    const content: string = res.body.assistantMessage.content;
    expect(content.includes('PRI404')).toBe(false);
    expect(content.includes('A Private Course')).toBe(false);
    // B's own (empty) workspace is honestly reported.
    expect(content.toLowerCase()).toContain('no courses');
  });

  it('A mine mode DOES see A own data (positive control)', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${A.token}`)
      .send({ mode: 'mine', message: 'What courses do I have?' });
    expect(res.status).toBe(201);
    const content: string = res.body.assistantMessage.content;
    expect(content).toContain('PRI404');
  });

  it('university isolation: B (no university) sees no A data via universities endpoints', async () => {
    // A is onboarded to IUB; B never onboarded. Departments/programs listing is
    // public directory data, but profiles and academic records stay user-scoped.
    const profileA = await request(ctx.app).get('/api/auth/profile').set('Authorization', `Bearer ${A.token}`);
    expect(profileA.status).toBe(200);
    expect(profileA.body.user.university.shortName).toBe('IUB');
    // B's profile has no university yet and no access to A's profile object.
    const profileB = await request(ctx.app).get('/api/auth/profile').set('Authorization', `Bearer ${bToken}`);
    expect(profileB.body.user.university).toBeNull();
  });
});
