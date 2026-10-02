import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';

let ctx: TestContext;
let courseId: string;
let enrollmentId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  const course = await request(ctx.app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${ctx.instructorToken}`)
    .send({ code: 'ACD201', title: 'Academic Workflows', credits: 3 });
  courseId = course.body.course.id;
  await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);
  await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.student2Token}`);

  const enrollments = await ctx.db.query<{ id: string; student_id: string }>('SELECT id, student_id FROM enrollments WHERE course_id = $1', [courseId]);
  enrollmentId = enrollments.rows.find((r) => r.student_id === ctx.studentId)!.id;
});

afterAll(async () => {
  await closeTestContext(ctx);
});

describe('Assignments & submissions', () => {
  let assignmentId: string;

  it('instructor creates an assignment and students are notified', async () => {
    const due = new Date(Date.now() + 5 * 86400000).toISOString();
    const res = await request(ctx.app)
      .post('/api/assignments')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ courseId, title: 'Worksheet One', description: 'Do problems 1-5.', dueAt: due, totalPoints: 50 });
    expect(res.status).toBe(201);
    assignmentId = res.body.assignment.id;

    const notes = await request(ctx.app).get('/api/notifications').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(notes.body.notifications.some((n: { type: string }) => n.type === 'assignment.new')).toBe(true);
  });

  it('a different instructor cannot create assignments for the course', async () => {
    const other = await request(ctx.app)
      .post('/api/users')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ email: 'acd-prof@test.edu', password: 'Password@1', fullName: 'Other Acd Prof', role: 'instructor' });
    const login = await request(ctx.app).post('/api/auth/login').send({ email: other.body.user.email, password: 'Password@1' });
    const res = await request(ctx.app)
      .post('/api/assignments')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ courseId, title: 'Hijacked Assignment', totalPoints: 10 });
    expect(res.status).toBe(403);
  });

  it('student tracks progress then submits', async () => {
    const progress = await request(ctx.app)
      .post(`/api/assignments/${assignmentId}/submit`)
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ status: 'in_progress' });
    expect(progress.status).toBe(200);
    expect(progress.body.submission.status).toBe('in_progress');

    const empty = await request(ctx.app)
      .post(`/api/assignments/${assignmentId}/submit`)
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ status: 'submitted' });
    expect(empty.status).toBe(400);

    const submit = await request(ctx.app)
      .post(`/api/assignments/${assignmentId}/submit`)
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ status: 'submitted', notes: 'My solutions to problems 1-5.' });
    expect(submit.status).toBe(200);
    expect(submit.body.submission.status).toBe('submitted');
  });

  it('instructor grades the submission and the student gets notified', async () => {
    const subs = await request(ctx.app).get(`/api/assignments/${assignmentId}/submissions`).set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(subs.status).toBe(200);
    const mine = subs.body.submissions.find((s: { student_id: string }) => s.student_id === ctx.studentId);
    expect(mine.status).toBe('submitted');

    const grade = await request(ctx.app)
      .patch(`/api/assignments/submissions/${mine.submission_id}/grade`)
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ grade: 45, feedback: 'Solid work, watch problem 4.' });
    expect(grade.status).toBe(200);

    const notes = await request(ctx.app).get('/api/notifications').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(notes.body.notifications.some((n: { type: string }) => n.type === 'assignment.graded')).toBe(true);

    const list = await request(ctx.app).get('/api/assignments').set('Authorization', `Bearer ${ctx.studentToken}`);
    const row = list.body.assignments.find((a: { id: string }) => a.id === assignmentId);
    expect(row.submission_status).toBe('graded');
    expect(row.grade).toBe('45.00');
  });
});

describe('Exams', () => {
  it('instructor creates an exam; student sees it with course code', async () => {
    const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const res = await request(ctx.app)
      .post('/api/exams')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ courseId, title: 'Midterm Exam', examType: 'midterm', examDate: date, startTime: '10:00', durationMinutes: 90, room: 'Hall A' });
    expect(res.status).toBe(201);

    const list = await request(ctx.app).get('/api/exams?scope=upcoming').set('Authorization', `Bearer ${ctx.studentToken}`);
    const exam = list.body.exams.find((e: { id: string }) => e.id === res.body.exam.id);
    expect(exam).toBeTruthy();
    expect(exam.course_code).toBe('ACD201');
  });
});

