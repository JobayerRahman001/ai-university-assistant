import { z } from 'zod';
import type { DbAdapter } from '../../db/adapter.js';
import { unprocessable, notFound, forbidden } from '../../utils/errors.js';
import { isEnrolled } from '../access.js';
import type { AuthUser } from '../../types.js';

export interface PlanTaskSpec {
  dayIndex: number;
  taskDate: string;
  topic: string;
  description: string;
  hours: number;
}

const CONFIDENCE_WEIGHTS: Record<string, string> = {
  low: 'Start with fundamentals. Re-read the core definitions before practicing, and write a short summary in your own words.',
  medium: 'Mix reading with practice problems. Focus on applying the concepts, not just re-reading.',
  high: 'Move quickly to advanced problems and past-paper style questions. Skim theory only where unsure.',
};

function daysUntil(examDate: string | null): number {
  if (!examDate) return 7;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const exam = new Date(`${examDate.slice(0, 10)}T00:00:00Z`).getTime();
  const diff = Math.floor((exam - todayUtc) / 86400000);
  if (diff <= 0) return 1;
  return Math.min(diff, 60);
}

/** UTC-safe date arithmetic — never mixes local midnight with UTC dates. */
function addDays(base: Date, days: number): string {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Deterministic plan generation. Topics are distributed across the available
 * days; low confidence interleaves a second pass of every topic; the final day
 * is reserved for full review. No LLM involved — the spec requires the math
 * to be deterministic.
 */
export function buildPlanTasks(input: {
  examDate: string | null;
  hoursPerDay: number;
  topics: string[];
  confidence: string;
  preferredTime?: string | null;
}): PlanTaskSpec[] {
  const topics = input.topics.length > 0 ? input.topics : ['Full course review'];
  const days = daysUntil(input.examDate);
  const tasks: PlanTaskSpec[] = [];
  const today = new Date();

  const studyDays = days - 1; // last day = final review
  const reviewDays = studyDays >= 6 ? 1 : 0;
  const topicDays = Math.max(1, studyDays - reviewDays);

  const passes = input.confidence === 'low' && topicDays >= topics.length * 2 ? 2 : 1;
  const sequence: string[] = [];
  for (let p = 0; p < passes; p++) {
    for (const t of topics) sequence.push(t);
  }
  // If still more topic days than sequence items, cycle topics again.
  while (sequence.length < topicDays) sequence.push(topics[sequence.length % topics.length]);

  const confidenceNote = CONFIDENCE_WEIGHTS[input.confidence] ?? CONFIDENCE_WEIGHTS.medium;
  const timeNote = input.preferredTime ? ` Preferred study time: ${input.preferredTime}.` : '';

  for (let d = 0; d < topicDays; d++) {
    const topic = sequence[d % sequence.length];
    const isSecondPass = passes === 2 && d >= topicDays / 1; // second half revisits
    const topicsToday = d % 2 === 1 && sequence.length > 1 ? 2 : 1;
    const perTopic = Math.round((input.hoursPerDay / topicsToday) * 10) / 10;
    tasks.push({
      dayIndex: d + 1,
      taskDate: addDays(today, d),
      topic,
      description: `${isSecondPass ? 'Revision pass — ' : ''}${confidenceNote}${timeNote}`,
      hours: perTopic,
    });
  }

  if (days > 1) {
    tasks.push({
      dayIndex: topicDays + 1,
      taskDate: addDays(today, Math.min(topicDays, days - 1)),
      topic: 'Final review',
      description: `Review all topics, re-do difficult problems, and skim your flashcards.${timeNote}`,
      hours: input.hoursPerDay,
    });
  }

  return tasks;
}

export const planInputSchema = z.object({
  courseId: z.string().uuid().nullable().optional(),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  hoursPerDay: z.number().min(0.5).max(12),
  topics: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  confidence: z.enum(['low', 'medium', 'high']).default('medium'),
  preferredTime: z.string().trim().max(60).optional(),
  title: z.string().trim().max(150).optional(),
});

export async function createStudyPlan(db: DbAdapter, user: AuthUser, input: z.infer<typeof planInputSchema>) {
  if (input.courseId && user.role === 'student' && !(await isEnrolled(db, user.id, input.courseId))) {
    throw forbidden('You can only create study plans for courses you are enrolled in');
  }
  const course = input.courseId
    ? (await db.query<{ code: string; title: string }>('SELECT code, title FROM courses WHERE id = $1', [input.courseId])).rows[0]
    : null;
  const title = input.title ?? (course ? `${course.code} study plan` : 'Personal study plan');

  const tasks = buildPlanTasks({
    examDate: input.examDate ?? null,
    hoursPerDay: input.hoursPerDay,
    topics: input.topics,
    confidence: input.confidence,
    preferredTime: input.preferredTime,
  });

  return db.transaction(async (tx) => {
    const plan = await tx.query(
      `INSERT INTO study_plans (user_id, course_id, title, exam_date, hours_per_day, topics, confidence, preferred_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        user.id,
        input.courseId ?? null,
        title,
        input.examDate ?? null,
        input.hoursPerDay,
        JSON.stringify(input.topics),
        input.confidence,
        input.preferredTime ?? null,
      ],
    );
    const planId = plan.rows[0].id;
    for (const t of tasks) {
      await tx.query('INSERT INTO study_tasks (plan_id, day_index, task_date, topic, description, hours) VALUES ($1, $2, $3, $4, $5, $6)', [
        planId,
        t.dayIndex,
        t.taskDate,
        t.topic,
        t.description,
        t.hours,
      ]);
    }
    return plan.rows[0];
  });
}

export async function getPlanWithTasks(db: DbAdapter, userId: string, planId: string) {
  const { rows } = await db.query('SELECT * FROM study_plans WHERE id = $1 AND user_id = $2', [planId, userId]);
  if (rows.length === 0) throw notFound('Study plan not found');
  const tasks = await db.query('SELECT * FROM study_tasks WHERE plan_id = $1 ORDER BY day_index, topic', [planId]);
  return { plan: rows[0], tasks: tasks.rows };
}

export async function updateTaskStatus(db: DbAdapter, userId: string, planId: string, taskId: string, status: 'pending' | 'completed' | 'skipped') {
  const plan = await db.query('SELECT id FROM study_plans WHERE id = $1 AND user_id = $2', [planId, userId]);
  if (plan.rows.length === 0) throw notFound('Study plan not found');
  const task = await db.query('SELECT id FROM study_tasks WHERE id = $1 AND plan_id = $2', [taskId, planId]);
  if (task.rows.length === 0) throw notFound('Task not found');
  await db.query('UPDATE study_tasks SET status = $1, completed_at = CASE WHEN $1 = \'completed\' THEN now() ELSE NULL END WHERE id = $2', [
    status,
    taskId,
  ]);
  // If every task is done or skipped, mark the plan completed.
  const remaining = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM study_tasks WHERE plan_id = $1 AND status = 'pending'", [planId]);
  if (remaining.rows[0].count === 0) {
    await db.query("UPDATE study_plans SET status = 'completed', updated_at = now() WHERE id = $1", [planId]);
  }
}

/**
 * Reschedule: pending tasks are redistributed over the days remaining before
 * the exam (starting today). Completed/skipped history is preserved.
 */
export async function regeneratePlan(db: DbAdapter, userId: string, planId: string) {
  const { rows } = await db.query('SELECT * FROM study_plans WHERE id = $1 AND user_id = $2', [planId, userId]);
  if (rows.length === 0) throw notFound('Study plan not found');
  const plan = rows[0];
  const pending = await db.query("SELECT * FROM study_tasks WHERE plan_id = $1 AND status = 'pending' ORDER BY day_index", [planId]);
  if (pending.rows.length === 0) throw unprocessable('All tasks are already completed or skipped — create a new plan instead');

  const today = new Date();
  // exam_date can come back from the driver as a Date or a string — normalize.
  const examRaw = plan.exam_date;
  const examStr = examRaw
    ? examRaw instanceof Date
      ? examRaw.toISOString().slice(0, 10)
      : String(examRaw).slice(0, 10)
    : null;
  const examUtc = examStr ? new Date(`${examStr.slice(0, 10)}T00:00:00Z`).getTime() : null;
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const availableDays =
    examUtc !== null && !Number.isNaN(examUtc)
      ? Math.max(1, Math.min(Math.floor((examUtc - todayUtc) / 86400000) + 1, 60))
      : pending.rows.length;
  const perDay = Math.max(1, Math.ceil(pending.rows.length / availableDays));

  await db.transaction(async (tx) => {
    let day = 0;
    for (const task of pending.rows) {
      const dayIndex = Math.floor(day / perDay) + 1;
      const taskDate = addDays(today, Math.floor(day / perDay));
      await tx.query('UPDATE study_tasks SET day_index = $1, task_date = $2 WHERE id = $3', [dayIndex, taskDate, task.id]);
      day += 1;
    }
    await tx.query("UPDATE study_plans SET status = 'active', updated_at = now() WHERE id = $1", [planId]);
  });
}
