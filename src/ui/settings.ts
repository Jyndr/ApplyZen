import { hasAccess, requestAccess } from '../features/permissions/browser-access';
import { approvedAnswers } from '../storage/answer-repository';
import { load as loadCandidate } from '../storage/candidate-repository';
import {
  DEFAULT_MAX_AI_REQUESTS_PER_APP,
  loadSettings,
  normalizeMaxAiRequests,
  saveSettings
} from '../storage/settings-repository';

import { aiChangeModel, aiModels, aiRemove, aiSave, aiStatus, aiUnlock, providerOrigin } from '../ai/client';
import { redactSecrets } from '../ai/security';
import { providerDisplayName, type AiModel, type ProviderId } from '../ai/types';

import { $ } from './elements';
export async function initSettings(refreshAccess: () => Promise<void>) {
  let saved = await loadSettings();
  const maxRequests = $<HTMLInputElement>('setting-ai-max-requests');
  const consentBox = $<HTMLInputElement>('ai-consent-confirm');
  const consentWrap = $('ai-consent-wrap');
  const consentLabel = $('ai-consent-label');
  const consentStatus = $('ai-consent-status');
  const maskedRow = $('ai-masked-row');
  const maskedKey = $('ai-masked-key');
  const replaceKeyBtn = $<HTMLButtonElement>('ai-replace-key-btn');
  const keyField = $('ai-key-field');
  const knowledgeStatus = $('knowledge-index-status');

  maxRequests.value = String(saved?.maxAiRequestsPerApplication ?? DEFAULT_MAX_AI_REQUESTS_PER_APP);
  let replacingKey = false;

  const persist = async (overrides: Partial<typeof saved> = {}) => {
    const normalizedMax = normalizeMaxAiRequests(maxRequests.value);
    maxRequests.value = String(normalizedMax);
    const next = {
      ...saved,
      autoFillEnabled: overrides.autoFillEnabled ?? saved.autoFillEnabled ?? true,
      autoFillAiAnswers: overrides.autoFillAiAnswers ?? saved.autoFillAiAnswers ?? true,
      aiEnabled: overrides.aiEnabled ?? saved.aiEnabled,
      aiFirst: true,
      pageAiConsent: overrides.pageAiConsent ?? saved.pageAiConsent === true,
      aiConsentProvider:
        'aiConsentProvider' in overrides ? overrides.aiConsentProvider : saved.aiConsentProvider,
      aiConsentGrantedAt:
        'aiConsentGrantedAt' in overrides ? overrides.aiConsentGrantedAt : saved.aiConsentGrantedAt,
      maxAiRequestsPerApplication: normalizedMax
    };
    saved = next;
    await saveSettings(next);
  };

  const updateDisclosure = (activeProvider?: ProviderId) => {
    const el = $('ai-provider-disclosure');
    if (!el) return;
    const label = providerDisplayName(activeProvider);
    el.textContent = activeProvider
      ? `BYOK only — no built-in free AI service. Detected questions, options, job context, and only relevant retrieved candidate evidence are sent directly from the extension worker to ${label}. Your API key is never exposed to webpages or diagnostics.`
      : 'AI features require your own API key (BYOK only — no built-in free AI service). Detected application questions, options, job context, and only relevant retrieved candidate evidence are sent directly to your selected provider. Your API key is never exposed to webpages or diagnostics.';
    if (consentLabel) {
      consentLabel.textContent = activeProvider
        ? `I agree to send detected questions, options, job context, and relevant candidate evidence to ${label}.`
        : 'I agree to send detected questions, options, job context, and relevant candidate evidence to the selected provider.';
    }
  };

  const updateKnowledgeStatus = async () => {
    if (!knowledgeStatus) return;
    try {
      const [candidate, remembered] = await Promise.all([loadCandidate(), approvedAnswers()]);
      const k = candidate.knowledge;
      const resumeCount = candidate.documents.length;
      const eduCount = k?.education.length || 0;
      const expCount = k?.experience.length || 0;
      const projCount = (k?.projects.length || 0) + candidate.projects.length;
      const skillCount = k?.skills.length || 0;
      const learnedCount = Object.values(remembered).filter((a) => a.memory && a.value.trim()).length;
      const total = eduCount + expCount + projCount + skillCount + learnedCount + resumeCount;
      if (!total) {
        knowledgeStatus.textContent = 'No candidate knowledge indexed yet. Upload a resume or complete your profile to get started.';
      } else {
        const parts: string[] = [];
        if (resumeCount) parts.push(`${resumeCount} resume${resumeCount === 1 ? '' : 's'}`);
        if (expCount) parts.push(`${expCount} experience`);
        if (projCount) parts.push(`${projCount} project${projCount === 1 ? '' : 's'}`);
        if (eduCount) parts.push(`${eduCount} education`);
        if (skillCount) parts.push(`${skillCount} skill${skillCount === 1 ? '' : 's'}`);
        if (learnedCount) parts.push(`${learnedCount} learned answer${learnedCount === 1 ? '' : 's'}`);
        knowledgeStatus.textContent = `Indexed locally & ready: ${parts.join(' · ')}.`;
      }
    } catch {
      knowledgeStatus.textContent = 'Local knowledge status unavailable.';
    }
  };

  await updateKnowledgeStatus();

  function savePreferences() {
    void persist().catch(() => {
      $('status').textContent = 'Could not save settings. Reopen the panel and retry.';
    });
  }
  maxRequests.onchange = savePreferences;
  if (import.meta.env.MODE === 'diagnostics') {
    const devBox = $<HTMLInputElement>('setting-devmode');
    const requestCount = $('request-count');
    const updateDeveloperMode = async () => {
      document.body.classList.toggle('developer-mode', devBox.checked);
      requestCount.hidden = !devBox.checked;
      if (!devBox.checked) return;
      const { applypilotAiMetrics } = await chrome.storage.local.get<{
        applypilotAiMetrics?: Record<string, { calls?: number }>;
      }>('applypilotAiMetrics');
      const count = Object.values(applypilotAiMetrics || {}).reduce((sum, item) => sum + (item.calls || 0), 0);
      requestCount.textContent = count + ' recorded AI requests';
    };
    devBox.checked = saved.developerMode;
    devBox.onchange = () => {
      saved = { ...saved, developerMode: devBox.checked };
      void updateDeveloperMode();
      savePreferences();
    };
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.applypilotAiMetrics) void updateDeveloperMode();
    });
    await updateDeveloperMode();
  }

  const mode = $<HTMLSelectElement>('ai-storage');
  const provider = $<HTMLSelectElement>('ai-provider'),
    key = $<HTMLInputElement>('ai-api-key'),
    model = $<HTMLSelectElement>('ai-model'),
    secret = $<HTMLInputElement>('ai-unlock-secret'),
    connection = $('ai-connection-status');
  let savedProvider: ProviderId | undefined;
  let locked = false;

  const updateConsentUi = (choice?: ProviderId) => {
    const providerMatchesConsent =
      saved.pageAiConsent === true &&
      (!saved.aiConsentProvider || !choice || saved.aiConsentProvider === choice) &&
      savedProvider === choice &&
      !key.value.trim();
    if (providerMatchesConsent && choice) {
      consentWrap.hidden = true;
      consentBox.checked = true;
      consentStatus.hidden = false;
      consentStatus.textContent = `Data sharing approved for ${providerDisplayName(choice)}. Removing the key or changing providers resets consent.`;
    } else {
      consentWrap.hidden = false;
      consentStatus.hidden = true;
      if (saved.pageAiConsent === true && choice && saved.aiConsentProvider === choice) {
        consentBox.checked = true;
      }
    }
  };

  const updateMode = () => {
    const encrypted = mode.value === 'encrypted';
    const hasConfiguredSame = !!savedProvider && provider.value === savedProvider;
    const showMasked = hasConfiguredSame && !replacingKey && !key.value;
    maskedRow.hidden = !showMasked;
    keyField.hidden = showMasked;
    if (showMasked) {
      maskedKey.textContent = `API key saved for ${providerDisplayName(savedProvider)} (••••••••••••)`;
    }
    const unlock = encrypted && locked && provider.value === savedProvider && !key.value;
    $('secret-field').hidden = !encrypted || (!unlock && !key.value && !!savedProvider);
    $('ai-unlock').hidden = !unlock;
    $('ai-save').hidden = unlock;
    if ($('secret-field').hidden) secret.value = '';
    $('storage-hint').textContent = encrypted
      ? 'A local encrypted copy stays on this device. Unlock it once per browser session.'
      : 'The key clears when the browser closes or the extension reloads. Any encrypted copy stays saved.';
    const activeChoice = ['gemini', 'openai', 'openrouter'].includes(provider.value)
      ? (provider.value as ProviderId)
      : undefined;
    updateConsentUi(activeChoice);
  };

  replaceKeyBtn.onclick = () => {
    replacingKey = true;
    updateMode();
    key.focus();
  };
  mode.onchange = updateMode;
  key.oninput = updateMode;
  $('nav-settings').addEventListener('click', () => {
    void updateKnowledgeStatus();
    updateMode();
  });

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
    saved = await loadSettings();
    const current = await aiStatus();
    mode.value = current.hasVault && !current.sessionOnly ? 'encrypted' : 'session';
    savedProvider = current.provider;
    locked = !current.unlocked && !!current.hasVault;
    if (current.configured && !key.value) replacingKey = false;
    connection.dataset.state = current.unlocked ? 'ready' : current.configured ? 'locked' : 'idle';
    $('ai-remove').hidden = !current.configured;
    if (current.configured) {
      if (!models.some((m) => m.id === current.model) && current.model)
        setModels([{ id: current.model, name: current.model }], current.model);
      provider.value = current.provider || '';
      updateDisclosure(current.provider);
      connection.textContent = `Saved: ${providerDisplayName(current.provider)} · ${current.model} · ${current.unlocked ? 'unlocked & ready' : 'locked'}. ${current.sessionOnly ? 'Session only.' : current.unlocked ? 'Encrypted key available this session.' : 'Enter your unlock secret to use AI.'}`;
    } else {
      updateDisclosure(undefined);
      connection.textContent = 'No provider configured. Enter your own API key to enable ApplyZen AI Intelligence (BYOK only).';
    }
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
    for (const field of [key, provider, mode, secret, model, consentBox]) field.disabled = true;
    connection.dataset.state = 'busy';
    connection.textContent = progress;
    feedback.hidden = id === 'ai-validate';
    feedback.textContent = progress;
    try {
      await operation();
      feedback.hidden = true;
    } catch (error) {
      connection.dataset.state = 'error';
      const rawMsg = error instanceof Error ? error.message : 'Unable to update this connection.';
      const safeMsg = redactSecrets(rawMsg, [key.value.trim(), secret.value].filter(Boolean));
      connection.textContent = safeMsg;
      feedback.textContent = safeMsg;
    } finally {
      busy = false;
      for (const b of buttons) b.disabled = false;
      for (const field of [key, provider, mode, secret, model, consentBox]) field.disabled = false;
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
        ? 'Connection accepted. Choose a model and save below.'
        : 'Connection accepted, but no compatible models were listed.';
    });

  $('ai-save').onclick = () =>
    perform('ai-save', 'Saving configuration…', async () => {
      const selected = model.value,
        choice = selectedProvider();
      if (!selected || !models.some((m) => m.id === selected)) throw Error('Choose a listed model first.');
      if (!consentWrap.hidden && !consentBox.checked) {
        throw Error(`Confirm data sharing with ${providerDisplayName(choice)} before saving.`);
      }
      if (!(await hasAccess(providerOrigin(choice))))
        throw Error('Test the connection again to allow provider access.');
      const consentGranted = consentBox.checked || saved.pageAiConsent === true;
      if (key.value.trim()) {
        if (mode.value === 'encrypted' && secret.value.length < 12)
          throw Error('Choose an unlock secret of at least 12 characters.');
        await aiSave(choice, selected, key.value.trim(), secret.value, mode.value === 'session');
        key.value = '';
        secret.value = '';
        replacingKey = false;
        await persist({
          aiEnabled: true,
          aiFirst: true,
          autoFillEnabled: saved.autoFillEnabled ?? true,
          autoFillAiAnswers: saved.autoFillAiAnswers ?? true,
          pageAiConsent: consentGranted,
          aiConsentProvider: consentGranted ? choice : undefined,
          aiConsentGrantedAt: consentGranted ? new Date().toISOString() : undefined
        });
      } else {
        const current = await aiStatus();
        if (!current.configured || !current.unlocked || current.provider !== choice)
          throw Error('Enter a key or unlock the saved key to change models.');
        if (!!current.sessionOnly !== (mode.value === 'session'))
          throw Error('Enter a key to change how it is stored.');
        if (current.model !== selected) {
          await aiChangeModel(selected);
        }
        await persist({
          aiEnabled: true,
          aiFirst: true,
          autoFillEnabled: saved.autoFillEnabled ?? true,
          autoFillAiAnswers: saved.autoFillAiAnswers ?? true,
          pageAiConsent: consentGranted,
          aiConsentProvider: consentGranted ? choice : undefined,
          aiConsentGrantedAt: consentGranted ? new Date().toISOString() : undefined
        });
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
      replacingKey = false;
      consentBox.checked = false;
      setModels([]);
      await persist({
        aiEnabled: false,
        pageAiConsent: false,
        aiConsentProvider: undefined,
        aiConsentGrantedAt: undefined
      });
      await refreshStatus();
    });
  };

  provider.onchange = () => {
    key.value = '';
    secret.value = '';
    replacingKey = provider.value !== savedProvider;
    consentBox.checked = false;
    setModels([]);
    updateMode();
    updateDisclosure(
      ['gemini', 'openai', 'openrouter'].includes(provider.value)
        ? (provider.value as ProviderId)
        : undefined
    );
    connection.dataset.state = 'idle';
    connection.textContent = 'Enter your API key for the selected provider, then test the connection.';
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.applypilotAiSession && !busy && !key.value && !secret.value)
      void refreshStatus();
    if (area === 'local' && (changes.candidate || changes.approvedAnswers)) void updateKnowledgeStatus();
  });
  await refreshStatus();
}
