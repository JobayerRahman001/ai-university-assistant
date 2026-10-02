import type { DbAdapter } from '../../db/adapter.js';
import { notFound, forbidden, serviceUnavailable, unprocessable } from '../../utils/errors.js';
import { getCourseOr404, isEnrolled } from '../access.js';
import { retrieveChunks, type RetrievedChunk } from './retrieval.js';
import { getEmbeddingProvider } from './embeddings.js';
import { getLlmProvider, ProviderError, type ChatMessage } from './provider.js';
import { buildRagContext, systemPromptFor, userPromptWithHistory } from './prompts.js';

export type ChatMode = 'general' | 'course' | 'study' | 'mine';

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sources: RetrievedChunk[] | null;
  created_at: string;
}

export interface ConversationRow {
  id: string;
  user_id: string;
  course_id: string | null;
  course_code: string | null;
  mode: ChatMode;
  title: string;
  created_at: string;
  updated_at: string;
}

const CONVERSATION_SELECT = `
  SELECT cv.*, c.code AS course_code
  FROM conversations cv
  LEFT JOIN courses c ON c.id = cv.course_id
`;

export async function getConversationOr404(db: DbAdapter, id: string, userId: string): Promise<ConversationRow> {
  const { rows } = await db.query<ConversationRow>(`${CONVERSATION_SELECT} WHERE cv.id = $1 AND cv.user_id = $2`, [id, userId]);
  if (rows.length === 0) throw notFound('Conversation not found');
  return rows[0];
}

async function assertCourseAccess(db: DbAdapter, userId: string, role: string, courseId: string): Promise<void> {
  const course = await getCourseOr404(db, courseId);
  if (role === 'admin') return;
  if (role === 'instructor') {
    if (course.instructor_id !== userId) throw forbidden('You can only use the course assistant for your own courses');
    return;
  }
  if (!(await isEnrolled(db, userId, courseId))) throw forbidden('You must be enrolled in the course to use its assistant');
}

export interface ChatInput {
  conversationId?: string;
  mode: ChatMode;
  courseId?: string | null;
  message: string;
}

export interface ChatResult {
  conversation: ConversationRow;
  userMessage: MessageRow;
  assistantMessage: MessageRow;
  answerMode: 'llm' | 'extractive';
}

async function resolveConversation(db: DbAdapter, userId: string, input: ChatInput): Promise<ConversationRow> {
  if (input.conversationId) {
    const conv = await getConversationOr404(db, input.conversationId, userId);
    if (input.mode && conv.mode !== input.mode) {
      await db.query('UPDATE conversations SET mode = $1, updated_at = now() WHERE id = $2', [input.mode, conv.id]);
      conv.mode = input.mode;
    }
    if (input.courseId && conv.course_id !== input.courseId) {
      await db.query('UPDATE conversations SET course_id = $1, updated_at = now() WHERE id = $2', [input.courseId, conv.id]);
      conv.course_id = input.courseId;
    }
    return conv;
  }
  const title = input.message.length > 60 ? `${input.message.slice(0, 57)}...` : input.message;
  const created = await db.query<ConversationRow>(
    `INSERT INTO conversations (user_id, course_id, mode, title) VALUES ($1, $2, $3, $4) RETURNING *`,
    [userId, input.courseId ?? null, input.mode, title],
  );
  return created.rows[0];
}

async function buildRetrieval(
  db: DbAdapter,
  userId: string,
  role: 'student' | 'instructor' | 'admin',
  mode: ChatMode,
  courseId: string | null,
  query: string,
): Promise<RetrievedChunk[]> {
  const embedder = getEmbeddingProvider();
  const [queryEmbedding] = await embedder.embed([query]);
  return retrieveChunks(
    db,
    queryEmbedding,
    {
      userId,
      role,
      courseId: mode === 'course' && courseId ? courseId : undefined,
    },
    mode === 'course' ? 8 : 6,
  );
}

