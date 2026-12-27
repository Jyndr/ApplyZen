import { blankKnowledge, type Evidence, type Knowledge } from '../profile/candidate-knowledge';

export function evidenceForSource(evidence?: Evidence, sourceId?: string): Evidence | undefined {
  if (!sourceId || !evidence?.sourceId || evidence.sourceId === sourceId) return evidence;
  const other = evidence.otherSources?.find(entry => entry.sourceId === sourceId);
  return other ? { ...other, origin: evidence.origin } : undefined;
}

export function sourceFilter(k?: Knowledge, sourceId?: string) {
  if (!sourceId || !k) return () => true;
  const excluded = Object.entries(k.provenance)
    .filter(([, e]) => e?.sourceId && !evidenceForSource(e, sourceId))
    .map(([path]) => path);
  return (id: string) =>
    !excluded.some((path) => path === id || path.startsWith(id + '.') || id.startsWith(path + '.'));
}

// Shared manual facts remain visible. Never change the stored profile or let
// removal of an earlier row move a pending review flag to another record.
export function scopedKnowledge(original: Knowledge, sourceId?: string): Knowledge {
  if (!sourceId) return original;
  const foreign = Object.entries(original.provenance).filter(
    ([, e]) => e?.sourceId && !evidenceForSource(e, sourceId)
  );
  if (!foreign.length) return original;
  const k = structuredClone(original);
  const empty = blankKnowledge();
  for (const [path] of foreign) {
    const [section, part] = path.split('.');
    if (section === 'location') {
      if (part && Object.hasOwn(k.location, part)) k.location[part as keyof Knowledge['location']] = '';
      else k.location = empty.location;
    } else if (section === 'preferences') {
      if (part) delete k.preferences[part];
      else k.preferences = {};
    } else if (['name', 'firstName', 'middleName', 'lastName', 'phone', 'whatsapp', 'email'].includes(section))
      k[section as 'name'] = '';
  }
  const keep = sourceFilter(original, sourceId);
  for (const section of ['skills', 'projects', 'education', 'experience', 'achievements', 'links'] as const) {
    const rows = k[section];
    let next = 0;
    for (const path of Object.keys(k.provenance))
      if (path.startsWith(section + '.')) delete k.provenance[path];
    for (let index = 0; index < original[section].length; index++) {
      const path = section + '.' + index;
      if (!keep(path)) {
        rows.splice(next, 1);
        continue;
      }
      for (const [p, e] of Object.entries(original.provenance)) {
        if (p === path || p.startsWith(path + '.'))
          k.provenance[section + '.' + next + p.slice(path.length)] = e;
      }
      next++;
    }
  }
  return k;
}
