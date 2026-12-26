import { recordUsage, usageDelta } from '../storage/provider-usage';
import { validationSchema } from './contract';
import { openKey, type StoredAiConfig } from './credential-manager';
import { providerFor } from './provider-registry';
import { redactSecrets } from './security';
import { assertModelId, modelContextBudget, type AiModel, type Generated, type Generation, type ProviderId } from './types';

const storageKey = 'applypilotAiVault';
const sessionKey = 'applypilotAiSession';
type Selection = { provider: ProviderId; model: string; revision: string };
type Session = Selection & { key: string; sessionOnly?: boolean };
let quotaQueue = Promise.resolve();

async function ensureTrustedStorage() {
  await chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
}
async function stored() {
  return (await chrome.storage.local.get(storageKey))[storageKey] as StoredAiConfig | undefined;
}
async function current() {
  const vault = await stored();
  // Persistent saved key: immediately ready across browser, extension, and computer restarts.
  if (vault && typeof vault.apiKey === 'string' && vault.apiKey.length > 0) {
    const active: Session = {
      provider: vault.provider,
      model: vault.model,
      revision: vault.revision,
      key: vault.apiKey,
      sessionOnly: false
    };
    return { config: active, unlocked: active, vault, legacyEncrypted: false };
  }
  const session = (await chrome.storage.session.get(sessionKey))[sessionKey] as Session | undefined;
  const unlocked =
    session && typeof session.key === 'string' && session.key.length > 0 &&
    (session.sessionOnly || (!!vault && session.revision === vault.revision))
      ? session
      : undefined;
  const legacyEncrypted = !!vault && 'encryptedKey' in vault && !!vault.encryptedKey;
  return { config: unlocked || vault, unlocked, vault, legacyEncrypted };
}
export async function aiStatus() {
  const { config, unlocked, legacyEncrypted } = await current();
  return config
    ? {
        configured: true,
        provider: config.provider,
        model: config.model,
        revision: config.revision,
        unlocked: !!unlocked,
        sessionOnly: !!unlocked?.sessionOnly && !legacyEncrypted,
        hasVault: legacyEncrypted
      }
    : { configured: false, unlocked: false };
}
export async function discoverModels(provider: ProviderId, key?: string): Promise<AiModel[]> {
  const { unlocked } = await current();
  const credential = key || (unlocked?.provider === provider ? unlocked.key : undefined);
  if (!credential) throw Error('Enter an API key or unlock your previously saved key first.');
  try {
    return await providerFor(provider).listModels(credential);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to connect to the provider.';
    throw Error(redactSecrets(msg, [credential]));
  }
}
async function validateModel(provider: ProviderId, model: string, key: string) {
  const adapter = providerFor(provider);
  assertModelId(model);
  if (!key || key.length > 1000 || /[\r\n]/.test(key)) throw Error('Enter a valid API key.');
  const models = await adapter.listModels(key);
  if (!models.some((m) => m.id === model)) throw Error('Choose a model available for this API key.');
  const probe = await adapter.generate(key, model, {
    instructions: 'Return only JSON with ok true.',
    input: { test: 'connection' },
    schema: validationSchema,
    schemaName: 'applyzen_connection',
    maxOutputTokens: 256
  });
  if (!probe.value || typeof probe.value !== 'object' || (probe.value as { ok?: unknown }).ok !== true)
    throw Error('The selected model did not return the required structured output.');
}
export async function saveAiConfig(
  provider: ProviderId,
  model: string,
  key: string
) {
  try {
    await validateModel(provider, model, key);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Provider validation failed.';
    throw Error(redactSecrets(msg, [key]));
  }
  await ensureTrustedStorage();
  const config: StoredAiConfig = { provider, model, revision: crypto.randomUUID(), apiKey: key };
  await chrome.storage.local.set({ [storageKey]: config });
  await chrome.storage.session.remove(sessionKey);
  return aiStatus();
}
export async function changeAiModel(model: string) {
  const { unlocked, vault, legacyEncrypted } = await current();
  if (!unlocked) throw Error('Enter your API key or unlock your previously saved key first.');
  try {
    await validateModel(unlocked.provider, model, unlocked.key);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Model validation failed.';
    throw Error(redactSecrets(msg, [unlocked.key]));
  }
  await ensureTrustedStorage();
  const next = { provider: unlocked.provider, model, revision: crypto.randomUUID() };
  if (vault && !legacyEncrypted) {
    await chrome.storage.local.set({ [storageKey]: { ...next, apiKey: unlocked.key } });
  } else if (legacyEncrypted && vault) {
    // Preserve key persistently when updating a previously unlocked legacy configuration.
    await chrome.storage.local.set({ [storageKey]: { ...next, apiKey: unlocked.key } });
    await chrome.storage.session.remove(sessionKey);
  } else {
    await chrome.storage.session.set({ [sessionKey]: { ...next, key: unlocked.key, sessionOnly: true } });
  }
  return aiStatus();
}
/** One-time migration for legacy password-encrypted keys; saves persistently without password afterwards. */
export async function unlockAi(secret: string) {
  const config = await stored();
  if (!config) throw Error('No saved AI provider is configured.');
  if ('apiKey' in config && config.apiKey) return aiStatus();
  const key = await openKey(config.encryptedKey!, secret);
  await ensureTrustedStorage();
  await chrome.storage.local.set({
    [storageKey]: { provider: config.provider, model: config.model, revision: config.revision, apiKey: key }
  });
  await chrome.storage.session.remove(sessionKey);
  return aiStatus();
}
export async function removeAiConfig() {
  await chrome.storage.session.remove(sessionKey);
  await chrome.storage.local.remove(storageKey);
  return aiStatus();
}
async function takeQuota(scope: string, cost: number, configuredAppMax?: number) {
  let allowed = false;
  const work = quotaQueue.then(async () => {
    const now = Date.now(),
      minute = Math.floor(now / 60000),
      hour = Math.floor(now / 3600000);
    const all =
      ((await chrome.storage.local.get('applypilotAiQuota')).applypilotAiQuota as
        | Record<string, number>
        | undefined) || {};
    const next = Object.fromEntries(
      Object.entries(all).filter(([k]) => {
        const parts = k.split(':');
        return parts[0] === 'm' ? Number(parts[1]) >= minute - 1 : Number(parts[1]) >= hour - 1;
      })
    );
    // Keep runaway-loop protection while honoring higher user-configured BYOK limits.
    const scopeLimit =
      typeof configuredAppMax === 'number' && configuredAppMax > 6
        ? Math.min(100, Math.floor(configuredAppMax))
        : 6;
    const perMinute = Math.max(6, Math.min(30, scopeLimit));
    const perHour = Math.max(30, scopeLimit * 3);
    const keys = [`m:${minute}`, `h:${hour}`, `s:${hour}:${scope}`],
      limits = [perMinute, perHour, scopeLimit];
    if (keys.some((k, i) => (next[k] || 0) + cost > limits[i])) return;
    keys.forEach((k) => (next[k] = (next[k] || 0) + cost));
    await chrome.storage.local.set({ applypilotAiQuota: next });
    allowed = true;
  });
  quotaQueue = work.catch(() => {});
  await work;
  return allowed;
}
export async function generateAi(
  request: Generation,
  scope: string,
  cost = 1,
  expectedRevision?: string
): Promise<Generated & { provider: ProviderId; model: string; revision: string }> {
  const { config, unlocked } = await current();
  const settings = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as
    | { aiEnabled?: boolean; maxAiRequestsPerApplication?: number }
    | undefined;
  const enabled = settings?.aiEnabled;
  if (!enabled) throw Error('AI is disabled in settings.');
  if (!config) throw Error('Add your API key in Settings first.');
  if (expectedRevision && config.revision !== expectedRevision) throw Error('Provider changed. Review your selection and retry.');
  if (!unlocked || unlocked.revision !== config.revision)
    throw Error('Enter your previous password once in Settings to finish migrating your saved key.');
  if (!Number.isInteger(cost) || cost < 1 || cost > 4 || !scope || scope.length > 1000)
    throw Error('Invalid AI request.');
  if (!(await takeQuota(scope, cost, settings?.maxAiRequestsPerApplication)))
    throw Error('AI request quota reached for this application.');
  let posts = 0;
  const started = performance.now();
  try {
    const limit = modelContextBudget(config.provider, config.model).maxOutputTokens;
    const output = await providerFor(config.provider).generate(unlocked.key, config.model, {
      ...request,
      maxOutputTokens: Math.min(request.maxOutputTokens, limit),
      beforePost: async () => {
        const live = await current();
        if (live.unlocked?.revision !== unlocked.revision) throw Error('Provider changed. Review your selection and retry.');
        const settings = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as
          { aiEnabled?: boolean; pageAiConsent?: boolean; aiConsentProvider?: ProviderId } | undefined;
        if (!settings?.aiEnabled || (request.schemaName !== 'applyzen_resume' &&
            (!settings.pageAiConsent || (settings.aiConsentProvider && settings.aiConsentProvider !== config.provider))))
          throw Error('Data sharing consent is required for the selected provider.');
        await request.beforePost?.();
        await recordUsage(scope, { posts: 1, retries: posts > 0 ? 1 : 0,
          corrections: !posts && request.schemaName === 'applyzen_batch_retry' ? 1 : 0 });
        posts++;
      }
    });
    await recordUsage(scope, usageDelta(output.usage, output.usageUnavailable));
    return { ...output, provider: config.provider, model: config.model, revision: config.revision };
  } catch (err) {
    if (posts) await recordUsage(scope, { failed: 1, unknownUsage: 1, latencyMs: Math.round(performance.now() - started) });
    const msg = err instanceof Error ? err.message : 'AI provider request failed.';
    throw Error(redactSecrets(msg, [unlocked.key]));
  }
}