async function historyMessages(db: DbAdapter, conversationId: string): Promise<ChatMessage[]> {
  const { rows } = await db.query<{ role: 'user' | 'assistant'; content: string }>(
    `SELECT role, content FROM messages WHERE conversation_id = $1 AND role IN ('user','assistant') ORDER BY created_at DESC LIMIT 10`,
    [conversationId],
  );
  return rows.reverse().map((r) => ({ role: r.role, content: r.content }));
}

/**
 * Full RAG chat turn. Persists both messages. If an LLM is configured but the
 * call fails, the user message is preserved and a 503 is raised (the spec
 * requires honest failure with a preserved conversation).
 */
export async function handleChat(db: DbAdapter, user: { id: string; role: 'student' | 'instructor' | 'admin' }, input: ChatInput): Promise<ChatResult> {
  if (input.mode === 'course' && input.courseId) {
    await assertCourseAccess(db, user.id, user.role, input.courseId);
  }
  const conversation = await resolveConversation(db, user.id, input);

  const userMessageResult = await db.query<MessageRow>(
    'INSERT INTO messages (conversation_id, role, content) VALUES ($1, $2, $3) RETURNING *',
    [conversation.id, 'user', input.message],
  );
  const userMessage = userMessageResult.rows[0];
  await db.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conversation.id]);

  // My Academic Assistant: answers strictly from the student's own database data.
  if (input.mode === 'mine') {
    return handleMineTurn(db, conversation, userMessage, input);
  }

  const chunks = await buildRetrieval(db, user.id, user.role, input.mode, input.courseId ?? null, input.message);
  const context = buildRagContext(chunks);
  const provider = getLlmProvider();

  let answer: string;
  let answerMode: 'llm' | 'extractive';
  let sources: RetrievedChunk[];

  if (provider) {
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPromptFor(input.mode) },
      ...(await historyMessages(db, conversation.id)),
      { role: 'user', content: userPromptWithHistory(input.message, context) },
    ];
    try {
      answer = await provider.complete(messages, { temperature: input.mode === 'study' ? 0.5 : 0.2 });
    } catch (err) {
      if (err instanceof ProviderError) {
        throw serviceUnavailable(`The AI service is temporarily unavailable. Your conversation has been preserved. (${err.message})`);
      }
      throw err;
    }
    answerMode = 'llm';
    sources = chunks;
  } else {
    // Offline mode: no LLM configured — answer honestly from retrieved material only.
    const result = extractiveAnswer(input.message, chunks, input.mode);
    answer = result.text;
    sources = result.usedChunks;
    answerMode = 'extractive';
  }

  const assistantMessageResult = await db.query<MessageRow>(
    'INSERT INTO messages (conversation_id, role, content, sources) VALUES ($1, $2, $3, $4) RETURNING *',
    [conversation.id, 'assistant', answer, JSON.stringify(sources)],
  );
  const assistantMessage = assistantMessageResult.rows[0];
  return { conversation, userMessage, assistantMessage, answerMode };
}

/** Extractive fallback: transparent, clearly-labeled retrieval-only answering. */
export function extractiveAnswer(
  question: string,
  chunks: RetrievedChunk[],
  mode: ChatMode,
): { text: string; usedChunks: RetrievedChunk[] } {
  if (chunks.length === 0) {
    return {
      text:
        `> ⚠️ **Offline AI mode** — no AI provider is configured on this server, so I can only quote your saved course materials, and I found nothing relevant to this question.\n\n` +
        `Try uploading course documents in **Study Materials**, or configure \`AI_API_KEY\` on the server to enable full generated answers.`,
      usedChunks: [],
    };
  }
  const used = chunks.slice(0, 3);
  const citations = used
    .map((c, i) => {
      const src = c.courseCode ? `${c.courseCode} · ${c.documentTitle}` : c.documentTitle;
      return `**[${i + 1}] ${src}**\n\n> ${c.content.replace(/\n+/g, '\n> ').slice(0, 900)}`;
    })
    .join('\n\n');
  const header =
    mode === 'course'
      ? `Here is what your course materials say about **${question.slice(0, 80)}**:`
      : `The most relevant passages I found for **${question.slice(0, 80)}**:`;
  const footer =
    `\n\n---\n> ℹ️ **Offline AI mode:** no AI provider is configured, so this answer is assembled directly ` +
    `from your retrieved course materials instead of a generated response. Set \`AI_API_KEY\` on the server to enable full AI answers.`;
  return { text: `${header}\n\n${citations}${footer}`, usedChunks: used };
}

