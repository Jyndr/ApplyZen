import type { AiUsage } from '../ai/types';

export type ProviderUsage = {
  posts: number; retries: number; corrections: number; failed: number; unknownUsage: number;
  inputTokens: number; outputTokens: number; latencyMs: number;
  retrievalMs: number; retrievals: number; manualRetries: number;
  pages?: Record<string, { local: number; reused: number }>;
  extractionHits: number; answerHits: number; updatedAt: number;
};

const key = 'applyzenProviderUsage';
let writes = Promise.resolve();

/** Only opaque scope IDs and counters cross the storage boundary. */
export async function recordUsage(scope: string, delta: Partial<Omit<ProviderUsage, 'updatedAt' | 'pages'>>,
  page?: { id: string; local: number; reused: number }) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
  const id = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
  const write = async () => {
    const all = (await chrome.storage.local.get(key))[key] as Record<string, ProviderUsage> || {};
    const row: ProviderUsage = all[id] || { posts: 0, retries: 0, corrections: 0, failed: 0, unknownUsage: 0,
      inputTokens: 0, outputTokens: 0, latencyMs: 0, retrievalMs: 0, retrievals: 0, manualRetries: 0, extractionHits: 0, answerHits: 0, updatedAt: 0 };
    for (const field of Object.keys(delta) as Array<keyof typeof delta>) row[field] = (row[field] || 0) + (delta[field] || 0);
    if (page) {
      row.pages ??= {};
      const before = row.pages[page.id];
      row.pages[page.id] = {
        local: Math.max(before?.local || 0, page.local),
        reused: Math.max(before?.reused || 0, page.reused)
      };
    }
    row.updatedAt = Date.now();
    all[id] = row;
    for (const [old] of Object.entries(all).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(200)) delete all[old];
    await chrome.storage.local.set({ [key]: all });
  };
  const work = writes.then(async () => {
    if (globalThis.navigator?.locks) await navigator.locks.request(key, write);
    else await write();
  });
  // Telemetry is best-effort, including in browsers with exhausted local storage.
  writes = work.catch(() => {});
  await writes;
}

export function usageDelta(usage: AiUsage, unavailable?: boolean) {
  return { ...usage, unknownUsage: unavailable ? 1 : 0 };
}

export async function readUsageSummary() {
  const rows = Object.values((await chrome.storage.local.get(key))[key] || {}) as ProviderUsage[];
  const sum = (read: (row: ProviderUsage) => number) => rows.reduce((n, row) => n + (read(row) || 0), 0);
  const pages = rows.flatMap(row => Object.values(row.pages || {}));
  const posts = sum(row => row.posts);
  return [
    posts + ' requests',
    sum(row => row.failed) + ' failures',
    sum(row => row.retries + row.corrections + (row.manualRetries || 0)) + ' retries and corrections',
    sum(row => row.inputTokens) + ' input tokens',
    sum(row => row.outputTokens) + ' output tokens',
    sum(row => row.unknownUsage) + ' responses without usage',
    Math.round(sum(row => row.latencyMs)) + ' ms total provider time',
    Math.round(sum(row => row.retrievalMs)) + ' ms retrieval across ' + sum(row => row.retrievals) + ' batches',
    sum(row => row.extractionHits) + ' resume cache hits',
    sum(row => row.answerHits) + ' answer cache hits',
    pages.reduce((n, page) => n + page.local, 0) + ' local answers',
    pages.reduce((n, page) => n + page.reused, 0) + ' approved answers reused'
  ].join(' · ');
}
