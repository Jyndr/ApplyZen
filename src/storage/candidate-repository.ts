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
            ? { origin: 'user-reviewed', sourceId: old }
            : { origin: 'user-provided' };
      }
    state.knowledge = k;
  }
  return state;
}
export async function save(state: State) {
  await chrome.storage.local.set({ candidate: { ...state, updatedAt: new Date().toISOString() } });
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