/** Streaming chat: yields meta + deltas; persists messages at the end. */
export async function* streamChat(
  db: DbAdapter,
  user: { id: string; role: 'student' | 'instructor' | 'admin' },
  input: ChatInput,
): AsyncGenerator<{ event: string; data: unknown }> {
  if (input.mode === 'course' && input.courseId) {
    await assertCourseAccess(db, user.id, user.role, input.courseId);
  }
  const conversation = await resolveConversation(db, user.id, input);
  const userMessageResult = await db.query<MessageRow>(
    'INSERT INTO messages (conversation_id, role, content) VALUES ($1, $2, $3) RETURNING *',
    [conversation.id, 'user', input.message],
  );
  await db.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conversation.id]);

  // My Academic Assistant: answers strictly from the student's own database data.
  if (input.mode === 'mine') {
    yield* streamMineTurn(db, conversation, input.message);
    return;
  }

  const chunks = await buildRetrieval(db, user.id, user.role, input.mode, input.courseId ?? null, input.message);
  const context = buildRagContext(chunks);
  const provider = getLlmProvider();

  if (!provider) {
    // Offline mode: stream the clearly-labeled extractive answer as a single delta.
    const result = extractiveAnswer(input.message, chunks, input.mode);
    yield { event: 'meta', data: { conversationId: conversation.id, sources: result.usedChunks, answerMode: 'extractive' } };
    yield { event: 'delta', data: { text: result.text } };
    const assistantMessageResult = await db.query<MessageRow>(
      'INSERT INTO messages (conversation_id, role, content, sources) VALUES ($1, $2, $3, $4) RETURNING *',
      [conversation.id, 'assistant', result.text, JSON.stringify(result.usedChunks)],
    );
    yield { event: 'done', data: { messageId: assistantMessageResult.rows[0].id, conversationId: conversation.id } };
    return;
  }

  yield { event: 'meta', data: { conversationId: conversation.id, sources: chunks, answerMode: 'llm' } };

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPromptFor(input.mode) },
    ...(await historyMessages(db, conversation.id)),
    { role: 'user', content: userPromptWithHistory(input.message, context) },
  ];

  let full = '';
  try {
    for await (const delta of provider.stream(messages, { temperature: input.mode === 'study' ? 0.5 : 0.2 })) {
      full += delta;
      yield { event: 'delta', data: { text: delta } };
    }
  } catch (err) {
    if (err instanceof ProviderError) {
      yield { event: 'error', data: { message: `The AI service is temporarily unavailable. Your conversation has been preserved. (${err.message})` } };
      return;
    }
    throw err;
  }

  const assistantMessageResult = await db.query<MessageRow>(
    'INSERT INTO messages (conversation_id, role, content, sources) VALUES ($1, $2, $3, $4) RETURNING *',
    [conversation.id, 'assistant', full || '(empty response)', JSON.stringify(chunks)],
  );
  yield { event: 'done', data: { messageId: assistantMessageResult.rows[0].id, conversationId: conversation.id } };
}

export function validateChatInput(input: ChatInput): void {
  if (!input.message || input.message.trim().length === 0) throw unprocessable('Message cannot be empty');
  if (input.message.length > 8000) throw unprocessable('Message is too long');
  if (input.mode === 'course' && !input.courseId && !input.conversationId) {
    throw unprocessable('Select a course for course assistant mode');
  }
}

