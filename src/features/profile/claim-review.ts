import type { Evidence, Knowledge } from './candidate-knowledge';

export function pending(e?: Evidence) {
  return e?.origin === 'resume-extracted' || e?.origin === 'ai-generated';
}

function valueAt(profile: Knowledge, path: string): unknown {
  return path.split('.').reduce((node: unknown, key) =>
    node && typeof node === 'object' && Object.hasOwn(node, key)
      ? (node as Record<string, unknown>)[key] : undefined, profile);
}

function children(node: unknown) {
  return node && typeof node === 'object'
    ? Object.keys(node).filter(key => {
        const value = (node as Record<string, unknown>)[key];
        return typeof value === 'string' ? !!value.trim() : !!value;
      })
    : [];
}

function approve(e: Evidence) {
  if (pending(e)) e.origin = e.origin === 'ai-generated' ? 'ai-generated-and-user-approved' : 'user-reviewed';
}

// Old imports may have a row citation, field citations, or both. A row is
// confirmed only if *every populated part* has independent approval.
export function reconcileReview(k: Knowledge, selected: readonly string[] = []) {
  const refs = k.provenance;
  // Parser evidence can be shared by siblings before the storage round trip.
  for (const [path, e] of Object.entries(refs)) refs[path] = { ...e };
  const groups: string[] = [];
  function expand(path: string, e: Evidence) {
    const value = valueAt(k, path);
    const parts = children(value);
    if (!parts.length) return;
    groups.push(path);
    for (const key of parts) {
      const child = path + '.' + key;
      if (refs[child]) continue;
      refs[child] = { ...e };
      expand(child, refs[child]);
    }
  }
  for (const [path, e] of Object.entries(refs)) if (pending(e)) expand(path, e);
  for (const path of selected) {
    const value = valueAt(k, path);
    if (refs[path] && typeof value === 'string' && value.trim()) approve(refs[path]);
  }
  for (const path of groups.sort((a,b) => b.length - a.length)) {
    if (children(valueAt(k, path)).every(key => !pending(refs[path + '.' + key]))) approve(refs[path]);
  }
  return k;
}

export function pendingClaims(k: Knowledge) {
  return Object.entries(k.provenance).flatMap(([path, evidence]) => {
    const value = valueAt(k, path);
    return pending(evidence) && typeof value === 'string' && value.trim() ? [{path, value, evidence}] : [];
  });
}

// A single review covers supported, visible values. Keep unresolved imports
// pending until the candidate supplies an actual value in the profile.
export function canLearnClaim({ value, evidence }: ReturnType<typeof pendingClaims>[number]) {
  const legacyParser = evidence.origin === 'resume-extracted' && !evidence.method && !!evidence.sourceId;
  if (evidence.uncertain || evidence.confidence === 'low' || (!evidence.excerpt?.trim() && !legacyParser) ||
      /^(?:unknown|unresolved|not (?:known|provided|specified|available|found|stated)|n\/?a|none specified|tbd|[-–—?]+)$/i.test(value.trim())) return false;
  if (evidence.origin === 'ai-generated' || evidence.explicit === false) {
    const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
    return normalize(evidence.excerpt || '').includes(normalize(value));
  }
  return true;
}
