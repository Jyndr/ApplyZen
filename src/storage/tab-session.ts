import type { SessionMeta } from '../features/application/application-session';

export const tabKey = (id: number) => 'applypilotTab:' + id;
export async function readTabSession(id: number) {
  const key = tabKey(id);
  const data = await chrome.storage.session.get([key, 'applypilotSessionMeta']);
  const meta = (data[key] || data.applypilotSessionMeta) as SessionMeta | undefined;
  return meta?.tabId === id ? meta : undefined;
}
export function saveTabSession(meta: SessionMeta) {
  // Mirror the most recent activation for older views. Tab-specific reads
  // and navigation updates never depend on this global pointer.
  return chrome.storage.session.set({ [tabKey(meta.tabId)]: meta, applypilotSessionMeta: meta });
}
export async function clearTabSession(id?: number) {
  if (typeof chrome === 'undefined' || !chrome.storage?.session || id === undefined) return;
  const key = tabKey(id);
  const data = await chrome.storage.session.get([key, 'applypilotSessionMeta']);
  const removes: string[] = [key];
  const globalMeta = data.applypilotSessionMeta as SessionMeta | undefined;
  if (globalMeta?.tabId === id) removes.push('applypilotSessionMeta');
  await chrome.storage.session.remove(removes);
}
