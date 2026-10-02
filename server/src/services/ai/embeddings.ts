import { config } from '../../config.js';
import { logger } from '../../utils/logger.js';

export interface EmbeddingProvider {
  readonly name: string;
  readonly dim: number;
  embed(texts: string[]): Promise<number[][]>;
}

/** Deterministic hashing embedder — zero-dependency offline fallback. */
export class LocalHashEmbeddings implements EmbeddingProvider {
  readonly name = 'local-hash-v1';
  readonly dim = 384;

  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && t.length <= 30);
  }

  /** FNV-1a — deterministic across processes and platforms. */
  private hash(str: string, seed: number): number {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  private tokenVector(token: string): number[] {
    const vec = new Array<number>(this.dim).fill(0);
    const h1 = this.hash(token, 0x811c9dc5);
    const h2 = this.hash(token.split('').reverse().join(''), 0x9e3779b9);
    vec[h1 % this.dim] += 1;
    vec[h2 % this.dim] += 0.5;
    return vec;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const tokens = this.tokenize(text);
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      const vec = new Array<number>(this.dim).fill(0);
      for (const [token, count] of tf) {
        const weight = 1 + Math.log(count); // sublinear TF
        const tv = this.tokenVector(token);
        for (let i = 0; i < this.dim; i++) vec[i] += weight * tv[i];
      }
      // Bigrams give a bit of phrase sensitivity.
      for (let i = 0; i < tokens.length - 1; i++) {
        const bigram = `${tokens[i]}_${tokens[i + 1]}`;
        const h = this.hash(bigram, 0x1234567) % this.dim;
        vec[h] += 0.75;
      }
      const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
      if (norm === 0) return vec;
      return vec.map((v) => v / norm);
    });
  }
}

/** OpenAI-compatible /embeddings endpoint. */
export class OpenAiEmbeddings implements EmbeddingProvider {
  readonly name: string;
  readonly dim: number;

  constructor(
    private apiKey: string,
    private baseUrl: string,
    readonly model: string,
    dim = 1536,
  ) {
    this.name = `openai:${model}`;
    this.dim = dim;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const results: number[][] = [];
    const batchSize = 64;
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const response = await fetch(`${this.baseUrl}/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ model: this.model, input: batch }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        logger.error(`Embedding provider HTTP ${response.status}: ${detail.slice(0, 300)}`);
        throw new Error(`Embedding provider failed with HTTP ${response.status}`);
      }
      const data = (await response.json()) as { data: Array<{ embedding: number[]; index: number }> };
      const sorted = [...data.data].sort((a, b) => a.index - b.index);
      results.push(...sorted.map((d) => d.embedding));
    }
    return results;
  }
}

let cachedEmbedder: EmbeddingProvider | undefined;

export function getEmbeddingProvider(): EmbeddingProvider {
  if (cachedEmbedder) return cachedEmbedder;
  if (config.ai.apiKey) {
    cachedEmbedder = new OpenAiEmbeddings(config.ai.apiKey, config.ai.baseUrl, config.ai.embeddingModel);
  } else {
    cachedEmbedder = new LocalHashEmbeddings();
  }
  return cachedEmbedder;
}

export function getEmbeddingModelName(): string {
  return getEmbeddingProvider().name;
}

export function resetEmbeddingProviderCache(): void {
  cachedEmbedder = undefined;
}
