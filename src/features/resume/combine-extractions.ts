import { mergeKnowledge, type Entry, type Knowledge } from '../profile/candidate-knowledge';

// Both extractors start numbering at zero. Only join a unique named record
// from the SAME document. Never use a coincident row number as evidence.
export function combineExtractions(interpreted: Knowledge, parsed: Knowledge) {
  const result = structuredClone(interpreted);
  const fallback = structuredClone(parsed);
  const norm = (s = '') => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const anchors = {
    education: 'institution', experience: 'company', projects: 'name', achievements: 'title', links: 'url'
  };
  const conflicts: string[] = [];
  for (const section of Object.keys(anchors) as (keyof typeof anchors)[]) {
    if (!result[section].length) continue;
    const anchor = (row: Entry) => {
      const value = row[anchors[section]] || '';
      if (section === 'links') return value.trim();
      return norm(section === 'education' ? value.replace(/\s+(?:19|20)\d{2}$/, '') : value);
    };
    fallback[section] = [];
    for (const path of Object.keys(fallback.provenance))
      if (path.startsWith(section + '.')) delete fallback.provenance[path];
    for (const [i, row] of parsed[section].entries()) {
      const key = anchor(row);
      const matches = result[section].filter(other => key && key === anchor(other));
      const from = section + '.' + i;
      const match = matches.length === 1 && parsed[section].filter(other => anchor(other) === key).length === 1
        ? matches[0] : undefined;
      if (!match || ['role', 'startDate', 'graduationYear', 'repository'].some(part =>
          row[part] && match[part] && norm(row[part]) !== norm(match[part]))) {
        const to = section + '.' + fallback[section].length;
        fallback[section].push(row);
        for (const [path, evidence] of Object.entries(parsed.provenance))
          if (path === from || path.startsWith(from + '.'))
            fallback.provenance[to + path.slice(from.length)] = evidence;
        continue;
      }
      const to = section + '.' + result[section].indexOf(match);
      for (const [part, value] of Object.entries(row)) {
        if (!value.trim() || part === 'notes') continue;
        if (match[part]) {
          if (part !== anchors[section] && norm(match[part]) !== norm(value)) conflicts.push(to + '.' + part);
          continue;
        }
        match[part] = value;
        result.provenance[to + '.' + part] = parsed.provenance[from + '.' + part] ||
          parsed.provenance[from] || { origin: 'resume-extracted', uncertain: true };
      }
    }
  }
  const draft = mergeKnowledge(result, fallback);
  draft.conflicts.push(...conflicts);
  return draft;
}
