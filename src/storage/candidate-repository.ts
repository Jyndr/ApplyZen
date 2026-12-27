import { reconcileReview } from '../features/profile/claim-review';
import { knowledgeSchema, normalizeKnowledge } from '../features/profile/candidate-knowledge';
import { emptyState, type State } from '../features/profile/candidate-model';
import { canonicalSkill, unique } from '../features/profile/skill-catalog';
export async function load(): Promise<State> {
  const raw = (await chrome.storage.local.get('candidate')).candidate as Partial<State> | undefined;
  if (raw === undefined) return emptyState();
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    (raw.knowledge &&
      !knowledgeSchema.pick({ provenance: true, preferences: true }).partial().safeParse(raw.knowledge)
        .success) ||
    (raw.documents &&
      (!Array.isArray(raw.documents) ||
        raw.documents.some((d) => !d || typeof d.id !== 'string' || typeof d.name !== 'string'))) ||
    (raw.projects &&
      (!Array.isArray(raw.projects) || raw.projects.some((p) => !p?.report || typeof p.report !== 'object')))
  )
    throw Error('Stored profile is malformed. Check browser storage before retrying.');
  const fallback = emptyState();
  const state: State = {
    version: 1,
    updatedAt: raw.updatedAt,
    onboardingStarted: !!raw.onboardingStarted,
    additionalNotes: typeof raw.additionalNotes === 'string' ? raw.additionalNotes : '',
    profile: { ...fallback.profile, ...(raw.profile || {}) },
    evidence: raw.evidence && typeof raw.evidence === 'object' ? raw.evidence : {},
    documents: Array.isArray(raw.documents) ? raw.documents : [],
    projects: Array.isArray(raw.projects) ? raw.projects : [],
    knowledge: raw.knowledge ? normalizeKnowledge(raw.knowledge) : undefined
  };
  if (!state.knowledge) {
    const k = normalizeKnowledge();
    k.name = state.profile.name;
    k.email = state.profile.email;
    k.phone = state.profile.phone;
    k.skills = unique(state.profile.skills.split(/[,;\n]/).map(canonicalSkill));
    for (const key of ['location', 'education', 'experience', 'preferences'] as const)
      if (state.profile[key]) k.legacy[key] = state.profile[key];
    for (const f of ['name', 'email', 'phone'] as const)
      if (k[f]) {
        const old = state.evidence[f];
        k.provenance[f] =
          old && old !== 'User entered / reviewed'
            ? { origin: 'resume-extracted', sourceId: old }
            : { origin: 'user-provided' };
      }
    state.knowledge = k;
  }
  const k = state.knowledge;
  for (const key of ['name', 'email', 'phone'] as const) {
    const old = state.evidence[key];
    if (!k[key] && state.profile[key] && old === 'User entered / reviewed' && !k.provenance[key]) {
      k[key] = state.profile[key];
      k.provenance[key] = { origin: 'user-reviewed' };
    }
  }
  reconcileReview(k);
  return state;
}
export async function save(state: State) {
  await navigator.locks.request('applyzen-candidate-write', async () => {
    const current = (await chrome.storage.local.get('candidate')).candidate as State | undefined;
    if (current?.updatedAt !== state.updatedAt) {
      const error = Error('Profile changed in another view. Reopen the latest profile before saving your edits.');
      error.name = 'StaleProfileError';
      throw error;
    }
    const updatedAt = new Date(Math.max(Date.now(), (Date.parse(state.updatedAt || '') || 0) + 1)).toISOString();
    await chrome.storage.local.set({ candidate: { ...state, updatedAt } });
    const persisted = (await chrome.storage.local.get('candidate')).candidate as State | undefined;
    if (persisted?.updatedAt !== updatedAt) throw Error('Could not verify the saved profile.');
    state.updatedAt = updatedAt;
  });
}
export async function storageBytes() {
  try {
    return await chrome.storage.local.getBytesInUse(null);
  } catch {
    return null;
  }
}
export async function clear() {
  await chrome.storage.local.clear();
}
