import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';

let ctx: TestContext;
let studentToken: string;
const CSV_GOOD = `course_code,course_name,credits,grade
CSV101,Intro to CSV Import,3,A
CSV102,Advanced Importing,4,B+
CSV103,No Grade Yet,3,`;
const CSV_INVALID = `course_code,course_name,credits,grade
BAD,Zero Credits Not Allowed,0,A
,Empty Code,3,A
X1,Bad Credits,abc,A
LONGCODE99999999999999,Bad Grade,2,Z+`;

beforeAll(async () => {
  ctx = await createTestContext();
  studentToken = ctx.studentToken;
});

afterAll(async () => {
  await closeTestContext(ctx);
});

describe('CSV import — preview', () => {
  it('validates a good CSV: valid + no-grade rows accepted', async () => {
    const res = await request(ctx.app)
      .post('/api/import/grades/preview')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ csv: CSV_GOOD });
    expect(res.status).toBe(200);
    expect(res.body.summary).toEqual({ total: 3, valid: 3, errors: 0, duplicates: 0 });
  });

  it('flags every problem row with clear errors', async () => {
    const res = await request(ctx.app)
      .post('/api/import/grades/preview')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ csv: CSV_INVALID });
    expect(res.status).toBe(200);
    const rows = res.body.rows;
    expect(rows[0].status).toBe('error'); // code too short
    expect(rows[1].status).toBe('error'); // empty code
    expect(rows[2].status).toBe('error'); // non-numeric credits
    expect(rows[3].status).toBe('error'); // invalid grade letter
    expect(rows.every((r: { errors: string[] }) => r.errors.length > 0)).toBe(true);
    expect(res.body.summary.errors).toBe(4);
  });

  it('rejects CSVs with missing required columns', async () => {
    const res = await request(ctx.app)
      .post('/api/import/grades/preview')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ csv: 'code,name\nCSE1,Compiler' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CSV_INVALID');
  });

  it('rejects malformed CSV (unclosed quote)', async () => {
    const res = await request(ctx.app)
      .post('/api/import/grades/preview')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ csv: 'course_code,course_name,credits,grade\nCSV1,"Unclosed,3,A' });
    expect(res.status).toBe(422);
  });

  it('provides a downloadable template', async () => {
    const res = await request(ctx.app).get('/api/import/grades/template').set('Authorization', `Bearer ${studentToken}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('course_code,course_name,credits,grade');
  });
});

describe('CSV import — confirm', () => {
  it('imports valid rows as personal courses + enrollments + grades', async () => {
    const res = await request(ctx.app)
      .post('/api/import/grades/confirm')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ csv: CSV_GOOD, mode: 'skip' });
    expect(res.status).toBe(201);
    expect(res.body.created).toBe(3);
    expect(res.body.gradesSet).toBe(2);

    // Data belongs to the importing student and feeds CGPA.
    const grades = await request(ctx.app).get('/api/grades/me').set('Authorization', `Bearer ${studentToken}`);
    expect(grades.body.courses.some((c: { courseCode: string }) => c.courseCode === 'CSV101')).toBe(true);
    expect(grades.body.cgpa).toBeGreaterThan(3); // A + B+ across 7 credits → 3.57
    const mine = await request(ctx.app).get('/api/courses').set('Authorization', `Bearer ${studentToken}`);
    expect(mine.body.courses.some((c: { code: string }) => c.code === 'CSV103')).toBe(true);
  });

  it('skips duplicates in skip mode and updates grades in update mode', async () => {
    const skip = await request(ctx.app)
      .post('/api/import/grades/confirm')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ csv: CSV_GOOD, mode: 'skip' });
    expect(skip.body.created).toBe(0);
    expect(skip.body.skipped).toBe(3);

    const updated = CSV_GOOD.replace('CSV101,Intro to CSV Import,3,A', 'CSV101,Intro to CSV Import,3,B');
    const upd = await request(ctx.app)
      .post('/api/import/grades/confirm')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ csv: updated, mode: 'update' });
    expect(upd.status).toBe(201);
    // CSV101 changes A→B; CSV102 re-sets B+; both count as grade writes.
    expect(upd.body.gradesSet).toBe(2);

    const grades = await request(ctx.app).get('/api/grades/me').set('Authorization', `Bearer ${studentToken}`);
    const row = grades.body.courses.find((c: { courseCode: string }) => c.courseCode === 'CSV101');
    expect(row.letter).toBe('B');
  });

  it('never imports rows with validation errors', async () => {
    const res = await request(ctx.app)
      .post('/api/import/grades/confirm')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ csv: CSV_INVALID, mode: 'skip' });
    expect(res.status).toBe(201);
    expect(res.body.created).toBe(0);
    expect(res.body.errors.length).toBe(4);
    const courses = await request(ctx.app).get('/api/courses').set('Authorization', `Bearer ${studentToken}`);
    expect(courses.body.courses.some((c: { code: string }) => c.code === 'BAD')).toBe(false);
  });

  it('scopes imported data per student (B cannot see A imports)', async () => {
    const res = await request(ctx.app).get('/api/courses').set('Authorization', `Bearer ${ctx.student2Token}`);
    expect(res.body.courses.some((c: { code: string }) => c.code === 'CSV101')).toBe(false);
  });
});

describe('AI diagnostics (admin-only, honest when unconfigured)', () => {
  it('forbids students', async () => {
    const res = await request(ctx.app).get('/api/ai/diagnostics').set('Authorization', `Bearer ${studentToken}`);
    expect(res.status).toBe(403);
  });

  it('reports honest unconfigured status for admins (no key material)', async () => {
    const res = await request(ctx.app).get('/api/ai/diagnostics').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.llmConfigured).toBe(false);
    expect(res.body.chatModel).toBeNull();
    expect(res.body.embeddingModel).toBe('local-hash-v1');
    expect(JSON.stringify(res.body)).not.toMatch(/sk-|key"/i);
  });

  it('connection test reports not_configured without a key', async () => {
    const res = await request(ctx.app).post('/api/ai/diagnostics/test').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.reason).toBe('not_configured');
  });
});

describe('AI My Academics mode', () => {
  it('answers CGPA questions from the student own database data (offline mode)', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ mode: 'mine', message: 'What is my CGPA and how many credits have I completed?' });
    expect(res.status).toBe(201);
    const content: string = res.body.assistantMessage.content;
    expect(content).toMatch(/CGPA/i);
    // Final state after the update-mode test: B(3.0×3) + B+(3.3×4) over 7 credits = 3.17
    expect(content).toContain('3.17');
    expect(content).toContain('7 earned credit');
  });

  it('lists upcoming assignments and honestly reports empty exam schedules', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ mode: 'mine', message: 'What exams are coming up?' });
    expect(res.status).toBe(201);
    expect(res.body.assistantMessage.content).toContain('No upcoming exams');
  });
});
