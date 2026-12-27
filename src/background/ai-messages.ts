import { assist, assistBatch, interpretResume } from '../ai/orchestrator';
import {
  aiStatus,
  changeAiModel,
  discoverModels,
  removeAiConfig,
  saveAiConfig,
  unlockAi
} from '../ai/provider-manager';
import { redactSecrets } from '../ai/security';
import type { ProviderId } from '../ai/types';

// A toolbar activation can open two extension views for the same document.
// Share only matching automatic requests, never an explicit retry or regeneration.
const recent = new Map<string, Promise<Awaited<ReturnType<typeof assistBatch>>>>();
async function sharedBatch(scope: unknown, body: Parameters<typeof assistBatch>[0]) {
  if (typeof scope !== 'string' || !scope || !body || typeof body !== 'object' ||
      !('requests' in body) || !Array.isArray(body.requests) || 'resume' in body) return assistBatch(body);
  const key = JSON.stringify([scope, body], (name, value) =>
    name === 'applicationIdentity' || name === 'applicationSession' ? undefined : value);
  const prior = recent.get(key);
  if (prior) {
    const result = await prior;
    return { ...result, calls: 0, usage: { inputTokens: 0, outputTokens: 0, latencyMs: 0 } };
  }
  const pending = assistBatch(body);
  recent.set(key, pending);
  const forget = () => { if (recent.get(key) === pending) recent.delete(key); };
  try {
    const result = await pending;
    if (result.result.results.every(v => !!(v as { proposedAnswer?: string }).proposedAnswer))
      setTimeout(forget, 5000);
    else forget();
    return result;
  } catch (error) {
    forget();
    throw error;
  }
}
chrome.storage.onChanged.addListener(changes => {
  if (changes.applypilotSettings || changes.applypilotAiVault || changes.applypilotAiSession || changes.candidate)
    recent.clear();
});

const resumeRequests = new Map<string, AbortController>();

// Credentials and provider traffic stay in the trusted background worker. Content
// scripts and webpages cannot use this API, even though they share the extension ID.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('applypilot:ai:')) return false;
  const trusted = `chrome-extension://${chrome.runtime.id}/`;
  if (
    typeof sender.url !== 'string' ||
    !sender.url.startsWith(trusted) ||
    !new URL(sender.url).pathname.endsWith('/index.html')
  ) {
    sendResponse({ ok: false, error: 'AI requests are available only from ApplyZen settings.' });
    return false;
  }
  const run = async () => {
    switch (msg.type) {
      case 'applypilot:ai:status':
        return aiStatus();
      case 'applypilot:ai:models':
        return discoverModels(msg.provider as ProviderId, typeof msg.key === 'string' ? msg.key : undefined);
      case 'applypilot:ai:save':
        return saveAiConfig(msg.provider as ProviderId, msg.model, msg.key);
      case 'applypilot:ai:change-model':
        return changeAiModel(msg.model);
      case 'applypilot:ai:unlock':
        return unlockAi(msg.secret);
      case 'applypilot:ai:remove':
        return removeAiConfig();
      case 'applypilot:ai:assist':
        return assist(msg.body);
      case 'applypilot:ai:assist-batch':
        return sharedBatch(msg.siteScope, msg.body);
      case 'applypilot:ai:cancel-resume':
        resumeRequests.get(msg.requestId)?.abort();
        return;
      case 'applypilot:ai:resume': {
        const controller = new AbortController();
        resumeRequests.set(msg.requestId, controller);
        try {
          return await interpretResume(msg.body, controller.signal);
        } finally {
          resumeRequests.delete(msg.requestId);
        }
      }
      default:
        throw Error('Unknown AI request.');
    }
  };
  void run()
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error) =>
      sendResponse({
        ok: false,
        error:
          error instanceof Error && ['Error', 'ProviderError'].includes(error.name)
            ? redactSecrets(error.message, typeof msg.key === 'string' ? [msg.key] : [])
            : 'The AI response could not be validated. Please retry or try another model in Settings.'
      })
    );
  return true;
});
