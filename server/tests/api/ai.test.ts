import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let ctx: TestContext;
let courseId: string;
let documentId: string;

const sampleText = `Lecture: Databases and Transactions

A database transaction is a sequence of operations performed as a single logical unit of work. A transaction has four properties known as ACID: Atomicity, Consistency, Isolation, and Durability.

Atomicity means that either all operations of the transaction are reflected in the database or none are. Consistency means the transaction takes the database from one consistent state to another. Isolation means concurrent transactions do not interfere with each other. Durability means once a transaction commits, its changes persist even after a system failure.

Normalization is the process of organizing tables to reduce redundancy. First normal form (1NF) requires atomic column values. Second normal form (2NF) requires no partial dependency on a composite primary key. Third normal form (3NF) removes transitive dependencies.`;

beforeAll(async () => {
  ctx = await createTestContext();
  const course = await request(ctx.app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${ctx.instructorToken}`)
    .send({ code: 'AI401', title: 'AI Features', credits: 3 });
  courseId = course.body.course.id;
  await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);

  const tmp = path.join(os.tmpdir(), `db-${Date.now()}.txt`);
  fs.writeFileSync(tmp, sampleText);
  const up = await request(ctx.app)
    .post('/api/documents')
    .set('Authorization', `Bearer ${ctx.instructorToken}`)
    .field('courseId', courseId)
    .attach('file', tmp);
  fs.unlinkSync(tmp);
  documentId = up.body.document.id;
  await new Promise<void>((resolve) => {
    const poll = async () => {
      const res = await request(ctx.app).get(`/api/documents/${documentId}`).set('Authorization', `Bearer ${ctx.instructorToken}`);
      if (res.body.document?.status === 'ready') resolve();
      else setTimeout(poll, 250);
    };
    poll();
  });
}, 30000);

afterAll(async () => {
  await closeTestContext(ctx);
});

describe('Quiz generation and attempts', () => {
  it('generates a quiz from the document in offline extractive mode', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/quizzes')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ documentId, count: 5, types: ['mcq', 'true_false', 'short_answer'] });
    expect(res.status).toBe(201);
    expect(res.body.questionCount).toBe(5);
    expect(res.body.generationMode).toBe('extractive');
  });

  it('serves the quiz without revealing correct answers', async () => {
    const quizzes = await request(ctx.app).get('/api/ai/quizzes').set('Authorization', `Bearer ${ctx.studentToken}`);
    const quizId = quizzes.body.quizzes[0].id;
    const res = await request(ctx.app).get(`/api/ai/quizzes/${quizId}`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.questions.length).toBeGreaterThan(0);
    for (const q of res.body.questions) {
      expect(q.correct_answer).toBeUndefined();
      expect(q.explanation).toBeUndefined();
    }
  });

  it('scores attempts and returns a full review with explanations', async () => {
    const quizzes = await request(ctx.app).get('/api/ai/quizzes').set('Authorization', `Bearer ${ctx.studentToken}`);
    const quizId = quizzes.body.quizzes[0].id;
    const detail = await request(ctx.app).get(`/api/ai/quizzes/${quizId}`).set('Authorization', `Bearer ${ctx.studentToken}`);
    const answers: Record<string, string> = {};
    for (const q of detail.body.questions) answers[q.id] = 'True'; // some right, some wrong
    const res = await request(ctx.app)
      .post(`/api/ai/quizzes/${quizId}/attempts`)
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ answers });
    expect(res.status).toBe(201);
    expect(res.body.total).toBe(res.body.review.length);
    expect(res.body.score).toBeLessThanOrEqual(res.body.total);
    for (const item of res.body.review) {
      expect(item.correctAnswer).toBeTruthy();
      expect(item.explanation).toBeTruthy();
    }
  });

  it('hides other users quizzes', async () => {
    const quizzes = await request(ctx.app).get('/api/ai/quizzes').set('Authorization', `Bearer ${ctx.studentToken}`);
    const quizId = quizzes.body.quizzes[0].id;
    const res = await request(ctx.app).get(`/api/ai/quizzes/${quizId}`).set('Authorization', `Bearer ${ctx.student2Token}`);
    expect(res.status).toBe(404);
  });
});

describe('Flashcards', () => {
  it('generates flashcards from course material', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/flashcards/generate')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ courseId, count: 6 });
    expect(res.status).toBe(201);
    expect(res.body.created).toBeGreaterThan(0);
  });

  it('lists flashcards with stats and supports review updates', async () => {
    const list = await request(ctx.app).get('/api/ai/flashcards').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(list.body.flashcards.length).toBeGreaterThan(0);
    expect(list.body.stats).toBeTruthy();
    const card = list.body.flashcards[0];
    const patch = await request(ctx.app)
      .patch(`/api/ai/flashcards/${card.id}`)
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ status: 'mastered', isDifficult: false });
    expect(patch.status).toBe(200);
    const after = await request(ctx.app).get('/api/ai/flashcards?status=mastered').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(after.body.flashcards.some((c: { id: string }) => c.id === card.id)).toBe(true);
  });
});

describe('Study plans', () => {
  it('creates a deterministic plan with tasks', async () => {
    const exam = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const res = await request(ctx.app)
      .post('/api/ai/study-plans')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ courseId, examDate: exam, hoursPerDay: 2, topics: ['ACID properties', 'Normalization'], confidence: 'medium' });
    expect(res.status).toBe(201);
    expect(res.body.plan.title).toContain('AI401');
  });

  it('completes, skips, and regenerates tasks', async () => {
    const plans = await request(ctx.app).get('/api/ai/study-plans').set('Authorization', `Bearer ${ctx.studentToken}`);
    const planId = plans.body.plans[0].id;
    const detail = await request(ctx.app).get(`/api/ai/study-plans/${planId}`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(detail.body.tasks.length).toBeGreaterThanOrEqual(2);

    const first = detail.body.tasks[0];
    await request(ctx.app)
      .patch(`/api/ai/study-plans/${planId}/tasks/${first.id}`)
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ status: 'completed' });
    const second = detail.body.tasks[1];
    await request(ctx.app)
      .patch(`/api/ai/study-plans/${planId}/tasks/${second.id}`)
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ status: 'skipped' });

    const regen = await request(ctx.app).post(`/api/ai/study-plans/${planId}/regenerate`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(regen.status).toBe(200);
    const pending = regen.body.tasks.filter((t: { status: string }) => t.status === 'pending');
    expect(pending.length).toBeGreaterThan(0);
    // Pending tasks rescheduled to today or later.
    const today = new Date().toISOString().slice(0, 10);
    for (const t of pending) expect(t.task_date >= today).toBe(true);
  });
});

describe('Conversations', () => {
  it('renames and deletes a conversation', async () => {
    const chat = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ mode: 'general', message: 'Remind me how ACID works' });
    const conversationId = chat.body.conversation.id;

    const rename = await request(ctx.app)
      .patch(`/api/ai/conversations/${conversationId}`)
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ title: 'ACID revision' });
    expect(rename.status).toBe(200);

    const messages = await request(ctx.app)
      .get(`/api/ai/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(messages.body.messages.length).toBe(2);
    expect(messages.body.conversation.title).toBe('ACID revision');

    const del = await request(ctx.app).delete(`/api/ai/conversations/${conversationId}`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(del.status).toBe(200);
  });

  it('keeps conversation ownership isolated', async () => {
    const chat = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ mode: 'general', message: 'private question' });
    const res = await request(ctx.app)
      .get(`/api/ai/conversations/${chat.body.conversation.id}/messages`)
      .set('Authorization', `Bearer ${ctx.student2Token}`);
    expect(res.status).toBe(404);
  });

  it('reports AI status honestly', async () => {
    const res = await request(ctx.app).get('/api/ai/status').set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.llmConfigured).toBe(false);
    expect(res.body.embeddingModel).toBeTruthy();
  });
});
