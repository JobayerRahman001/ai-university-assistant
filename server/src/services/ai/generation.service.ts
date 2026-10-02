import { z } from 'zod';
import type { DbAdapter } from '../../db/adapter.js';
import { unprocessable, serviceUnavailable } from '../../utils/errors.js';
import { ProviderError, getLlmProvider, type LlmProvider, type ChatMessage } from './provider.js';
import { QUIZ_JSON_PROMPT, FLASHCARD_JSON_PROMPT } from './prompts.js';
import { retrieveChunks, type RetrievedChunk } from './retrieval.js';
import { getEmbeddingProvider } from './embeddings.js';
import { assertCanAccessDocument, type DocumentRow } from '../documents.service.js';
import type { AuthUser } from '../../types.js';

// ─────────────────────────── Source material gathering ───────────────────────────

async function chunksForDocument(db: DbAdapter, user: AuthUser, documentId: string): Promise<{ document: DocumentRow; chunks: RetrievedChunk[] }> {
  const { rows } = await db.query<DocumentRow & { uploader_id: string }>(
    `SELECT d.*, c.code AS course_code, c.title AS course_title, u.full_name AS uploader_name
     FROM documents d LEFT JOIN courses c ON c.id = d.course_id LEFT JOIN users u ON u.id = d.uploader_id
     WHERE d.id = $1`,
    [documentId],
  );
  if (rows.length === 0) throw unprocessable('Source document not found');
  const doc = rows[0];
  await assertCanAccessDocument(db, user, doc);
  const chunkRows = await db.query<{ content: string; chunk_index: number }>(
    'SELECT content, chunk_index FROM document_chunks WHERE document_id = $1 AND embedding IS NOT NULL ORDER BY chunk_index',
    [documentId],
  );
  return {
    document: doc,
    chunks: chunkRows.rows.map((r) => ({
      documentId: documentId,
      documentTitle: doc.title,
      courseCode: doc.course_code ?? null,
      courseTitle: doc.course_title ?? null,
      chunkIndex: r.chunk_index,
      content: r.content,
      similarity: 1,
    })),
  };
}

async function chunksForCourse(db: DbAdapter, user: AuthUser, courseId: string, topic: string | null): Promise<RetrievedChunk[]> {
  const embedder = getEmbeddingProvider();
  const query = topic && topic.length > 0 ? topic : `key concepts definitions important topics`;
  const [queryEmbedding] = await embedder.embed([query]);
  return retrieveChunks(db, queryEmbedding, { userId: user.id, role: user.role, courseId }, 12, 0);
}

// ─────────────────────────── LLM structured generation ───────────────────────────

async function generateJson(provider: LlmProvider, systemPrompt: string, material: string, count: number, instructions: string): Promise<unknown> {
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `${instructions}\nGenerate exactly ${count} items.\n\nMaterial:\n\n${material.slice(0, 24000)}`,
    },
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await provider.complete(messages, { temperature: 0.4 });
      const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
      return JSON.parse(cleaned);
    } catch (err) {
      if (err instanceof ProviderError) throw serviceUnavailable(`The AI service is temporarily unavailable. (${err.message})`);
      if (attempt === 1) throw unprocessable('The AI returned an unexpected format. Please try again.');
    }
  }
  throw unprocessable('The AI returned an unexpected format. Please try again.');
}

// ─────────────────────────── Extractive (offline) generators ───────────────────────────

