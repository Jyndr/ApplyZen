export const DEFAULT_MAX_AI_REQUESTS_PER_APP = 10;
export function normalizeMaxAiRequests(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_MAX_AI_REQUESTS_PER_APP;
  return Math.min(100, Math.max(1, Math.floor(num)));
}
export interface ApplyZenSettings {
  autoFillEnabled: boolean;
  /** Automatically write validated answers to eligible empty website fields. */
  autoFillAiAnswers?: boolean;
  developerMode: boolean;
  aiEnabled: boolean;
  /** Use the hybrid page planner for unresolved questions after local resolution. */
  aiFirst?: boolean;
  pageAiConsent?: boolean;
  aiConsentProvider?: 'gemini' | 'openai' | 'openrouter';
  aiConsentGrantedAt?: string;
  maxAiRequestsPerApplication?: number;
}

export async function loadSettings(): Promise<ApplyZenSettings> {
  const saved = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as
    | Partial<ApplyZenSettings>
    | undefined;
  return {
    ...saved,
    autoFillEnabled: saved?.autoFillEnabled ?? true,
    autoFillAiAnswers: saved?.autoFillAiAnswers ?? true,
    developerMode: saved?.developerMode ?? false,
    aiEnabled: saved?.aiEnabled ?? false,
    aiFirst: saved?.aiFirst ?? true,
    pageAiConsent: saved?.pageAiConsent === true,
    maxAiRequestsPerApplication: normalizeMaxAiRequests(saved?.maxAiRequestsPerApplication)
  };
}
export function saveSettings(settings: ApplyZenSettings) {
  return chrome.storage.local.set({
    applypilotSettings: {
      ...settings,
      autoFillAiAnswers: settings.autoFillAiAnswers ?? true,
      aiFirst: settings.aiFirst ?? true,
      maxAiRequestsPerApplication: normalizeMaxAiRequests(settings.maxAiRequestsPerApplication)
    }
  });
}