describe('Attendance', () => {
  it('instructor records attendance; summaries compute percentages; low attendance warns', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const res = await request(ctx.app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({
        courseId,
        sessionDate: today,
        entries: [
          { studentId: ctx.studentId, status: 'present' },
          { studentId: ctx.student2Id, status: 'absent' },
        ],
      });
    expect(res.status).toBe(201);

    // Record a second session: student2 absent again → 0% (below default 75%).
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await request(ctx.app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({
        courseId,
        sessionDate: tomorrow,
        entries: [
          { studentId: ctx.studentId, status: 'late' },
          { studentId: ctx.student2Id, status: 'absent' },
        ],
      });

    const me = await request(ctx.app).get('/api/attendance/me').set('Authorization', `Bearer ${ctx.studentToken}`);
    const summary = me.body.summaries.find((s: { courseId: string }) => s.courseId === courseId);
    expect(summary.percent).toBe(100); // present + late both attended
    expect(summary.belowThreshold).toBe(false);

    const me2 = await request(ctx.app).get('/api/attendance/me').set('Authorization', `Bearer ${ctx.student2Token}`);
    const summary2 = me2.body.summaries.find((s: { courseId: string }) => s.courseId === courseId);
    expect(summary2.percent).toBe(0);
    expect(summary2.belowThreshold).toBe(true);

    const notes = await request(ctx.app).get('/api/notifications').set('Authorization', `Bearer ${ctx.student2Token}`);
    expect(notes.body.notifications.some((n: { type: string }) => n.type === 'attendance.low')).toBe(true);
  });

  it('upserts the same session date instead of duplicating', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await request(ctx.app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ courseId, sessionDate: today, entries: [{ studentId: ctx.studentId, status: 'absent' }] });
    const rows = await ctx.db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM attendance WHERE course_id = $1 AND student_id = $2 AND session_date = $3',
      [courseId, ctx.studentId, today],
    );
    expect(rows.rows[0].count).toBe(1);
  });

  it('students cannot record attendance', async () => {
    const res = await request(ctx.app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ courseId, sessionDate: '2026-10-01', entries: [{ studentId: ctx.studentId, status: 'present' }] });
    expect(res.status).toBe(403);
  });
});

describe('Grades, CGPA and what-if', () => {
  let ungradedCourseId: string;

  it('instructor posts a grade; CGPA reflects it; student notified', async () => {
    // Enroll the student in a second (ungraded) course for the what-if test.
    const extra = await request(ctx.app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ code: 'ACD202', title: 'Academic Workflows II', credits: 3 });
    ungradedCourseId = extra.body.course.id;
    await request(ctx.app).post(`/api/courses/${ungradedCourseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);

    const res = await request(ctx.app)
      .post('/api/grades')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ enrollmentId, letter: 'A-' });
    expect(res.status).toBe(201);

    const me = await request(ctx.app).get('/api/grades/me').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(me.body.courses).toHaveLength(1);
    expect(me.body.courses[0].letter).toBe('A-');
    expect(me.body.cgpa).toBe(3.7);
    expect(me.body.earnedCredits).toBe(3);

    const notes = await request(ctx.app).get('/api/notifications').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(notes.body.notifications.some((n: { type: string }) => n.type === 'grade.posted')).toBe(true);
  });

  it('validates grade letters', async () => {
    const res = await request(ctx.app)
      .post('/api/grades')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .send({ enrollmentId, letter: 'E++' });
    expect(res.status).toBe(422);
  });

  it('what-if projection is deterministic and correct', async () => {
    // Student has A- (3.7×3) in ACD201. Projecting an A in the ungraded ACD202 (3cr):
    const res = await request(ctx.app)
      .post('/api/grades/what-if')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ hypothetical: [{ courseId: ungradedCourseId, letter: 'A' }] });
    expect(res.status).toBe(200);
    // (3*3.7 + 3*4.0)/6 = 3.85
    expect(res.body.projectedCgpa).toBe(3.85);
    expect(res.body.currentCgpa).toBe(3.7);
  });
});
