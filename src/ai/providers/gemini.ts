import { ProviderError, jsonValue, nonnegative, providerJson } from '../http';
import type { AiProvider, Generation } from '../types';
import { assertModelId } from '../types';

const base = 'https://generativelanguage.googleapis.com/v1beta';
const headers = (key: string) => ({ 'x-goog-api-key': key, 'Content-Type': 'application/json' });
export const geminiProvider: AiProvider = {
  id: 'gemini',
  async listModels(key) {
    const raw = (await providerJson(`${base}/models?pageSize=1000`, key, headers(key))) as {
      models?: { name?: unknown; displayName?: unknown; supportedGenerationMethods?: unknown }[];
    };
    if (!Array.isArray(raw.models)) throw new ProviderError('response', 'Gemini returned an invalid model list.');
    return raw.models
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          m.name.startsWith('models/') &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => ({
        id: assertModelId((m.name as string).slice(7)),
        name: typeof m.displayName === 'string' ? m.displayName : (m.name as string).slice(7)
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  async generate(key, model, request: Generation) {
    assertModelId(model);
    if (model.includes('/')) throw new ProviderError('model', 'Gemini model identifier is invalid.');
    const start = performance.now();
    const raw = (await providerJson(
      `${base}/models/${encodeURIComponent(model)}:generateContent`,
      key,
      headers(key),
      {
        systemInstruction: { parts: [{ text: request.instructions }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(request.input) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: request.schema,
          maxOutputTokens: request.maxOutputTokens
        }
      },
      request.beforePost, request.signal
    )) as {
      candidates?: {
        finishReason?: string;
        content?: { parts?: { text?: string; thought?: boolean }[] };
      }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const candidate = raw.candidates?.[0];
    if (!candidate)
      throw new ProviderError('response', 'Gemini returned no response candidates.');
    if (candidate.finishReason && candidate.finishReason !== 'STOP') {
      const reason =
        candidate.finishReason === 'MAX_TOKENS'
          ? 'output token limit reached'
          : candidate.finishReason === 'SAFETY' || candidate.finishReason === 'RECITATION'
            ? `stopped for ${candidate.finishReason.toLowerCase()}`
            : 'generation stopped';
      throw new ProviderError('response', `Gemini did not complete a structured response (${reason}).`);
    }
    const output =
      candidate.content?.parts
        ?.filter((p) => !p.thought)
        .map((p) => p.text || '')
        .join('') || '';
    if (!output) throw new ProviderError('response', 'Gemini returned no structured answer.');
    return {
      value: jsonValue(output),
      ...(typeof raw.usageMetadata?.promptTokenCount !== 'number' || typeof raw.usageMetadata?.candidatesTokenCount !== 'number' ? { usageUnavailable: true } : {}),
      usage: {
        inputTokens: nonnegative(raw.usageMetadata?.promptTokenCount),
        outputTokens: nonnegative(raw.usageMetadata?.candidatesTokenCount),
        latencyMs: Math.round(performance.now() - start)
      }
    };
  }
};
