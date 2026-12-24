export type ProviderId = 'gemini' | 'openai' | 'openrouter';
export type AiModel = { id: string; name: string };
export type AiUsage = { inputTokens: number; outputTokens: number; latencyMs: number };
export type Generation = {
  instructions: string;
  input: unknown;
  schema: Record<string, unknown>;
  schemaName: string;
  maxOutputTokens: number;
};
export type Generated = { value: unknown; usage: AiUsage };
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
