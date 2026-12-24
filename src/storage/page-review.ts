import type { AiRequest, AiResult } from '../ai/answer-assistance';
const retainedPages = 20;
export type PageReview = {
  attempts: number;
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
  updatedAt?: number;
  senderId?: string;
};
export async function readAiLedger() {
  return ((await chrome.storage.session.get('applypilotAiPageLedger')).applypilotAiPageLedger || {}) as Record<
    string,
    PageReview
  >;
}

export function writeAiLedger(key: string, record: PageReview) {
  return navigator.locks.request('applypilot-ledger', async () => {
    const ledger = await readAiLedger();
    const prev = ledger[key];
    // Never overwrite a populated page entry with a transient empty extraction snapshot.
    if (prev?.fields.length && !record.fields.length) return;
    const stamp = record.updatedAt ?? Date.now();
    const prevStamp = prev?.updatedAt ?? 0;
    const attempts = Math.max(prev?.attempts || 0, record.attempts || 0);
    const sameRevision = prev?.revision === record.revision;
    // Merge monotonically so a lagging sibling view never drops attempts or clobbers newer edits.
    const merged: PageReview =
      prev && stamp < prevStamp
        ? {
            ...prev,
            attempts,
            suggestions: prev.suggestions.length ? prev.suggestions : record.suggestions,
            usage: prev.usage || record.usage
          }
        : {
            ...record,
            attempts,
            updatedAt: Math.max(stamp, prevStamp),
            bootstrappedResumeHash: record.bootstrappedResumeHash || prev?.bootstrappedResumeHash,
            suggestions:
              record.suggestions.length || !sameRevision ? record.suggestions : prev?.suggestions || [],
            usage: record.usage || (sameRevision ? prev?.usage : undefined)
          };
    ledger[key] = merged;
    for (const old of Object.keys(ledger).slice(0, -retainedPages)) delete ledger[old];
    await chrome.storage.session.set({ applypilotAiPageLedger: ledger });
  });
}
