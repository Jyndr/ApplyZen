export const DEFAULT_MAX_AI_REQUESTS_PER_APP = 4;
export function normalizeMaxAiRequests(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_MAX_AI_REQUESTS_PER_APP;
  return Math.min(20, Math.max(1, Math.floor(num)));
}
export interface ApplyZenSettings {
  autoFillEnabled: boolean;
  developerMode: boolean;
  aiEnabled: boolean;
  pageAiConsent?: boolean;
  maxAiRequestsPerApplication?: number;
}

export async function loadSettings(): Promise<ApplyZenSettings> {
  const saved = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as
    | Partial<ApplyZenSettings>
    | undefined;
  return {
    ...saved,
    autoFillEnabled: saved?.autoFillEnabled ?? true,
    developerMode: saved?.developerMode ?? false,
    aiEnabled: saved?.aiEnabled ?? false,
    pageAiConsent: saved?.pageAiConsent === true,
    maxAiRequestsPerApplication: normalizeMaxAiRequests(saved?.maxAiRequestsPerApplication)
  };
}
export function saveSettings(settings: ApplyZenSettings) {
  return chrome.storage.local.set({
    applypilotSettings: {
      ...settings,
      maxAiRequestsPerApplication: normalizeMaxAiRequests(settings.maxAiRequestsPerApplication)
    }
  });
}
