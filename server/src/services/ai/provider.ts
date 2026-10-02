import { config } from '../../config.js';
import { serviceUnavailable } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { getEmbeddingModelName, getEmbeddingProvider } from './embeddings.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  complete(messages: ChatMessage[], opts?: { temperature?: number; maxTokens?: number }): Promise<string>;
  stream(messages: ChatMessage[], opts?: { temperature?: number; maxTokens?: number }): AsyncGenerator<string>;
}

export class ProviderNotConfiguredError extends Error {
  constructor() {
    super('AI provider is not configured');
  }
}

export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export function toProviderError(err: unknown, fallbackMessage: string): ProviderError {
  if (err instanceof ProviderError) return err;
  logger.error('AI provider call failed', err instanceof Error ? err.message : String(err));
  return new ProviderError(fallbackMessage);
}

/**
 * Works with any OpenAI-compatible API (OpenAI, Azure OpenAI gateways,
 * OpenRouter, Together, Ollama with /v1, LM Studio, vLLM...).
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: string;
  readonly model: string;

  constructor(
    private apiKey: string,
    private baseUrl: string,
    model: string,
    name = 'openai-compatible',
  ) {
    this.model = model;
    this.name = name;
  }

  private async request(body: Record<string, unknown>, stream: boolean): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ ...body, stream, model: this.model }),
      });
    } catch (err) {
      throw toProviderError(err, 'Could not reach the AI service. Check AI_BASE_URL and your network connection.');
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      logger.error(`AI provider HTTP ${response.status}: ${detail.slice(0, 500)}`);
      if (response.status === 401 || response.status === 403) {
        throw new ProviderError('The AI service rejected the API key. Check AI_API_KEY.');
      }
      if (response.status === 429) {
        throw new ProviderError('The AI service is rate limiting requests. Try again in a moment.');
      }
      throw new ProviderError('The AI service returned an error. Please try again later.');
    }
    return response;
  }

  async complete(messages: ChatMessage[], opts?: { temperature?: number; maxTokens?: number }): Promise<string> {
    const response = await this.request(
      { messages, temperature: opts?.temperature ?? 0.3, max_tokens: opts?.maxTokens ?? 1600 },
      false,
    );
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new ProviderError('The AI service returned an empty response.');
    return content;
  }

  async *stream(messages: ChatMessage[], opts?: { temperature?: number; maxTokens?: number }): AsyncGenerator<string> {
    const response = await this.request(
      { messages, temperature: opts?.temperature ?? 0.3, max_tokens: opts?.maxTokens ?? 1600 },
      true,
    );
    if (!response.body) throw new ProviderError('The AI service returned an empty stream.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') return;
        try {
          const json = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> };
          const delta = json.choices?.[0]?.delta?.content;
          if (delta) yield delta;
        } catch {
          // Ignore keep-alives / partial frames.
        }
      }
    }
  }
}

let cachedProvider: LlmProvider | null | undefined;

export function getLlmProvider(): LlmProvider | null {
  if (cachedProvider !== undefined) return cachedProvider;
  if (!config.ai.apiKey) {
    cachedProvider = null;
    return cachedProvider;
  }
  cachedProvider = new OpenAiCompatibleProvider(config.ai.apiKey, config.ai.baseUrl, config.ai.chatModel);
  return cachedProvider;
}

/** For tests: reset the cached provider after config changes. */
export function resetLlmProviderCache(): void {
  cachedProvider = undefined;
}

export function aiStatus(): { llmConfigured: boolean; chatModel: string | null; embeddingModel: string } {
  const provider = getLlmProvider();
  return {
    llmConfigured: provider !== null,
    chatModel: provider?.model ?? null,
    embeddingModel: getEmbeddingModelName(),
  };
}

// ─────────────────────────── Diagnostics (admin) ───────────────────────────

export interface AiConnectionTestResult {
  ok: boolean;
  reason?: 'not_configured';
  chatOk?: boolean;
  embeddingOk?: boolean;
  embeddingProvider?: string;
  latencyMs?: number;
  error?: string;
  testedAt: string;
}

let cachedTest: AiConnectionTestResult | null = null;
let cachedTestAt = 0;
const TEST_CACHE_MS = 5 * 60 * 1000;

/** Performs a REAL 1-token chat ping + 1 embedding call against the configured provider. */
export async function testAiConnection(force = false): Promise<AiConnectionTestResult> {
  if (!force && cachedTest && Date.now() - cachedTestAt < TEST_CACHE_MS) return cachedTest;
  const testedAt = new Date().toISOString();
  const provider = getLlmProvider();
  if (!provider) {
    cachedTest = { ok: false, reason: 'not_configured', embeddingProvider: getEmbeddingProvider().name, testedAt };
    cachedTestAt = Date.now();
    return cachedTest;
  }
  const start = Date.now();
  let chatOk = false;
  let embeddingOk = false;
  let error: string | undefined;
  try {
    await provider.complete([{ role: 'user', content: 'Reply with the single word: ok' }], { maxTokens: 5 });
    chatOk = true;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  try {
    await getEmbeddingProvider().embed(['connection test']);
    embeddingOk = true;
  } catch (err) {
    if (!error) error = err instanceof Error ? err.message : String(err);
  }
  cachedTest = {
    ok: chatOk,
    chatOk,
    embeddingOk,
    embeddingProvider: getEmbeddingProvider().name,
    latencyMs: Date.now() - start,
    error,
    testedAt,
  };
  cachedTestAt = Date.now();
  return cachedTest;
}

export function aiBaseUrlHost(): string | null {
  try {
    return new URL(config.ai.baseUrl).host;
  } catch {
    return null;
  }
}

export function requireLlmProvider(): LlmProvider {
  const provider = getLlmProvider();
  if (!provider) throw serviceUnavailable('The AI service is not configured on this server. Set AI_API_KEY to enable generated answers.');
  return provider;
}
