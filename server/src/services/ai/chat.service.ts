import type { DbAdapter } from '../../db/adapter.js';
import { notFound, forbidden, serviceUnavailable, unprocessable } from '../../utils/errors.js';
import { getCourseOr404, isEnrolled } from '../access.js';
import { retrieveChunks, type RetrievedChunk } from './retrieval.js';
import { getEmbeddingProvider } from './embeddings.js';
import { getLlmProvider, ProviderError, type ChatMessage } from './provider.js';
import { buildRagContext, systemPromptFor, userPromptWithHistory } from './prompts.js';

export type ChatMode = 'general' | 'course' | 'study';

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
