import type { ApplicationHistoryEntry } from '../../core/questions/question-model';
import type { WebsiteFacts } from './question-dependencies';
export type SessionMeta = {
  websiteContext?: { identity: string; facts: WebsiteFacts };
  tabId: number;
  resumeChoice?: {id:string; identity:string};
  sessionId: string;
  url: string;
  title?: string;
  company?: string;
  questionCount?: number;
  phase?: string;
  visited?: string[];
  suspended: boolean;
  stopped?: boolean;
  checkSubmission?: boolean;
  updatedAt?: number;
  senderId?: string;
};
export interface ApplicationQuestionRecord {
  id: string;
  text: string;
  status: string;
  deterministicValue?: string;
  aiSuggestion?: string;
  aiApproved?: boolean;
  aiRejected?: boolean;
  userEditedAnswer?: string;
  filledValue?: string;
  fillAccepted?: boolean;
  validationFailure?: string;
}

export interface ApplicationPageRecord {
  id: string;
  url: string;
  visitedAt: string;
  updatedAt: string;
  questions: ApplicationQuestionRecord[];
  aiAttempts: number;
}

export interface ApplicationSessionRecord {
  id: string;
  identity: string;
  title: string;
  company: string;
  role: string;
  startedAt: string;
  updatedAt: string;
  currentPageId: string;
  pages: ApplicationPageRecord[];
  submissionState: 'active' | 'attempted' | 'pending' | 'failed' | 'submitted' | 'unconfirmed' | 'stopped';
  submissionEvidence?: string[];
}

let queue: Promise<void> = Promise.resolve();
function sessionWrite(write: () => Promise<void>) {
  const work = queue.then(async () => { await navigator.locks.request('applyzen-session-write', write); });
  queue = work.catch(() => {});
  return work;
}
export async function waitForApplicationSessionWrites() {
  await queue;
}
export function saveApplicationSession(snapshot: ApplicationSessionRecord): Promise<void> {
  return sessionWrite(async () => {
    const all = await listSessions();
    const previous = all.find((s) => s.id === snapshot.id);
    if (previous?.submissionState === 'submitted') return;
    const pages = previous?.pages || [];
    const current = snapshot.pages[0];
    const old = pages.find((p) => p.id === current.id);
    const merged = {
      ...snapshot,
      identity: previous?.identity || snapshot.identity,
      title: snapshot.title || previous?.title || '',
      company: snapshot.company || previous?.company || '',
      role: snapshot.role || previous?.role || '',
      startedAt: previous?.startedAt || snapshot.startedAt,
      pages: old
        ? pages.map((p) => (p.id === current.id ? { ...current, visitedAt: old.visitedAt } : p))
        : [...pages, current]
    };
    const next = [merged, ...all.filter((s) => s.id !== snapshot.id)].slice(0, 50);
    await chrome.storage.local.set({ applypilotApplicationSessions: next });
  });
}

export function markApplicationSession(
  id: string,
  state: ApplicationSessionRecord['submissionState'],
  evidence: string[]
): Promise<void> {
  return sessionWrite(async () => {
    const all = await listSessions();
    const index = all.findIndex((s) => s.id === id);
    if (index < 0 || all[index].submissionState === 'submitted') return;
    if (state === 'submitted') {
      for (const page of all[index].pages)
        for (const question of page.questions) delete question.validationFailure;
    }
    all[index] = {
      ...all[index],
      submissionState: state,
      submissionEvidence: evidence,
      updatedAt: new Date().toISOString()
    };
    await chrome.storage.local.set({ applypilotApplicationSessions: all });
  });
}

export async function listSessions(): Promise<ApplicationSessionRecord[]> {
  return (
    ((await chrome.storage.local.get('applypilotApplicationSessions'))
      .applypilotApplicationSessions as ApplicationSessionRecord[]) || []
  );
}
export async function listHistory(): Promise<ApplicationHistoryEntry[]> {
  return (
    ((await chrome.storage.local.get('applypilotHistory')).applypilotHistory as ApplicationHistoryEntry[]) || []
  );
}
export async function recordHistory(entry: ApplicationHistoryEntry) {
  return sessionWrite(async () => {
    const prev = await listHistory();
    if (prev.some(h => h.id === entry.id)) return;
    const next = [entry, ...prev.filter(h => !(h.origin === entry.origin && h.title === entry.title &&
      h.referenceNumber && h.referenceNumber === entry.referenceNumber))].slice(0, 100);
    await chrome.storage.local.set({ applypilotHistory: next });
  });
}
