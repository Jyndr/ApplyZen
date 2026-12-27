import { ProviderError, jsonValue, nonnegative, providerJson } from '../http';
import type { AiProvider, Generation } from '../types';
import { assertModelId } from '../types';

const base = 'https://api.openai.com/v1';
export const openaiProvider: AiProvider = {
  id: 'openai',
  async listModels(key) {
    const raw = (await providerJson(`${base}/models`, key, { Authorization: `Bearer ${key}` })) as {
      data?: { id?: unknown }[];
    };
    if (!Array.isArray(raw.data)) throw new ProviderError('response', 'OpenAI returned an invalid model list.');
    return raw.data
      .filter(
        (m) =>
          typeof m.id === 'string' &&
          !/(?:embedding|audio|realtime|image|transcribe|tts|whisper|moderation|dall-e|sora|computer-use)/i.test(
            m.id
          )
      )
      .map((m) => ({ id: assertModelId(m.id as string), name: m.id as string }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  async generate(key, model, request: Generation) {
    assertModelId(model);
    const start = performance.now();
    const raw = (await providerJson(
      `${base}/responses`,
      key,
      { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      {
        model,
        instructions: request.instructions,
        input: JSON.stringify(request.input),
        text: { format: { type: 'json_schema', name: request.schemaName, strict: true, schema: request.schema } },
        max_output_tokens: request.maxOutputTokens,
        store: false
      },
      request.beforePost, request.signal
    )) as {
      status?: string;
      incomplete_details?: unknown;
      output?: { status?: string; content?: { type?: string; text?: string }[] }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    if (raw.incomplete_details || (raw.status && raw.status !== 'completed') ||
        raw.output?.some(o => (o.status && o.status !== 'completed') || o.content?.some(c => c.type === 'refusal')))
      throw new ProviderError('response', 'OpenAI did not complete the response.');
    const output =
      raw.output
        ?.flatMap((o) => o.content || [])
        .filter((c) => c.type === 'output_text')
        .map((c) => c.text || '')
        .join('') || '';
    if (!output) throw new ProviderError('response', 'OpenAI returned no structured answer.');
    return {
      value: jsonValue(output),
      ...(typeof raw.usage?.input_tokens !== 'number' || typeof raw.usage?.output_tokens !== 'number' ? { usageUnavailable: true } : {}),
      usage: {
        inputTokens: nonnegative(raw.usage?.input_tokens),
        outputTokens: nonnegative(raw.usage?.output_tokens),
        latencyMs: Math.round(performance.now() - start)
      }
    };
  }
};
