import { geminiProvider } from './providers/gemini';
import { openaiProvider } from './providers/openai';
import { openrouterProvider } from './providers/openrouter';
import type { AiProvider, ProviderId } from './types';
const providers: Record<ProviderId, AiProvider> = {
  gemini: geminiProvider,
  openai: openaiProvider,
  openrouter: openrouterProvider
};
export function providerFor(value: unknown): AiProvider {
  if (value !== 'gemini' && value !== 'openai' && value !== 'openrouter')
    throw Error('Select Gemini, OpenAI or OpenRouter.');
  return providers[value];
}
