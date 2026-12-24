// Chrome match patterns apply to a scheme and host across ports.
export function originPattern(url?: string) {
  if (!url) return;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === 'https:' || protocol === 'http:') return protocol + '//' + hostname + '/*';
  } catch {
    return undefined;
  }
}

export function hasAccess(origin: string) {
  return chrome.permissions.contains({ origins: [origin] });
}

export async function requestAccess(origin: string) {
  if (originPattern(origin) !== origin || origin.slice(0, -1).includes('*'))
    throw Error('Choose a specific site first.');
  if (await hasAccess(origin)) return true;
  await chrome.permissions.request({ origins: [origin] });
  return hasAccess(origin);
}
