import type { AiRequest, AiResult } from '../ai/answer-assistance';
const retainedPages = 20;
export type PageReview = {
  attempts: number;
  revision?: string;
  usage?: { inputTokens: number; outputTokens: number; latencyMs: number };
  fields: string[];
  suggestions: Array<{ key: string; request: AiRequest; result: AiResult; session: string }>;
  failure: string;
  drafts: Array<[string, string]>;
  reviewDrafts: Array<[string, string]>;
  rejected: string[];
  approved: string[];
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
    if ((ledger[key]?.attempts || 0) > record.attempts) return;
    ledger[key] = record;
    for (const old of Object.keys(ledger).slice(0, -retainedPages)) delete ledger[old];
    await chrome.storage.session.set({ applypilotAiPageLedger: ledger });
  });
}
