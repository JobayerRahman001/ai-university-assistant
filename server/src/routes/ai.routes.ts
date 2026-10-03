import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/adapter.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { aiStatus, testAiConnection, aiBaseUrlHost } from '../services/ai/provider.js';
import {
  handleChat,
  streamChat,
  validateChatInput,
  getConversationOr404,
  type ChatInput,
  type MessageRow,
} from '../services/ai/chat.service.js';
import { generateQuiz, generateFlashcards } from '../services/ai/generation.service.js';
import { createStudyPlan, getPlanWithTasks, updateTaskStatus, regeneratePlan, planInputSchema } from '../services/ai/studyplan.service.js';
import { badRequest, notFound } from '../utils/errors.js';

export function aiRoutes(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/status', (_req, res) => {
    res.json(aiStatus());
  });

  // Admin-only AI diagnostics — never exposes the API key.
  router.get('/diagnostics', requireAuth, requireRole('admin'), (_req, res) => {
    res.json({ ...aiStatus(), baseUrlHost: aiBaseUrlHost() });
  });

  router.post('/diagnostics/test', requireAuth, requireRole('admin'), asyncHandler(async (_req, res) => {
    res.json(await testAiConnection(true));
  }));

  // ─────────────────────────── Conversations ───────────────────────────

  router.get(
    '/conversations',
    asyncHandler(async (req, res) => {
      const { rows } = await db.query(
        `SELECT cv.*, c.code AS course_code,
                (SELECT count(*)::int FROM messages m WHERE m.conversation_id = cv.id) AS message_count
         FROM conversations cv
         LEFT JOIN courses c ON c.id = cv.course_id
         WHERE cv.user_id = $1
         ORDER BY cv.updated_at DESC`,
        [req.user!.id],
      );
      res.json({ conversations: rows });
    }),
  );

  router.get(
    '/conversations/:id/messages',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const conv = await getConversationOr404(db, req.params.id, req.user!.id);
      const { rows } = await db.query<MessageRow>('SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC', [conv.id]);
      res.json({ conversation: conv, messages: rows });
    }),
  );

  router.patch(
    '/conversations/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(z.object({ title: z.string().trim().min(1).max(120) })),
    asyncHandler(async (req, res) => {
      const conv = await getConversationOr404(db, req.params.id, req.user!.id);
      await db.query('UPDATE conversations SET title = $1, updated_at = now() WHERE id = $2', [req.body.title, conv.id]);
      res.json({ ok: true });
    }),
  );

  router.delete(
    '/conversations/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const conv = await getConversationOr404(db, req.params.id, req.user!.id);
      await db.query('DELETE FROM conversations WHERE id = $1', [conv.id]);
      res.json({ ok: true });
    }),
  );

  // ─────────────────────────── Chat ───────────────────────────

  router.post(
    '/chat',
    aiLimiter,
    validateBody(
      z.object({
        conversationId: z.string().uuid().optional(),
        mode: z.enum(['general', 'course', 'study', 'mine']).default('general'),
        courseId: z.string().uuid().nullable().optional(),
        message: z.string().trim().min(1).max(8000),
      }),
    ),
    asyncHandler(async (req, res) => {
      const input: ChatInput = req.body;
      validateChatInput(input);
      const result = await handleChat(db, req.user!, input);
      res.status(201).json(result);
    }),
  );

  router.post(
    '/chat/stream',
    aiLimiter,
    validateBody(
      z.object({
        conversationId: z.string().uuid().optional(),
        mode: z.enum(['general', 'course', 'study', 'mine']).default('general'),
        courseId: z.string().uuid().nullable().optional(),
        message: z.string().trim().min(1).max(8000),
      }),
    ),
    asyncHandler(async (req, res) => {
      const input: ChatInput = req.body;
      validateChatInput(input);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const send = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      try {
        for await (const chunk of streamChat(db, req.user!, input)) {
          send(chunk.event, chunk.data);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unexpected error';
        send('error', { message });
      } finally {
        res.end();
      }
    }),
  );

  // ─────────────────────────── Quizzes ───────────────────────────

  router.post(
    '/quizzes',
    aiLimiter,
    validateBody(
      z.object({
        courseId: z.string().uuid().nullable().optional(),
        documentId: z.string().uuid().nullable().optional(),
        topic: z.string().trim().max(200).nullable().optional(),
        count: z.number().int().min(3).max(20).default(5),
        types: z.array(z.enum(['mcq', 'true_false', 'short_answer'])).min(1).default(['mcq', 'true_false', 'short_answer']),
      }),
    ),
    asyncHandler(async (req, res) => {
      const result = await generateQuiz(db, req.user!, req.body);
      const quiz = await db.query<{ id: string }>(
        `INSERT INTO quizzes (user_id, course_id, document_id, topic, question_count, generation_mode)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [req.user!.id, req.body.courseId ?? null, req.body.documentId ?? null, req.body.topic ?? null, result.questions.length, result.generationMode],
      );
      const quizId = quiz.rows[0].id;
      for (let i = 0; i < result.questions.length; i++) {
        const q = result.questions[i];
        await db.query(
          'INSERT INTO quiz_questions (quiz_id, question_type, question, options, correct_answer, explanation, position) VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [quizId, q.type, q.question, JSON.stringify(q.options), q.correctAnswer, q.explanation, i],
        );
      }
      res.status(201).json({ quizId, questionCount: result.questions.length, generationMode: result.generationMode });
    }),
  );

  router.get(
    '/quizzes',
    asyncHandler(async (req, res) => {
      const { rows } = await db.query(
        `SELECT q.*, c.code AS course_code,
                (SELECT max(score)::int || '/' || max(total)::int FROM quiz_attempts qa WHERE qa.quiz_id = q.id) AS best_score
         FROM quizzes q
         LEFT JOIN courses c ON c.id = q.course_id
         WHERE q.user_id = $1
         ORDER BY q.created_at DESC
         LIMIT 50`,
        [req.user!.id],
      );
      res.json({ quizzes: rows });
    }),
  );

  router.get(
    '/quizzes/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const quiz = await db.query<{ id: string; user_id: string }>('SELECT id, user_id FROM quizzes WHERE id = $1', [req.params.id]);
      if (quiz.rows.length === 0 || quiz.rows[0].user_id !== req.user!.id) throw notFound('Quiz not found');
      const questions = await db.query(
        'SELECT id, question_type, question, options, position FROM quiz_questions WHERE quiz_id = $1 ORDER BY position',
        [req.params.id],
      );
      res.json({ quiz: quiz.rows[0], questions: questions.rows });
    }),
  );

  router.post(
    '/quizzes/:id/attempts',
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(z.object({ answers: z.record(z.string(), z.string().max(4000)) })),
    asyncHandler(async (req, res) => {
      const quiz = await db.query<{ id: string; user_id: string }>('SELECT id, user_id FROM quizzes WHERE id = $1', [req.params.id]);
      if (quiz.rows.length === 0 || quiz.rows[0].user_id !== req.user!.id) throw notFound('Quiz not found');
      const questions = await db.query<{ id: string; question_type: string; correct_answer: string; explanation: string; question: string; options: unknown }>(
        'SELECT id, question_type, correct_answer, explanation, question, options FROM quiz_questions WHERE quiz_id = $1 ORDER BY position',
        [req.params.id],
      );

      const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
      let score = 0;
      const review = questions.rows.map((q) => {
        const given = req.body.answers[q.id] ?? '';
        let correct: boolean;
        if (q.question_type === 'short_answer') {
          // Accept if the key content overlaps with the model answer.
          const givenWords = new Set(normalize(given).split(' ').filter((w) => w.length > 3));
          const modelWords = normalize(q.correct_answer).split(' ').filter((w) => w.length > 3);
          const hits = modelWords.filter((w) => givenWords.has(w)).length;
          correct = given.length > 0 && modelWords.length > 0 && hits / modelWords.length >= 0.5;
        } else {
          correct = normalize(given) === normalize(q.correct_answer);
        }
        if (correct) score += 1;
        return {
          questionId: q.id,
          question: q.question,
          options: q.options,
          givenAnswer: given,
          correctAnswer: q.correct_answer,
          explanation: q.explanation,
          correct,
        };
      });

      const answersJson = questions.rows.map((q) => ({ questionId: q.id, answer: req.body.answers[q.id] ?? null }));
      await db.query('INSERT INTO quiz_attempts (quiz_id, user_id, answers, score, total) VALUES ($1, $2, $3, $4, $5)', [
        req.params.id,
        req.user!.id,
        JSON.stringify(answersJson),
        score,
        questions.rows.length,
      ]);
      res.status(201).json({ score, total: questions.rows.length, review });
    }),
  );

  // ─────────────────────────── Flashcards ───────────────────────────

  router.post(
    '/flashcards/generate',
    aiLimiter,
    validateBody(
      z.object({
        courseId: z.string().uuid().nullable().optional(),
        documentId: z.string().uuid().nullable().optional(),
        topic: z.string().trim().max(200).nullable().optional(),
        count: z.number().int().min(3).max(30).default(10),
      }),
    ),
    asyncHandler(async (req, res) => {
      const result = await generateFlashcards(db, req.user!, req.body);
      const inserted: string[] = [];
      for (const card of result.cards) {
        const row = await db.query<{ id: string }>(
          'INSERT INTO flashcards (user_id, course_id, document_id, front, back) VALUES ($1, $2, $3, $4, $5) RETURNING id',
          [req.user!.id, req.body.courseId ?? null, req.body.documentId ?? null, card.front, card.back],
        );
        inserted.push(row.rows[0].id);
      }
      res.status(201).json({ created: inserted.length, generationMode: result.generationMode });
    }),
  );

  router.get(
    '/flashcards',
    validateQuery(
      z.object({
        courseId: z.string().uuid().optional(),
        status: z.enum(['new', 'learning', 'mastered']).optional(),
      }),
    ),
    asyncHandler(async (req, res) => {
      const params: unknown[] = [req.user!.id];
      let where = 'WHERE f.user_id = $1';
      if (req.query.courseId) {
        params.push(req.query.courseId);
        where += ` AND f.course_id = $${params.length}`;
      }
      if (req.query.status) {
        params.push(req.query.status);
        where += ` AND f.status = $${params.length}`;
      }
      const { rows } = await db.query(
        `SELECT f.*, c.code AS course_code FROM flashcards f LEFT JOIN courses c ON c.id = f.course_id ${where} ORDER BY f.created_at ASC LIMIT 500`,
        params,
      );
      const stats = await db.query<{ status: string; count: number }>(
        'SELECT status, count(*)::int AS count FROM flashcards WHERE user_id = $1 GROUP BY status',
        [req.user!.id],
      );
      res.json({ flashcards: rows, stats: Object.fromEntries(stats.rows.map((r) => [r.status, r.count])) });
    }),
  );

  router.patch(
    '/flashcards/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    validateBody(z.object({ status: z.enum(['new', 'learning', 'mastered']).optional(), isDifficult: z.boolean().optional() })),
    asyncHandler(async (req, res) => {
      const result = await db.query(
        `UPDATE flashcards SET status = COALESCE($1, status), is_difficult = COALESCE($2, is_difficult), last_reviewed_at = now()
         WHERE id = $3 AND user_id = $4 RETURNING id`,
        [req.body.status ?? null, req.body.isDifficult ?? null, req.params.id, req.user!.id],
      );
      if (result.rows.length === 0) throw notFound('Flashcard not found');
      res.json({ ok: true });
    }),
  );

  router.delete(
    '/flashcards/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const result = await db.query('DELETE FROM flashcards WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, req.user!.id]);
      if (result.rows.length === 0) throw notFound('Flashcard not found');
      res.json({ ok: true });
    }),
  );

  // ─────────────────────────── Study plans ───────────────────────────

  router.post(
    '/study-plans',
    validateBody(planInputSchema),
    asyncHandler(async (req, res) => {
      const plan = await createStudyPlan(db, req.user!, req.body);
      res.status(201).json({ plan });
    }),
  );

  router.get(
    '/study-plans',
    asyncHandler(async (req, res) => {
      const { rows } = await db.query(
        `SELECT p.*, c.code AS course_code,
                (SELECT count(*)::int FROM study_tasks t WHERE t.plan_id = p.id AND t.status = 'completed') AS completed_tasks,
                (SELECT count(*)::int FROM study_tasks t WHERE t.plan_id = p.id) AS total_tasks
         FROM study_plans p
         LEFT JOIN courses c ON c.id = p.course_id
         WHERE p.user_id = $1
         ORDER BY p.created_at DESC`,
        [req.user!.id],
      );
      res.json({ plans: rows });
    }),
  );

  router.get(
    '/study-plans/:id',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      const result = await getPlanWithTasks(db, req.user!.id, req.params.id);
      res.json(result);
    }),
  );

  router.patch(
    '/study-plans/:id/tasks/:taskId',
    validateParams(z.object({ id: z.string().uuid(), taskId: z.string().uuid() })),
    validateBody(z.object({ status: z.enum(['pending', 'completed', 'skipped']) })),
    asyncHandler(async (req, res) => {
      await updateTaskStatus(db, req.user!.id, req.params.id, req.params.taskId, req.body.status);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/study-plans/:id/regenerate',
    validateParams(z.object({ id: z.string().uuid() })),
    asyncHandler(async (req, res) => {
      await regeneratePlan(db, req.user!.id, req.params.id);
      const result = await getPlanWithTasks(db, req.user!.id, req.params.id);
      res.json(result);
    }),
  );

  return router;
}
