import { providerOrigin } from '../ai/client';
import type { ProviderId } from '../ai/types';
import { hasAccess, originPattern, requestAccess } from '../features/permissions/browser-access';
import type { mountScanner } from './application/application-controller';
import { $ } from './elements';

export function mountAccessSettings(scanner: ReturnType<typeof mountScanner>) {
  const request = $<HTMLButtonElement>('site-request');
  const provider = $<HTMLSelectElement>('ai-provider');
  const hint = $('access-hint');
  let revision = 0;
  async function refresh() {
    const version = ++revision;
    request.hidden = true;
    if ($('settings-section').hidden) return;
    const site = scanner.getSiteAccess();
    const choice = provider.value as ProviderId | '';
    try {
      const tab = site.tabId !== undefined ? await chrome.tabs.get(site.tabId).catch(() => undefined) : undefined;
      const origin = originPattern(tab?.url) ?? (tab ? site.blocked || site.origin : undefined);
      const [granted, network] = await Promise.all([
        origin && hasAccess(origin),
        choice && hasAccess(providerOrigin(choice))
      ]);
      if (version !== revision) return;
      const temporary = site.active && origin === site.origin && !!tab?.url;
      $('site-name').textContent = origin?.slice(0, -2) || 'Application tab';
      $('site-access').textContent = granted
        ? 'Granted'
        : temporary
          ? 'Temporary'
          : origin
            ? 'Not granted'
            : 'Use toolbar';
      request.hidden = !origin || !!granted || temporary || origin !== site.blocked;
      $('provider-row').hidden = !choice;
      $('provider-access').textContent = network ? 'Granted' : 'Not granted';
      hint.textContent =
        choice && !network
          ? 'Test the connection to authorize only the selected provider.'
          : 'Manage site access in the browser’s extension settings.';
    } catch {
      if (version === revision) {
        $('site-access').textContent = 'Unavailable';
        $('provider-access').textContent = 'Unavailable';
        hint.textContent = 'Unable to check permissions. Reopen Settings.';
      }
    }
  }
  request.onclick = async () => {
    const { blocked } = scanner.getSiteAccess();
    if (!blocked) return;
    request.disabled = true;
    try {
      await requestAccess(blocked);
      await refresh();
    } catch {
      hint.textContent = 'Site access was not granted. Use the toolbar to try again.';
    } finally {
      request.disabled = false;
    }
  };
  chrome.permissions.onAdded.addListener(refresh);
  chrome.permissions.onRemoved.addListener(refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  provider.addEventListener('change', refresh);
  return refresh;
}