// ─────────────────────────── My Academic Assistant ───────────────────────────
// Answers questions like "What is my CGPA?" strictly from the student's own
// database rows. The snapshot is built server-side from the authenticated user
// id — it is structurally impossible for this mode to touch another student's
// data. When no LLM is configured, answers are formatted deterministically.

export interface AcademicSnapshot {
  cgpa: number | null;
  gradedCredits: number;
  inProgressCredits: number;
  courses: Array<{ code: string; title: string; credits: number; grade: string | null }>;
  upcomingAssignments: Array<{ title: string; dueAt: string; courseCode: string }>;
  overdueCount: number;
  upcomingExams: Array<{ title: string; date: string; courseCode: string }>;
  attendancePercent: number | null;
}

export async function buildAcademicSnapshot(db: DbAdapter, userId: string): Promise<AcademicSnapshot> {
  const grades = await db.query<{ credits: number; points: number }>(
    `SELECT c.credits, g.grade_point::float8 AS points
     FROM grades g
     JOIN enrollments e ON e.id = g.enrollment_id
     JOIN courses c ON c.id = e.course_id
     WHERE e.student_id = $1`,
    [userId],
  );
  const totalPoints = grades.rows.reduce((acc, g) => acc + g.credits * g.points, 0);
  const gradedCredits = grades.rows.reduce((acc, g) => acc + g.credits, 0);
  const cgpa = gradedCredits > 0 ? Math.round((totalPoints / gradedCredits) * 100) / 100 : null;

  const courseRows = await db.query<{ code: string; title: string; credits: number; letter: string | null }>(
    `SELECT c.code, c.title, c.credits, g.letter
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     LEFT JOIN grades g ON g.enrollment_id = e.id
     WHERE e.student_id = $1 AND e.status != 'dropped'
     ORDER BY c.code`,
    [userId],
  );
  const inProgress = await db.query<{ credits: number }>(
    `SELECT COALESCE(sum(c.credits), 0)::int AS credits
     FROM enrollments e JOIN courses c ON c.id = e.course_id
     WHERE e.student_id = $1 AND e.status = 'active' AND NOT EXISTS (SELECT 1 FROM grades g WHERE g.enrollment_id = e.id)`,
    [userId],
  );

  const upcomingAssignments = await db.query<{ title: string; due_at: string; course_code: string }>(
    `SELECT a.title, a.due_at, c.code AS course_code
     FROM assignments a
     JOIN courses c ON c.id = a.course_id
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
     LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1
     WHERE a.due_at >= now() AND (s.status IS NULL OR s.status IN ('not_started','in_progress'))
     ORDER BY a.due_at ASC LIMIT 6`,
    [userId],
  );
  const overdue = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count
     FROM assignments a
     JOIN courses c ON c.id = a.course_id
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
     LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1
     WHERE a.due_at < now() AND (s.status IS NULL OR s.status IN ('not_started','in_progress'))`,
    [userId],
  );
  const upcomingExams = await db.query<{ title: string; exam_date: string; course_code: string }>(
    `SELECT x.title, x.exam_date, c.code AS course_code
     FROM exams x JOIN courses c ON c.id = x.course_id
     JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1 AND e.status != 'dropped'
     WHERE x.exam_date >= CURRENT_DATE ORDER BY x.exam_date ASC LIMIT 6`,
    [userId],
  );
  const attendance = await db.query<{ status: string }>(
    `SELECT a.status FROM attendance a
     WHERE a.student_id = $1
       AND a.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $1 AND status != 'dropped')`,
    [userId],
  );
  const attended = attendance.rows.filter((r) => r.status !== 'absent').length;
  const attendancePercent = attendance.rows.length > 0 ? Math.round((attended / attendance.rows.length) * 1000) / 10 : null;

  return {
    cgpa,
    gradedCredits,
    inProgressCredits: inProgress.rows[0].credits,
    courses: courseRows.rows.map((c) => ({ code: c.code, title: c.title, credits: c.credits, grade: c.letter ?? null })),
    upcomingAssignments: upcomingAssignments.rows.map((a) => ({ title: a.title, dueAt: a.due_at, courseCode: a.course_code })),
    overdueCount: overdue.rows[0].count,
    upcomingExams: upcomingExams.rows.map((x) => ({ title: x.title, date: x.exam_date, courseCode: x.course_code })),
    attendancePercent,
  };
}

const MINE_SYSTEM_PROMPT = `You are the student's personal academic assistant inside the AI University Assistant platform.
You are given the student's own academic data as JSON. Rules you must never break:
- Answer questions about the student's academics using ONLY the provided JSON data.
- NEVER invent courses, grades, deadlines, attendance numbers or any academic facts.
- If the JSON does not contain the answer, say exactly that and suggest where they can add the data.
- The data may be empty for a new student — say their workspace looks empty and suggest adding courses.
- Be concise and use markdown.`;

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Deterministic answer from the snapshot — used when no LLM provider is configured. */
export function formatSnapshotAnswer(question: string, s: AcademicSnapshot): string {
  const q = question.toLowerCase();
  const lines: string[] = [];
  const cgpaLine = `**CGPA:** ${s.cgpa !== null ? s.cgpa.toFixed(2) : '—'} (4.0 scale) · **Credits earned:** ${s.gradedCredits} · **In progress:** ${s.inProgressCredits}`;

  if (/(cgpa|gpa)/.test(q)) {
    lines.push(`Your current CGPA is **${s.cgpa !== null ? s.cgpa.toFixed(2) : 'not available yet'}** (4.0 scale), based on ${s.gradedCredits} earned credit(s).`);
    lines.push('');
    lines.push(cgpaLine);
  } else if (/(credit)/.test(q)) {
    lines.push(`You have earned **${s.gradedCredits} credit(s)** so far, with **${s.inProgressCredits} in progress**.`);
  } else if (/(assignment|due|deadline|homework)/.test(q)) {
    if (s.overdueCount > 0) lines.push(`⚠️ You have **${s.overdueCount} overdue** assignment(s).`);
    if (s.upcomingAssignments.length === 0) {
      lines.push('You have no upcoming assignment deadlines. 🎉');
    } else {
      lines.push('**Upcoming assignments:**');
      for (const a of s.upcomingAssignments) lines.push(`- ${a.courseCode} — ${a.title} (due ${formatDate(a.dueAt)})`);
    }
  } else if (/(exam|midterm|final|quiz)/.test(q)) {
    if (s.upcomingExams.length === 0) {
      lines.push('No upcoming exams are scheduled.');
    } else {
      lines.push('**Upcoming exams:**');
      for (const x of s.upcomingExams) lines.push(`- ${x.courseCode} — ${x.title} (${formatDate(x.date)})`);
    }
  } else if (/(attendance|present|absent)/.test(q)) {
    lines.push(`Your overall attendance is **${s.attendancePercent !== null ? `${s.attendancePercent}%` : 'not recorded yet'}**.`);
  } else if (/(course|class|enroll)/.test(q)) {
    if (s.courses.length === 0) {
      lines.push('Your workspace has no courses yet. Add your first course from the **My Courses** page, or import your academic data.');
    } else {
      lines.push('**Your courses:**');
      for (const c of s.courses) lines.push(`- ${c.code} — ${c.title} (${c.credits} cr)${c.grade ? ` · grade ${c.grade}` : ''}`);
    }
  } else {
    lines.push('Here is a summary of your academic data:');
    lines.push('');
    lines.push(cgpaLine);
    lines.push(`**Attendance:** ${s.attendancePercent !== null ? `${s.attendancePercent}%` : 'no records'}`);
    if (s.courses.length > 0) {
      lines.push('');
      lines.push('**Courses:** ' + s.courses.map((c) => c.code).join(', '));
    }
    if (s.upcomingAssignments.length > 0) {
      lines.push('');
      lines.push(`**Next deadline:** ${s.upcomingAssignments[0].courseCode} — ${s.upcomingAssignments[0].title} (${formatDate(s.upcomingAssignments[0].dueAt)})`);
    }
    if (s.upcomingExams.length > 0) {
      lines.push('');
      lines.push(`**Next exam:** ${s.upcomingExams[0].courseCode} — ${s.upcomingExams[0].title} (${formatDate(s.upcomingExams[0].date)})`);
    }
  }
  lines.push('');
  lines.push('> ℹ️ Based on your own academic data stored in the platform — not on uploaded documents and not on general AI knowledge.');
  return lines.join('\n');
}

async function handleMineTurn(
  db: DbAdapter,
  conversation: ConversationRow,
  userMessage: MessageRow,
  input: ChatInput,
): Promise<ChatResult> {
  const snapshot = await buildAcademicSnapshot(db, conversation.user_id);
  const provider = getLlmProvider();

  let answer: string;
  let answerMode: 'llm' | 'extractive';
  if (provider) {
    const messages: ChatMessage[] = [
      { role: 'system', content: `${MINE_SYSTEM_PROMPT}\n\nStudent's academic data JSON:\n${JSON.stringify(snapshot)}` },
      { role: 'user', content: input.message },
    ];
    try {
      answer = await provider.complete(messages, { temperature: 0.2 });
      answerMode = 'llm';
    } catch (err) {
      if (err instanceof ProviderError) {
        throw serviceUnavailable(`The AI service is temporarily unavailable. Your conversation has been preserved. (${err.message})`);
      }
      throw err;
    }
  } else {
    answer = formatSnapshotAnswer(input.message, snapshot);
    answerMode = 'extractive';
  }

  const assistantMessageResult = await db.query<MessageRow>(
    'INSERT INTO messages (conversation_id, role, content, sources) VALUES ($1, $2, $3, $4) RETURNING *',
    [conversation.id, 'assistant', answer, JSON.stringify([])],
  );
  return { conversation, userMessage, assistantMessage: assistantMessageResult.rows[0], answerMode };
}

