import { ProviderError, jsonValue, nonnegative, providerJson } from '../http';
import type { AiProvider, Generation } from '../types';
import { assertModelId } from '../types';

const base = 'https://openrouter.ai/api/v1';
const headers = (key: string) => ({
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json',
  'X-OpenRouter-Title': 'ApplyPilot'
});
export const openrouterProvider: AiProvider = {
  id: 'openrouter',
  async listModels(key) {
    const raw = (await providerJson(`${base}/models/user`, key, headers(key))) as {
      data?: {
        id?: unknown;
        name?: unknown;
        supported_parameters?: unknown;
        architecture?: { output_modalities?: unknown };
      }[];
    };
    if (!Array.isArray(raw.data))
      throw new ProviderError('response', 'OpenRouter returned an invalid model list.');
    return raw.data
      .filter(
        (m) =>
          typeof m.id === 'string' &&
          Array.isArray(m.supported_parameters) &&
          m.supported_parameters.includes('structured_outputs') &&
          (!Array.isArray(m.architecture?.output_modalities) || m.architecture.output_modalities.includes('text'))
      )
      .map((m) => ({
        id: assertModelId(m.id as string),
        name: typeof m.name === 'string' ? m.name : (m.id as string)
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  async generate(key, model, request: Generation) {
    assertModelId(model);
    if (!model.includes('/')) throw new ProviderError('model', 'OpenRouter model identifier is invalid.');
    const start = performance.now();
    const raw = (await providerJson(`${base}/chat/completions`, key, headers(key), {
      model,
      messages: [
        { role: 'system', content: request.instructions },
        { role: 'user', content: JSON.stringify(request.input) }
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: request.schemaName, strict: true, schema: request.schema }
      },
      provider: { require_parameters: true },
      max_tokens: request.maxOutputTokens
    })) as {
      choices?: { finish_reason?: string; message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = raw.choices?.[0];
    if (!choice || (choice.finish_reason && choice.finish_reason !== 'stop'))
      throw new ProviderError('response', 'OpenRouter did not complete a structured response.');
    if (!choice.message?.content) throw new ProviderError('response', 'OpenRouter returned no structured answer.');
    return {
      value: jsonValue(choice.message.content),
      usage: {
        inputTokens: nonnegative(raw.usage?.prompt_tokens),
        outputTokens: nonnegative(raw.usage?.completion_tokens),
        latencyMs: Math.round(performance.now() - start)
      }
    };
  }
};
