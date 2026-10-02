import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createTestContext, closeTestContext, type TestContext } from '../helpers.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let ctx: TestContext;
let courseId: string;
let documentId: string;

const sampleText = `Unit 4: Sorting Algorithms

Bubble sort is a simple comparison sort that repeatedly steps through the list and swaps adjacent elements if they are in the wrong order. The pass through the list is repeated until the list is sorted. Bubble sort has O(n squared) time complexity in the average and worst cases.

Merge sort is a divide and conquer algorithm. Merge sort divides the array into two halves, recursively sorts the halves, and then merges the sorted halves. Merge sort is a stable sort with O(n log n) time complexity.

Quicksort picks a pivot element and partitions the array around the pivot. Quicksort has average case O(n log n) complexity but O(n squared) worst case. The choice of pivot strategy affects performance.

Heap sort builds a binary heap from the data and repeatedly extracts the maximum element. Heap sort runs in O(n log n) time and is not stable.

Counting sort is an integer sorting algorithm that operates by counting the number of objects with distinct key values. Counting sort runs in linear time when the range of keys k is O(n).`;

beforeAll(async () => {
  ctx = await createTestContext();
  const course = await request(ctx.app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${ctx.instructorToken}`)
    .send({ code: 'DOC301', title: 'Document Processing', credits: 3 });
  courseId = course.body.course.id;
  await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.studentToken}`);
  await request(ctx.app).post(`/api/courses/${courseId}/enroll`).set('Authorization', `Bearer ${ctx.student2Token}`);
});

afterAll(async () => {
  await closeTestContext(ctx);
});

async function waitForDocumentStatus(id: string, token: string, expected: string[], timeoutMs = 20000): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await request(ctx.app).get(`/api/documents/${id}`).set('Authorization', `Bearer ${token}`);
    if (res.status === 200 && expected.includes(res.body.document.status)) return res.body.document;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Document ${id} did not reach status ${expected.join('/')} in time`);
}

describe('Document pipeline', () => {
  it('uploads a txt file and processes it to READY with chunks', async () => {
    const tmp = path.join(os.tmpdir(), `sorting-${Date.now()}.txt`);
    fs.writeFileSync(tmp, sampleText);

    const res = await request(ctx.app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${ctx.instructorToken}`)
      .field('courseId', courseId)
      .field('title', 'Sorting Algorithms Lecture')
      .attach('file', tmp);
    fs.unlinkSync(tmp);

    expect(res.status).toBe(202);
    expect(['processing', 'ready']).toContain(res.body.document.status);
    documentId = res.body.document.id;

    const doc = await waitForDocumentStatus(documentId, ctx.instructorToken, ['ready']);
    expect(doc.status).toBe('ready');
    expect(doc.chunk_count).toBeGreaterThanOrEqual(2);
    expect(doc.embedding_model).toBeTruthy();
  });

  it('rejects unsupported file types', async () => {
    const tmp = path.join(os.tmpdir(), `evil-${Date.now()}.exe`);
    fs.writeFileSync(tmp, 'MZ fake binary');
    const res = await request(ctx.app).post('/api/documents').set('Authorization', `Bearer ${ctx.instructorToken}`).attach('file', tmp);
    fs.unlinkSync(tmp);
    expect([400, 500]).toContain(res.status);
  });

  it('enrolled students can read but not delete the course document', async () => {
    const doc = await request(ctx.app).get(`/api/documents/${documentId}`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(doc.status).toBe(200);
    expect(doc.body.document.course_code).toBe('DOC301');

    const del = await request(ctx.app).delete(`/api/documents/${documentId}`).set('Authorization', `Bearer ${ctx.studentToken}`);
    expect(del.status).toBe(403);
  });

  it('isolates documents: non-enrolled students cannot access', async () => {
    const outsider = await request(ctx.app)
      .post('/api/auth/register')
      .send({ email: 'outsider@test.edu', password: 'Password@1', fullName: 'Out Sider' });
    const res = await request(ctx.app)
      .get(`/api/documents/${documentId}`)
      .set('Authorization', `Bearer ${outsider.body.token}`);
    expect(res.status).toBe(403);
  });

  it('uploader can delete the document', async () => {
    const tmp = path.join(os.tmpdir(), `temp-${Date.now()}.txt`);
    fs.writeFileSync(tmp, 'Tiny temporary document that will be deleted. It has a few words to process.');
    const up = await request(ctx.app).post('/api/documents').set('Authorization', `Bearer ${ctx.instructorToken}`).attach('file', tmp);
    fs.unlinkSync(tmp);
    const id = up.body.document.id;
    await waitForDocumentStatus(id, ctx.instructorToken, ['ready', 'failed']);

    const del = await request(ctx.app).delete(`/api/documents/${id}`).set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(del.status).toBe(200);
    const gone = await request(ctx.app).get(`/api/documents/${id}`).set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(gone.status).toBe(404);
  });

  it('documents appear in the uploader notification stream when ready', async () => {
    const notes = await request(ctx.app).get('/api/notifications').set('Authorization', `Bearer ${ctx.instructorToken}`);
    expect(notes.body.notifications.some((n: { type: string }) => n.type === 'document.ready')).toBe(true);
  });
});

describe('RAG retrieval', () => {
  it('retrieves the right passage for a topic question and cites it', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ mode: 'course', courseId, message: 'What is the time complexity of merge sort and why?' });
    expect(res.status).toBe(201);
    expect(res.body.answerMode).toBe('extractive'); // no LLM configured in tests
    const sources = res.body.assistantMessage.sources;
    expect(sources.length).toBeGreaterThan(0);
    expect(sources[0].documentTitle).toContain('Sorting');
    expect(res.body.assistantMessage.content).toContain('merge');
  });

  it('marks offline mode clearly in the answer', async () => {
    const res = await request(ctx.app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${ctx.studentToken}`)
      .send({ mode: 'general', message: 'completely unrelated query about photosynthesis' });
    expect(res.status).toBe(201);
    // Either relevant material or the honest "nothing found" notice — never a fake LLM answer.
    const content = res.body.assistantMessage.content;
    expect(content.includes('Offline AI mode') || content.includes('relevant passages')).toBe(true);
  });
});
