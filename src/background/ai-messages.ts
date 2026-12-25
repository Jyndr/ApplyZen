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
        return saveAiConfig(msg.provider as ProviderId, msg.model, msg.key, msg.secret, msg.sessionOnly === true);
      case 'applypilot:ai:change-model':
        return changeAiModel(msg.model);
      case 'applypilot:ai:unlock':
        return unlockAi(msg.secret);
      case 'applypilot:ai:remove':
        return removeAiConfig();
      case 'applypilot:ai:assist':
        return assist(msg.body);
      case 'applypilot:ai:assist-batch':
        return assistBatch(msg.body);
      case 'applypilot:ai:resume':
        return interpretResume(msg.body);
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
            : 'AI validation failed. Review the page and try again.'
      })
    );
  return true;
});
