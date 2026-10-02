import { describe, it, expect } from 'vitest';
import { chunkText, cleanText } from '../../src/services/documents/chunk.js';
import { gradePointFor, VALID_GRADES } from '../../src/utils/gradeScale.js';
import { LocalHashEmbeddings } from '../../src/services/ai/embeddings.js';
import { cosineSimilarity } from '../../src/db/vector.js';
import { buildPlanTasks } from '../../src/services/ai/studyplan.service.js';

describe('cleanText', () => {
  it('normalizes whitespace and newlines', () => {
    const cleaned = cleanText('Hello   world\r\n\r\n\r\nSecond\t paragraph  ');
    expect(cleaned).toBe('Hello world\n\nSecond paragraph');
  });
});

describe('chunkText', () => {
  it('splits long text into roughly-sized chunks', () => {
    const paragraph = 'The compiler translates source code into target code through several phases. '.repeat(40);
    const chunks = chunkText(paragraph, 900, 150);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(1400);
      expect(c.content.trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps paragraph boundaries intact', () => {
    const text = `${'A'.repeat(100)}\n\n${'B'.repeat(100)}\n\n${'C'.repeat(100)}`;
    const chunks = chunkText(text, 900, 0);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].content).toContain('\n\n');
  });

  it('returns empty for empty input', () => {
    expect(chunkText('')).toHaveLength(0);
    expect(chunkText('   \n  ')).toHaveLength(0);
  });
});

describe('gradeScale', () => {
  it('maps letters to points', () => {
    expect(gradePointFor('A')).toBe(4.0);
    expect(gradePointFor('a-')).toBe(3.7);
    expect(gradePointFor('F')).toBe(0);
    expect(gradePointFor('Z')).toBeNull();
  });

  it('has a complete scale', () => {
    expect(VALID_GRADES).toContain('B+');
    expect(VALID_GRADES).toHaveLength(11);
  });
});

describe('LocalHashEmbeddings', () => {
  const embedder = new LocalHashEmbeddings();

  it('is deterministic', async () => {
    const [a] = await embedder.embed(['Lexical analysis is the first phase of a compiler.']);
    const [b] = await embedder.embed(['Lexical analysis is the first phase of a compiler.']);
    expect(a).toEqual(b);
  });

  it('normalizes vectors to unit length', async () => {
    const [v] = await embedder.embed(['Some sample text about parsers and tokens.']);
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it('scores related text higher than unrelated text', async () => {
    const [q] = await embedder.embed(['lexical analysis tokens patterns']);
    const [related] = await embedder.embed(['The lexical analyzer groups characters into tokens using patterns.']);
    const [unrelated] = await embedder.embed(['Machine learning models require large datasets for training networks.']);
    expect(cosineSimilarity(q, related)).toBeGreaterThan(cosineSimilarity(q, unrelated));
  });

  it('produces zero-vector for empty text without crashing', async () => {
    const [v] = await embedder.embed(['']);
    expect(v.every((x) => x === 0)).toBe(true);
  });
});

describe('buildPlanTasks', () => {
  it('distributes topics over the days before the exam with a final review', () => {
    const exam = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const tasks = buildPlanTasks({
      examDate: exam,
      hoursPerDay: 2,
      topics: ['Lexical Analysis', 'Parsing', 'Syntax Directed Translation'],
      confidence: 'medium',
    });
    expect(tasks.length).toBeGreaterThanOrEqual(4);
    const last = tasks[tasks.length - 1];
    expect(last.topic).toBe('Final review');
    // All dates are non-decreasing
    for (let i = 1; i < tasks.length; i++) {
      expect(tasks[i].taskDate >= tasks[i - 1].taskDate).toBe(true);
    }
    // Total hours ≈ days × hoursPerDay (within rounding)
    const totalHours = tasks.reduce((s, t) => s + t.hours, 0);
    expect(totalHours).toBeLessThanOrEqual(7 * 2.01);
  });

  it('handles topics shorter than days by cycling', () => {
    const exam = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const tasks = buildPlanTasks({ examDate: exam, hoursPerDay: 2, topics: ['Graphs'], confidence: 'low' });
    expect(tasks.length).toBeGreaterThan(1);
  });

  it('falls back to a single review day when the exam is tomorrow', () => {
    const exam = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const tasks = buildPlanTasks({ examDate: exam, hoursPerDay: 3, topics: ['Everything'], confidence: 'high' });
    expect(tasks.length).toBe(1);
    expect(tasks[0].hours).toBe(3);
  });
});
