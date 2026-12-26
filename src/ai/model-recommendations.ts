import type { AiModel, ProviderId } from './types';

export const providerGuide = {
  gemini: {
    keys: 'https://aistudio.google.com/apikey',
    hint: 'Sign in with Google. Free tier is available with usage limits (free-tier requests may be used to improve Google products). Paid billing unlocks higher limits.'
  },
  openai: {
    keys: 'https://platform.openai.com/api-keys',
    hint: 'No ongoing free API tier. API billing is separate from ChatGPT (free ChatGPT access does not include free API usage). New accounts may receive limited trial credits.'
  },
  openrouter: {
    keys: 'https://openrouter.ai/settings/keys',
    hint: 'Sign in to OpenRouter. Free models have usage limits (typically 20 req/min, 50 req/day without credits) and availability varies. Paid models require credits.'
  }
};

const isDeprecatedGemini = (id: string) => /^gemini-(?:1\.|2\.[05](?:-|$))/i.test(id);
const isFreeOpenRouter = (m: AiModel) =>
  m.id === 'openrouter/free' ||
  (m.promptPrice === 0 && m.outputPrice === 0) ||
  /:free$/i.test(m.id);

export function modelTierLabel(provider: ProviderId, model: AiModel): string {
  if (provider === 'gemini') {
    if (isDeprecatedGemini(model.id)) return 'Deprecated by provider';
    if (/^gemini-3\.5-flash-lite$/i.test(model.id)) return 'Free tier · usage limits apply';
    if (/^gemini-[3-9]\d*(?:\.\d+)?-flash(?:-lite)?$/i.test(model.id))
      return 'Free tier & paid · usage limits apply';
    if (/^gemini-[3-9]\d*(?:\.\d+)?-pro$/i.test(model.id)) return 'Paid or limited quota · optional upgrade';
    return 'Check account pricing';
  }
  if (provider === 'openai') {
    if (/nano$/i.test(model.id)) return 'Paid API · economical';
    if (/mini$/i.test(model.id)) return 'Paid API · balanced';
    return 'Paid API';
  }
  if (isFreeOpenRouter(model)) return 'Free tier · usage limits apply';
  if (model.promptPrice !== undefined && model.outputPrice !== undefined && model.promptPrice + model.outputPrice > 0)
    return 'Paid · optional upgrade';
  return 'Check provider pricing';
}

export function modelChoices(provider: ProviderId, models: AiModel[]) {
  const choices: Array<{ model: AiModel; label: string }> = [];
  function pick(test: (m: AiModel) => boolean, label: string) {
    const model = pool.find(test);
    if (model && !choices.some((c) => c.model.id === model.id)) choices.push({ model, label });
  }
  // Only shortlist IDs returned for this key. The worker tests structured output before saving.
  let pool = [...models].sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true }));
  if (provider === 'gemini') {
    pool = pool.filter((m) => !isDeprecatedGemini(m.id));
    pick((m) => m.id === 'gemini-3.5-flash-lite', 'Free tier · usage limits apply');
    pick((m) => /^gemini-[3-9]\d*(?:\.\d+)?-flash-lite$/.test(m.id), 'Free tier · usage limits apply');
    pick((m) => /^gemini-[3-9]\d*(?:\.\d+)?-flash$/.test(m.id), 'Free tier & paid · usage limits apply');
    pick((m) => /^gemini-[3-9]\d*(?:\.\d+)?-pro$/.test(m.id), 'Paid or limited quota · optional upgrade');
  } else if (provider === 'openai') {
    pick((m) => /^gpt-[\d.]+-nano$/.test(m.id), 'Paid API · economical (no free tier)');
    pick((m) => /^gpt-[\d.]+-mini$/.test(m.id), 'Paid API · balanced (no free tier)');
    pick((m) => /^gpt-[\d.]+$/.test(m.id), 'Paid API · advanced reasoning');
  } else {
    const router = pool.find((m) => m.id === 'openrouter/free');
    const suitable = pool.filter(
      (m) =>
        m.id === 'openrouter/free' ||
        ((m.contextLength ?? 0) >= 32000 &&
          ((m.promptPrice !== undefined && m.outputPrice !== undefined) || /:free$/i.test(m.id)))
    );
    pool = suitable.sort(
      (a, b) => (a.promptPrice ?? Infinity) + (a.outputPrice ?? Infinity) - ((b.promptPrice ?? Infinity) + (b.outputPrice ?? Infinity))
    );
    if (router) choices.push({ model: router, label: 'Free tier · auto-routes free models · usage limits apply' });
    pick((m) => isFreeOpenRouter(m), 'Free tier · usage limits apply');
    pick(
      (m) =>
        m.promptPrice !== undefined &&
        m.outputPrice !== undefined &&
        m.promptPrice + m.outputPrice > 0,
      'Paid · optional upgrade'
    );
  }
  return choices;
}

export function connectionMessage(message: string) {
  if (/billing|402|insufficient.quota/i.test(message)) return 'Check your provider’s billing setup and remaining credits.';
  if (/rate limit|quota|429/i.test(message)) return 'You have reached your provider’s usage limit. Try again later.';
  if (/401|403|rejected the API key/i.test(message)) return 'Your provider rejected this API key. Check the key and its permissions.';
  if (/404|structured output|rejected the selected model/i.test(message)) return 'This model is unavailable or does not support the required answer format. Choose another model.';
  if (/50[0234]|failed to fetch|network error/i.test(message)) return 'Unable to connect. Please try again.';
  return message.replace(/unlock secret/gi, 'protection password');
}
