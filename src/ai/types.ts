export type ProviderId = 'gemini' | 'openai' | 'openrouter';
export type AiModel = { id: string; name: string; contextLength?: number; promptPrice?: number; outputPrice?: number };
export type AiUsage = { inputTokens: number; outputTokens: number; latencyMs: number };
export type Generation = {
  instructions: string;
  input: unknown;
  schema: Record<string, unknown>;
  schemaName: string;
  maxOutputTokens: number;
  signal?: AbortSignal;
  beforePost?: () => Promise<void>;
};
export type Generated = { value: unknown; usage: AiUsage; usageUnavailable?: boolean };
export interface AiProvider {
  readonly id: ProviderId;
  listModels(key: string): Promise<AiModel[]>;
  generate(key: string, model: string, request: Generation): Promise<Generated>;
}
export const modelIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:/+~-]{0,199}$/;
export function assertModelId(id: string) {
  if (!modelIdPattern.test(id) || id.includes('..') || id.includes('//')) throw Error('Invalid model identifier.');
  return id;
}

/**
 * Conservative context-budget estimator (in approximate serialized input characters)
 * for splitting large application forms into safe batches without losing questions.
 */
export function modelContextBudget(provider?: ProviderId, model?: string): {
  maxQuestions: number;
  maxChars: number;
  maxOutputTokens: number;
} {
  const m = (model || '').toLowerCase();
  // Small/legacy models get tighter batch caps to avoid truncation or context overflows.
  if (/(?:gpt-3\.5|8k|mini-small|gemma-2b|7b|8b)/.test(m)) {
    return { maxQuestions: 12, maxChars: 24000, maxOutputTokens: 4096 };
  }
  if (provider === 'gemini') {
    return { maxQuestions: 30, maxChars: 120000, maxOutputTokens: 12000 };
  }
  if (provider === 'openrouter') {
    return { maxQuestions: 24, maxChars: 80000, maxOutputTokens: 10000 };
  }
  return { maxQuestions: 30, maxChars: 120000, maxOutputTokens: 12000 };
}

export function providerDisplayName(provider?: ProviderId): string {
  if (provider === 'gemini') return 'Google Gemini';
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'openrouter') return 'OpenRouter';
  return 'your selected provider';
}