export interface RawQuestion {
  type: 'mcq' | 'true_false' | 'short_answer';
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

/** Deterministic PRNG so tests and repeats behave predictably. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface Definition {
  term: string;
  definition: string;
  source: RetrievedChunk;
}

function extractDefinitions(chunks: RetrievedChunk[]): Definition[] {
  const out: Definition[] = [];
  for (const chunk of chunks) {
    const re = /([A-Z][A-Za-z0-9 ()/&-]{2,64}?)\s+(?:is|are|refers to|means|is defined as|is called)\s+((?:the\s+)?[^.!?\n]{15,260}[.!?]?)/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(chunk.content)) !== null) {
      const term = match[1].trim().replace(/^(a|an|the)\s+/i, '');
      const definition = match[2].trim();
      if (term.length < 3 || definition.length < 15) continue;
      if (term.split(/\s+/).length > 8) continue;
      out.push({ term, definition, source: chunk });
    }
  }
  return out;
}

export function extractiveQuestions(chunks: RetrievedChunk[], count: number, types: string[]): RawQuestion[] {
  const definitions = extractDefinitions(chunks);
  const rng = mulberry32(seedFrom(chunks.map((c) => c.content).join('|').slice(0, 2000) || 'empty'));
  const questions: RawQuestion[] = [];
  const source = `Based on your course material${chunks[0]?.courseCode ? ` (${chunks[0].courseCode} — ${chunks[0].documentTitle})` : ''}`;

  if (definitions.length >= 2) {
    const shuffled = seededShuffle(definitions, rng);
    let di = 0;
    for (let i = 0; i < count; i++) {
      const type = types[i % types.length];
      const def = shuffled[di % shuffled.length];
      const other = shuffled.filter((d) => d.term !== def.term);
      if (type === 'mcq' && other.length >= 3) {
        const distractors = seededShuffle(other, rng).slice(0, 3).map((d) => d.definition.replace(/\.$/, ''));
        const options = seededShuffle([def.definition.replace(/\.$/, ''), ...distractors], rng);
        questions.push({
          type: 'mcq',
          question: `Which of the following best describes "${def.term}"?`,
          options,
          correctAnswer: def.definition.replace(/\.$/, ''),
          explanation: `${source}: "${def.definition}"`,
        });
      } else if (type === 'true_false') {
        if (i % 2 === 0 || other.length === 0) {
          questions.push({
            type: 'true_false',
            question: `True or False: ${def.term} ${def.definition.replace(/\.$/, '')}.`,
            options: ['True', 'False'],
            correctAnswer: 'True',
            explanation: `${source}: "${def.term} ${def.definition}"`,
          });
        } else {
          const wrong = seededShuffle(other, rng)[0];
          questions.push({
            type: 'true_false',
            question: `True or False: ${wrong.term} ${def.definition.replace(/\.$/, '')}.`,
            options: ['True', 'False'],
            correctAnswer: 'False',
            explanation: `${source}: "${wrong.term} ${wrong.definition}" — the statement mixes up terms.`,
          });
        }
      } else {
        questions.push({
          type: 'short_answer',
          question: `In your own words, define "${def.term}".`,
          options: [],
          correctAnswer: def.definition,
          explanation: `${source}: "${def.definition}"`,
        });
      }
      di++;
    }
    return questions;
  }

  // Fallback: cloze questions from key sentences.
  const sentences = chunks
    .flatMap((c) => c.content.split(/(?<=[.!?])\s+/))
    .filter((s) => {
      const words = s.split(/\s+/);
      return words.length >= 10 && words.length <= 45 && /[A-Za-z]/.test(s);
    });
  if (sentences.length === 0) {
    throw unprocessable('The selected material is too short to generate questions. Upload richer documents or pick another topic.');
  }
  const shuffledSentences = seededShuffle(sentences, rng);
  for (let i = 0; i < count; i++) {
    const sentence = shuffledSentences[i % shuffledSentences.length];
    const words = sentence.split(/\s+/);
    const keyIndex = Math.min(words.length - 2, Math.max(2, Math.floor(words.length / 2)));
    const key = words[keyIndex].replace(/[^A-Za-z0-9-]/g, '');
    const cloze = words.map((w, idx) => (idx === keyIndex ? '______' : w)).join(' ');
    if (i % 3 === 2) {
      questions.push({
        type: 'short_answer',
        question: `Fill in the missing key term: "${cloze}"`,
        options: [],
        correctAnswer: key || words[keyIndex],
        explanation: `${source}: "${sentence}"`,
      });
    } else {
      questions.push({
        type: 'short_answer',
        question: `Explain the concept described by this excerpt: "${sentence}"`,
        options: [],
        correctAnswer: sentence,
        explanation: source,
      });
    }
  }
  return questions;
}

export function extractiveFlashcards(chunks: RetrievedChunk[], count: number): Array<{ front: string; back: string }> {
  const definitions = extractDefinitions(chunks);
  const rng = mulberry32(seedFrom(chunks.map((c) => c.content).join('|').slice(0, 2000) || 'empty'));
  if (definitions.length === 0) {
    const sentences = chunks
      .flatMap((c) => c.content.split(/(?<=[.!?])\s+/))
      .filter((s) => s.split(/\s+/).length >= 8 && s.split(/\s+/).length <= 40)
      .slice(0, count);
    return sentences.map((s) => ({ front: 'Complete the statement from your material', back: s }));
  }
  const shuffled = seededShuffle(definitions, rng).slice(0, count);
  return shuffled.map((d) => ({ front: `What is ${d.term}?`, back: d.definition }));
}

// ─────────────────────────── Public service API ───────────────────────────

const llmQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        type: z.enum(['mcq', 'true_false', 'short_answer']),
        question: z.string().min(5),
        options: z.array(z.string()).default([]),
        correctAnswer: z.string().min(1),
        explanation: z.string().default(''),
      }),
    )
    .min(1),
});

export interface QuizGenerationResult {
  questions: RawQuestion[];
  generationMode: 'llm' | 'extractive';
  sources: RetrievedChunk[];
}

export async function generateQuiz(
  db: DbAdapter,
  user: AuthUser,
  input: { courseId?: string | null; documentId?: string | null; topic?: string | null; count: number; types: string[] },
): Promise<QuizGenerationResult> {
  let chunks: RetrievedChunk[];
  if (input.documentId) {
    const { document, chunks: docChunks } = await chunksForDocument(db, user, input.documentId);
    chunks = docChunks;
  } else if (input.courseId) {
    chunks = await chunksForCourse(db, user, input.courseId, input.topic ?? null);
  } else {
    chunks = await chunksForCourse(db, user, '', input.topic ?? null).catch(() => []);
  }
  if (chunks.length === 0) {
    throw unprocessable('No processed material is available for this selection yet. Upload documents and wait for processing to finish.');
  }

  const provider = getLlmProvider();
  if (!provider) {
    return { questions: extractiveQuestions(chunks, input.count, input.types), generationMode: 'extractive', sources: chunks.slice(0, 3) };
  }

  const material = chunks.map((c, i) => `[${i + 1}] ${c.content}`).join('\n\n');
  const typeInstruction = `Mix of question types to use (round-robin): ${input.types.join(', ')}.`;
  try {
    const parsed = llmQuestionsSchema.parse(
      await generateJson(provider, QUIZ_JSON_PROMPT, material, input.count, typeInstruction),
    );
    const questions = parsed.questions
      .slice(0, input.count)
      .map((q) => {
        if (q.type === 'mcq' && q.options.length < 2) {
          return extractiveQuestions(chunks, 1, ['mcq'])[0];
        }
        if (q.type === 'true_false') {
          return { ...q, options: ['True', 'False'] };
        }
        if (q.type !== 'mcq') return { ...q, options: [] };
        return q;
      });
    return { questions, generationMode: 'llm', sources: chunks.slice(0, 3) };
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err instanceof z.ZodError || err instanceof SyntaxError) {
      // Deterministic fallback rather than failing the whole request.
      return { questions: extractiveQuestions(chunks, input.count, input.types), generationMode: 'extractive', sources: chunks.slice(0, 3) };
    }
    throw err;
  }
}

const llmFlashcardsSchema = z.object({
  cards: z.array(z.object({ front: z.string().min(3), back: z.string().min(3) })).min(1),
});

export async function generateFlashcards(
  db: DbAdapter,
  user: AuthUser,
  input: { courseId?: string | null; documentId?: string | null; topic?: string | null; count: number },
): Promise<{ cards: Array<{ front: string; back: string }>; generationMode: 'llm' | 'extractive' }> {
  let chunks: RetrievedChunk[];
  if (input.documentId) {
    chunks = (await chunksForDocument(db, user, input.documentId)).chunks;
  } else if (input.courseId) {
    chunks = await chunksForCourse(db, user, input.courseId, input.topic ?? null);
  } else {
    throw unprocessable('Select a course or document to generate flashcards from');
  }
  if (chunks.length === 0) {
    throw unprocessable('No processed material is available for this selection yet.');
  }

  const provider = getLlmProvider();
  if (!provider) {
    return { cards: extractiveFlashcards(chunks, input.count), generationMode: 'extractive' };
  }
  const material = chunks.map((c, i) => `[${i + 1}] ${c.content}`).join('\n\n');
  try {
    const parsed = llmFlashcardsSchema.parse(
      await generateJson(provider, FLASHCARD_JSON_PROMPT, material, input.count, 'Focus on the most exam-relevant concepts.'),
    );
    return { cards: parsed.cards.slice(0, input.count), generationMode: 'llm' };
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err instanceof z.ZodError || err instanceof SyntaxError) {
      return { cards: extractiveFlashcards(chunks, input.count), generationMode: 'extractive' };
    }
    throw err;
  }
}
