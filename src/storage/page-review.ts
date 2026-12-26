import type { AiRequest, AiResult } from '../ai/answer-assistance';
const retainedPages = 20;
export type PageReview = {
  attempts: number;
  requestedRows?: Array<[string, string]>;
  revision?: string;
  bootstrappedResumeHash?: string;
  usage?: { inputTokens: number; outputTokens: number; latencyMs: number };
  fields: string[];
  suggestions: Array<{ key: string; request: AiRequest; result: AiResult; session: string }>;
  failure: string;
  drafts: Array<[string, string]>;
  reviewDrafts: Array<[string, string]>;
  rejected: string[];
  approved: string[];
  automatic?: string[];
  updatedAt?: number;
  senderId?: string;
};
export async function readAiLedger() {
  return ((await chrome.storage.session.get('applypilotAiPageLedger')).applypilotAiPageLedger || {}) as Record<
    string,
    PageReview
  >;
}

// Called only for the same session, resume and ordered question signature. A site can
// recreate every control while the panel is still restoring the previous review.
export function mergePageReview(previous: PageReview | undefined, incoming: PageReview): PageReview {
  const next = { ...incoming, updatedAt: incoming.updatedAt ?? Date.now() };
  if (!previous) return next;
  const [older, newer] = next.updatedAt < (previous.updatedAt ?? 0) ? [next, previous] : [previous, next];
  const merged = { ...newer, attempts: Math.max(newer.attempts, older.attempts) };
  if (older.revision !== newer.revision) return merged;
  merged.usage ??= older.usage;
  merged.bootstrappedResumeHash ??= older.bootstrappedResumeHash;
  if (newer.suggestions.length || !older.suggestions.length || newer.fields.length !== older.fields.length)
    return merged;

  const remap = (key: string) => newer.fields[older.fields.indexOf(key)];
  merged.suggestions = older.suggestions.flatMap(s => {
    const key = remap(s.key);
    return key ? [{ ...s, key }] : [];
  });
  if (!newer.requestedRows?.length && !newer.failure && !newer.approved.length && !newer.rejected.length) {
    const pairs = (rows: Array<[string, string]> = []): Array<[string, string]> =>
      rows.flatMap(([id, value]) => remap(id) ? [[remap(id), value]] : []);
    merged.requestedRows = pairs(older.requestedRows);
    if (!newer.reviewDrafts.length) merged.reviewDrafts = pairs(older.reviewDrafts);
    merged.automatic = older.automatic?.map(remap).filter(Boolean);
    merged.approved = older.approved.map(remap).filter(Boolean);
    merged.rejected = older.rejected.map(remap).filter(Boolean);
  }
  return merged;
}

export function writeAiLedger(key: string, record: PageReview) {
  return navigator.locks.request('applypilot-ledger', async () => {
    const ledger = await readAiLedger();
    const prev = ledger[key];
    // Never overwrite a populated page entry with a transient empty extraction snapshot.
    if (prev?.fields.length && !record.fields.length) return;
    ledger[key] = mergePageReview(prev, record);
    for (const old of Object.keys(ledger).slice(0, -retainedPages)) delete ledger[old];
    await chrome.storage.session.set({ applypilotAiPageLedger: ledger });
  });
}
