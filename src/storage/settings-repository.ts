export interface ApplyPilotSettings {
  autoFillEnabled: boolean;
  developerMode: boolean;
  aiEnabled: boolean;
  pageAiConsent?: boolean;
}

export async function loadSettings(): Promise<ApplyPilotSettings> {
  const saved = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as
    | Partial<ApplyPilotSettings>
    | undefined;
  return {
    ...saved,
    autoFillEnabled: saved?.autoFillEnabled ?? true,
    developerMode: saved?.developerMode ?? false,
    aiEnabled: saved?.aiEnabled ?? false,
    pageAiConsent: saved?.pageAiConsent === true
  };
}
export function saveSettings(settings: ApplyPilotSettings) {
  return chrome.storage.local.set({ applypilotSettings: settings });
}
