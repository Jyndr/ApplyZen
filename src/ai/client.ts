import type { AiModel, ProviderId } from './types';

export type AiStatus = {
  configured: boolean;
  unlocked: boolean;
  sessionOnly?: boolean;
  hasVault?: boolean;
  provider?: ProviderId;
  model?: string;
  revision?: string;
};
type Reply<T> = { ok: true; data: T } | { ok: false; error: string };
export async function aiMessage<T>(action: string, fields: Record<string, unknown> = {}): Promise<T> {
  const reply = (await chrome.runtime.sendMessage({ type: `applypilot:ai:${action}`, ...fields })) as Reply<T>;
  if (!reply || !reply.ok) throw Error(reply?.error || 'AI background worker is unavailable.');
  return reply.data;
}
export const aiStatus = () => aiMessage<AiStatus>('status');
export const aiModels = (provider: ProviderId, key?: string) => aiMessage<AiModel[]>('models', { provider, key });
export const aiSave = (provider: ProviderId, model: string, key: string, secret: string, sessionOnly = false) =>
  aiMessage<AiStatus>('save', { provider, model, key, secret, sessionOnly });
export const aiChangeModel = (model: string) => aiMessage<AiStatus>('change-model', { model });
export const aiUnlock = (secret: string) => aiMessage<AiStatus>('unlock', { secret });
export const aiRemove = () => aiMessage<AiStatus>('remove');
export const providerOrigin = (provider: ProviderId) =>
  provider === 'gemini'
    ? 'https://generativelanguage.googleapis.com/*'
    : provider === 'openai'
      ? 'https://api.openai.com/*'
      : 'https://openrouter.ai/*';
