export function matchCallingCodeOption(
  options: string[] | undefined,
  callingCode: string,
  country: string
): string | undefined {
  if (!options?.length || !callingCode) return undefined;
  const digits = callingCode.slice(1);
  const re = new RegExp(`(?:^|[^0-9])\\+${digits}(?![0-9])`);
  const matches = options.filter((o) => re.test(o));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1 && country.trim()) {
    const cNorm = normalizeOption(country);
    const narrowed = matches.filter((o) => normalizeOption(o).includes(cNorm));
    if (narrowed.length === 1) return narrowed[0];
  }
  return undefined;
}

function normalizeOption(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const SEMANTIC_EQUIVALENTS: string[][] = [
  ['yes', 'true', 'y'],
  ['no', 'false', 'n'],
  ['bs', 'b s', 'bsc', 'b sc', 'bachelor of science'],
  ['ms', 'm s', 'msc', 'm sc', 'master of science'],
  ['btech', 'b tech', 'be', 'b e', 'bachelor of technology', 'bachelor of engineering'],
  ['mtech', 'm tech', 'me', 'm e', 'master of technology', 'master of engineering'],
  ['ba', 'b a', 'bachelor of arts'],
  ['ma', 'm a', 'master of arts'],
  ['phd', 'ph d', 'doctorate', 'doctor of philosophy'],
  ['remote', 'work from home', 'wfh', 'fully remote', 'remote work'],
  ['onsite', 'on site', 'in office', 'in person', 'work from office', 'wfo'],
  ['immediate', 'immediately', 'asap', 'right away', 'available immediately'],
  ['full time', 'fulltime'],
  ['part time', 'parttime'],
  ['react', 'reactjs', 'react.js'],
  ['node.js', 'nodejs', 'node js'],
  ['postgresql', 'postgres']
];

const OTHER_OPTION_RE = /^other(?:\s*[:(\-].*|\s+please\s+specify)?$/i;

function equivalentGroup(norm: string): string[] | undefined {
  return SEMANTIC_EQUIVALENTS.find((g) => g.includes(norm));
}

// For generated selections, preserve meaningful punctuation (C, C#, C++, ranges)
// and never reorder words, strip suffixes or fall back to Other.
export function choiceKey(value: string): string {
  const key = value.trim().toLowerCase().replace(/\s+/g, ' ');
  const group = equivalentGroup(key.replace(/[-‑–]/g, ' '));
  return group?.[0] ?? key;
}

export function matchChoice(options: string[], candidate: string): string | undefined {
  const exact = options.filter((o) => o === candidate);
  if (exact.length === 1) return exact[0];
  const normalized = options.filter(
    (o) => o.trim().toLowerCase().replace(/\s+/g, ' ') === candidate.trim().toLowerCase().replace(/\s+/g, ' ')
  );
  if (normalized.length === 1) return normalized[0];
  const key = choiceKey(candidate);
  const matches = options.filter((o) => key && choiceKey(o) === key);
  return matches.length === 1 ? matches[0] : undefined;
}

function stripTechSuffix(norm: string): string {
  return norm.replace(/\s+(?:js|ts)$/, '').trim();
}

/**
 * 5-level deterministic option matcher:
 * 1. Exact string match
 * 2. Normalized exact match
 * 3. Unambiguous semantic / equivalent-format match
 * (Levels 4 "Other" and 5 unresolved are handled by matchOptionWithOther / undefined return.)
 */
export function matchOption(options: string[] | undefined, candidates: string[]): string | undefined {
  if (!options?.length) return undefined;
  const cleaned = candidates.map((c) => c.trim()).filter(Boolean);
  const nonOther = options.filter((o) => !OTHER_OPTION_RE.test(o.trim()));

  // Level 1: Exact match
  for (const candidate of cleaned) {
    const exact = nonOther.find((o) => o.trim() === candidate);
    if (exact) return exact;
  }

  // Level 2: Normalized exact match
  for (const candidate of cleaned) {
    const norm = normalizeOption(candidate);
    if (!norm) continue;
    const matches = nonOther.filter((o) => normalizeOption(o) === norm);
    if (matches.length === 1) return matches[0];
  }

  // Level 3: Unambiguous semantic / equivalent-format match
  for (const candidate of cleaned) {
    const norm = normalizeOption(candidate);
    if (!norm) continue;
    const group = equivalentGroup(norm);
    if (group) {
      const semMatches = nonOther.filter((o) => group.includes(normalizeOption(o)));
      if (semMatches.length === 1) return semMatches[0];
    }
    const base = stripTechSuffix(norm);
    if (base) {
      const baseMatches = nonOther.filter((o) => {
        const oNorm = normalizeOption(o);
        const oBase = stripTechSuffix(oNorm);
        return oBase === base && (base !== norm || oBase !== oNorm);
      });
      if (baseMatches.length === 1) return baseMatches[0];
    }
    const sorted = norm.split(' ').sort().join(' ');
    if (sorted.includes(' ')) {
      const wsMatches = nonOther.filter((o) => normalizeOption(o).split(' ').sort().join(' ') === sorted);
      if (wsMatches.length === 1) return wsMatches[0];
    }
  }

  return undefined;
}

/** Match using priority 1-3, falling back to an unambiguous "Other" option ONLY when no valid option exists. */
export function matchOptionWithOther(
  options: string[] | undefined,
  candidates: string[]
): { option: string; otherText?: string } | undefined {
  if (!options?.length) return undefined;
  const direct = matchOption(options, candidates);
  if (direct) return { option: direct };
  const primary = candidates.map((c) => c.trim()).find(Boolean);
  if (!primary) return undefined;
  const others = options.filter((o) => OTHER_OPTION_RE.test(o.trim()));
  if (others.length === 1) {
    return { option: others[0], otherText: primary };
  }
  return undefined;
}