async function* streamMineTurn(
  db: DbAdapter,
  conversation: ConversationRow,
  message: string,
): AsyncGenerator<{ event: string; data: unknown }> {
  const snapshot = await buildAcademicSnapshot(db, conversation.user_id);
  const provider = getLlmProvider();

  yield { event: 'meta', data: { conversationId: conversation.id, sources: [], answerMode: provider ? 'llm' : 'extractive' } };

  let answer: string;
  if (provider) {
    const messages: ChatMessage[] = [
      { role: 'system', content: `${MINE_SYSTEM_PROMPT}\n\nStudent's academic data JSON:\n${JSON.stringify(snapshot)}` },
      { role: 'user', content: message },
    ];
    try {
      let full = '';
      for await (const delta of provider.stream(messages, { temperature: 0.2 })) {
        full += delta;
        yield { event: 'delta', data: { text: delta } };
      }
      answer = full || '(empty response)';
    } catch (err) {
      if (err instanceof ProviderError) {
        yield { event: 'error', data: { message: `The AI service is temporarily unavailable. Your conversation has been preserved. (${err.message})` } };
        return;
      }
      throw err;
    }
  } else {
    answer = formatSnapshotAnswer(message, snapshot);
    yield { event: 'delta', data: { text: answer } };
  }

  await db.query<MessageRow>(
    'INSERT INTO messages (conversation_id, role, content, sources) VALUES ($1, $2, $3, $4)',
    [conversation.id, 'assistant', answer, JSON.stringify([])],
  );
  yield { event: 'done', data: { messageId: 'mine', conversationId: conversation.id } };
}
