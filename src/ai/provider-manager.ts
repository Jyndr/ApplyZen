import { validationSchema } from './contract';
import { openKey, sealKey, type StoredAiConfig } from './credential-manager';
import { providerFor } from './provider-registry';
import { redactSecrets } from './security';
import { assertModelId, type AiModel, type Generated, type Generation, type ProviderId } from './types';

const storageKey = 'applypilotAiVault';
const sessionKey = 'applypilotAiSession';
type Selection = Omit<StoredAiConfig, 'encryptedKey'>;
type Session = Selection & { key: string; sessionOnly: boolean };
let quotaQueue = Promise.resolve();

async function stored() {
  return (await chrome.storage.local.get(storageKey))[storageKey] as StoredAiConfig | undefined;
}
async function current() {
  const session = (await chrome.storage.session.get(sessionKey))[sessionKey] as Session | undefined;
  const vault = await stored();
  const unlocked = session?.sessionOnly || session?.revision === vault?.revision ? session : undefined;
  return { config: unlocked || vault, unlocked, vault };
}
async function activate(config: Selection, key: string, sessionOnly: boolean) {
  const { provider, model, revision } = config;
  await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.storage.session.set({ [sessionKey]: { provider, model, revision, key, sessionOnly } });
  return aiStatus();
}
export async function aiStatus() {
  const { config, unlocked, vault } = await current();
  return config
    ? {
        configured: true,
        provider: config.provider,
        model: config.model,
        revision: config.revision,
        unlocked: !!unlocked,
        sessionOnly: !!unlocked?.sessionOnly,
        hasVault: !!vault
      }
    : { configured: false, unlocked: false };
}
export async function discoverModels(provider: ProviderId, key?: string): Promise<AiModel[]> {
  const { unlocked } = await current();
  const credential = key || (unlocked?.provider === provider ? unlocked.key : undefined);
  if (!credential) throw Error('Enter an API key or unlock the saved configuration.');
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
  key: string,
  secret: string,
  sessionOnly = false
) {
  const encryptedKey = sessionOnly ? undefined : await sealKey(key, secret);
  try {
    await validateModel(provider, model, key);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Provider validation failed.';
    throw Error(redactSecrets(msg, [key, secret]));
  }
  const config = { provider, model, revision: crypto.randomUUID() };
  if (encryptedKey) await chrome.storage.local.set({ [storageKey]: { ...config, encryptedKey } });
  return activate(config, key, sessionOnly);
}
export async function changeAiModel(model: string) {
  const { vault, unlocked } = await current();
  if (!unlocked) throw Error('Unlock AI settings first.');
  try {
    await validateModel(unlocked.provider, model, unlocked.key);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Model validation failed.';
    throw Error(redactSecrets(msg, [unlocked.key]));
  }
  const next = { provider: unlocked.provider, model, revision: crypto.randomUUID() };
  if (!unlocked.sessionOnly && vault) await chrome.storage.local.set({ [storageKey]: { ...vault, ...next } });
  return activate(next, unlocked.key, unlocked.sessionOnly);
}
export async function unlockAi(secret: string) {
  const config = await stored();
  if (!config) throw Error('No saved AI provider is configured.');
  const key = await openKey(config.encryptedKey, secret);
  return activate(config, key, false);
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
  cost = 1
): Promise<Generated & { provider: ProviderId; model: string; revision: string }> {
  const { config, unlocked } = await current();
  const settings = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as
    | { aiEnabled?: boolean; maxAiRequestsPerApplication?: number }
    | undefined;
  const enabled = settings?.aiEnabled;
  if (!enabled) throw Error('AI is disabled in settings.');
  if (!config) throw Error('Configure your own API key in Settings first (BYOK required).');
  if (!unlocked || unlocked.revision !== config.revision)
    throw Error('Unlock AI settings before requesting a suggestion.');
  if (!Number.isInteger(cost) || cost < 1 || cost > 4 || !scope || scope.length > 1000)
    throw Error('Invalid AI request.');
  if (!(await takeQuota(scope, cost, settings?.maxAiRequestsPerApplication)))
    throw Error('AI request quota reached for this application.');
  try {
    const output = await providerFor(config.provider).generate(unlocked.key, config.model, request);
    return { ...output, provider: config.provider, model: config.model, revision: config.revision };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI provider request failed.';
    throw Error(redactSecrets(msg, [unlocked.key]));
  }
}
