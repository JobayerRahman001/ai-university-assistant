/**
 * Text cleaning + chunking for the RAG pipeline.
 */

export function cleanText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export interface Chunk {
  index: number;
  content: string;
}

/**
 * Paragraph-aware chunker with sentence merging. Produces chunks of roughly
 * `targetChars` characters with `overlapChars` of shared tail/head context.
 */
export function chunkText(text: string, targetChars = 900, overlapChars = 150): Chunk[] {
  const cleaned = cleanText(text);
  if (!cleaned) return [];

  // Treat single newlines as paragraph breaks too — plain-text lecture notes
  // and PDF extraction rarely produce blank lines between sections.
  const paragraphs = cleaned.split(/\n+/);
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed.length > 0) chunks.push(trimmed);
    current = '';
  };

  for (const para of paragraphs) {
    if (para.length > targetChars * 1.5) {
      // Very long paragraph: split by sentences.
      pushCurrent();
      const sentences = splitSentences(para);
      let buf = '';
      for (const sentence of sentences) {
        if (buf.length + sentence.length + 1 > targetChars && buf.length > 0) {
          chunks.push(buf.trim());
          const tail = buf.trim().slice(-overlapChars);
          buf = tail.endsWith('.') || tail.length < overlapChars ? '' : tail;
        }
        buf += (buf ? ' ' : '') + sentence;
      }
      if (buf.trim()) chunks.push(buf.trim());
      continue;
    }
    if (current.length + para.length + 2 > targetChars && current.length > 0) {
      pushCurrent();
    }
    current += (current ? '\n\n' : '') + para;
  }
  pushCurrent();

  return chunks.map((content, index) => ({ index, content }));
}
