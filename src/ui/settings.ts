import { hasAccess, requestAccess } from '../features/permissions/browser-access';
import {
  DEFAULT_MAX_AI_REQUESTS_PER_APP,
  loadSettings,
  normalizeMaxAiRequests,
  saveSettings
} from '../storage/settings-repository';

import { aiChangeModel, aiModels, aiRemove, aiSave, aiStatus, aiUnlock, providerOrigin } from '../ai/client';
import type { AiModel, ProviderId } from '../ai/types';

import { $ } from './elements';
export async function initSettings(refreshAccess: () => Promise<void>) {
  const saved = await loadSettings();
  const autoBox = $<HTMLInputElement>('setting-autofill');
  const devBox = $<HTMLInputElement>('setting-devmode');
  const aiBox = $<HTMLInputElement>('setting-ai');
  const maxRequests = $<HTMLInputElement>('setting-ai-max-requests');
  autoBox.checked = saved?.autoFillEnabled ?? true;
  devBox.checked = saved?.developerMode ?? false;
  aiBox.checked = saved?.aiEnabled ?? false;
  const consent = $<HTMLInputElement>('setting-page-ai');
  consent.checked = saved?.pageAiConsent === true;
  consent.disabled = !aiBox.checked;
  maxRequests.value = String(saved?.maxAiRequestsPerApplication ?? DEFAULT_MAX_AI_REQUESTS_PER_APP);
  const persist = async () => {
    const normalizedMax = normalizeMaxAiRequests(maxRequests.value);
    maxRequests.value = String(normalizedMax);
    await saveSettings({
      ...saved,
      autoFillEnabled: autoBox.checked,
      developerMode: devBox.checked,
      aiEnabled: aiBox.checked,
      pageAiConsent: consent.checked,
      maxAiRequestsPerApplication: normalizedMax
    });
  };

  async function updateDeveloperMode() {
    document.body.classList.toggle('developer-mode', devBox.checked);
    $('request-count').hidden = !devBox.checked;
    if (!devBox.checked) return;
    const metrics = (await chrome.storage.local.get('applypilotAiMetrics')).applypilotAiMetrics as
      | Record<string, { calls?: number }>
      | undefined;
    const count = Object.values(metrics || {}).reduce((sum, item) => sum + (item.calls || 0), 0);
    $('request-count').textContent = count + ' recorded AI requests';
  }
  await updateDeveloperMode();
  function savePreferences() {
    void persist().catch(() => {
      $('status').textContent = 'Could not save settings. Reopen the panel and retry.';
    });
  }
  autoBox.onchange = savePreferences;
  maxRequests.onchange = savePreferences;
  devBox.onchange = () => {
    void updateDeveloperMode();
    savePreferences();
  };
  consent.onchange = savePreferences;
  aiBox.onchange = () => {
    consent.disabled = !aiBox.checked;
    if (!aiBox.checked) consent.checked = false;
    savePreferences();
  };
  const mode = $<HTMLSelectElement>('ai-storage');
  const provider = $<HTMLSelectElement>('ai-provider'),
    key = $<HTMLInputElement>('ai-api-key'),
    model = $<HTMLSelectElement>('ai-model'),
    secret = $<HTMLInputElement>('ai-unlock-secret'),
    connection = $('ai-connection-status');
  let savedProvider: ProviderId | undefined;
  let locked = false;
  const updateMode = () => {
    const encrypted = mode.value === 'encrypted';
    const unlock = encrypted && locked && provider.value === savedProvider && !key.value;
    $('secret-field').hidden = !encrypted || (!unlock && !key.value && !!savedProvider);
    $('ai-unlock').hidden = !unlock;
    $('ai-save').hidden = unlock;
    if ($('secret-field').hidden) secret.value = '';
    $('storage-hint').textContent = encrypted
      ? 'A local encrypted copy stays on this device. Unlock it once per browser session.'
      : 'The key clears when the browser closes or the extension reloads. Any encrypted copy stays saved.';
  };
  mode.onchange = updateMode;
  key.oninput = updateMode;
  $('nav-settings').addEventListener('click', updateMode);
  let models: AiModel[] = [];
  const setModels = (items: AiModel[], selected = '') => {
    models = items;
    model.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = items.length ? 'Select a model' : 'No compatible models loaded';
    model.append(placeholder);
    for (const entry of items) {
      const option = document.createElement('option');
      option.value = entry.id;
      option.textContent = entry.name === entry.id ? entry.id : `${entry.name} (${entry.id})`;
      model.append(option);
    }
    model.value = items.some((m) => m.id === selected) ? selected : '';
  };
  const refreshStatus = async () => {
    const current = await aiStatus();
    mode.value = current.hasVault && !current.sessionOnly ? 'encrypted' : 'session';
    savedProvider = current.provider;
    locked = !current.unlocked && !!current.hasVault;
    connection.dataset.state = current.unlocked ? 'ready' : current.configured ? 'locked' : 'idle';
    $('ai-remove').hidden = !current.configured;
    if (current.configured) {
      if (!models.some((m) => m.id === current.model) && current.model)
        setModels([{ id: current.model, name: current.model }], current.model);
      provider.value = current.provider || '';
      connection.textContent = `Saved: ${current.provider} · ${current.model} · ${current.unlocked ? 'unlocked' : 'locked'}. ${current.sessionOnly ? 'Session only.' : current.unlocked ? 'Encrypted key available this session.' : 'Enter your unlock secret to use AI.'}`;
    } else connection.textContent = 'No provider configured. Deterministic assistance remains available.';
    updateMode();
    void refreshAccess();
    return current;
  };
  const selectedProvider = () => {
    if (!['gemini', 'openai', 'openrouter'].includes(provider.value)) throw Error('Select a provider first.');
    return provider.value as ProviderId;
  };

  let busy = false;
  async function perform(id: string, progress: string, operation: () => Promise<void>) {
    if (busy) return;
    busy = true;
    const feedback = $('security-status');
    const buttons = ['ai-validate', 'ai-save', 'ai-remove', 'ai-unlock'].map((k) => $<HTMLButtonElement>(k));
    for (const b of buttons) b.disabled = true;
    for (const field of [key, provider, mode, secret, model]) field.disabled = true;
    connection.dataset.state = 'busy';
    connection.textContent = progress;
    feedback.hidden = id === 'ai-validate';
    feedback.textContent = progress;
    try {
      await operation();
      feedback.hidden = true;
    } catch (error) {
      connection.dataset.state = 'error';
      connection.textContent = error instanceof Error ? error.message : 'Unable to update this connection.';
      feedback.textContent = connection.textContent;
    } finally {
      busy = false;
      for (const b of buttons) b.disabled = false;
      for (const field of [key, provider, mode, secret, model]) field.disabled = false;
      await refreshAccess();
    }
  }
  $('ai-validate').onclick = () =>
    perform('ai-validate', 'Checking provider connection…', async () => {
      const choice = selectedProvider();
      if (!key.value.trim() && (choice !== savedProvider || locked))
        throw Error('Enter a provider API key or unlock the saved key first.');
      if (!(await requestAccess(providerOrigin(choice)))) throw Error('Provider network access was not granted.');
      const found = await aiModels(choice, key.value.trim() || undefined);
      setModels(found);
      connection.dataset.state = found.length ? 'ready' : 'idle';
      connection.textContent = found.length
        ? 'Connection accepted. Choose a model below.'
        : 'Connection accepted, but no compatible models were listed.';
    });
  $('ai-save').onclick = () =>
    perform('ai-save', 'Saving configuration…', async () => {
      const selected = model.value,
        choice = selectedProvider();
      if (!selected || !models.some((m) => m.id === selected)) throw Error('Choose a listed model first.');
      if (!(await hasAccess(providerOrigin(choice))))
        throw Error('Test the connection again to allow provider access.');
      if (key.value.trim()) {
        if (mode.value === 'encrypted' && secret.value.length < 12)
          throw Error('Choose an unlock secret of at least 12 characters.');
        await aiSave(choice, selected, key.value.trim(), secret.value, mode.value === 'session');
        key.value = '';
        secret.value = '';
      } else {
        const current = await aiStatus();
        if (!current.configured || !current.unlocked || current.provider !== choice)
          throw Error('Enter a key or unlock the saved key to change models.');
        if (!!current.sessionOnly !== (mode.value === 'session'))
          throw Error('Enter a key to change how it is stored.');
        await aiChangeModel(selected);
      }
      await refreshStatus();
    });
  $('ai-unlock').onclick = () =>
    perform('ai-unlock', 'Unlocking…', async () => {
      await aiUnlock(secret.value);
      secret.value = '';
      const current = await refreshStatus();
      if (current.provider && (await hasAccess(providerOrigin(current.provider)))) {
        const found = await aiModels(current.provider);
        setModels(found, current.model);
      }
    });
  $('ai-remove').onclick = () => {
    if (!confirm('Remove the session key and any encrypted API key from this browser?')) return;
    void perform('ai-remove', 'Removing credentials…', async () => {
      await aiRemove();
      key.value = '';
      secret.value = '';
      provider.value = '';
      setModels([]);
      aiBox.checked = false;
      consent.checked = false;
      consent.disabled = true;
      await persist();
      await refreshStatus();
    });
  };
  provider.onchange = () => {
    key.value = '';
    secret.value = '';
    setModels([]);
    updateMode();
    connection.dataset.state = 'idle';
    connection.textContent = 'Enter the key for the selected provider, then test the connection.';
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.applypilotAiSession && !busy && !key.value && !secret.value)
      void refreshStatus();
    if (area === 'local' && changes.applypilotAiMetrics) void updateDeveloperMode();
  });
  await refreshStatus();
}
