import { cosineSimilarity, embedText } from '../rag/local-embeddings';

const COUNTRY_EQUIVALENTS: string[][] = [
  ['us', 'usa', 'u s', 'u s a', 'united states', 'united states of america'],
  ['uk', 'u k', 'gb', 'great britain', 'united kingdom'],
  ['uae', 'u a e', 'united arab emirates'],
  ['in', 'ind', 'india', 'republic of india'],
  ['ca', 'can', 'canada'],
  ['au', 'aus', 'australia'],
  ['de', 'deu', 'germany', 'deutschland'],
  ['fr', 'fra', 'france'],
  ['sg', 'sgp', 'singapore'],
  ['nl', 'nld', 'netherlands', 'the netherlands'],
  ['kr', 'kor', 'south korea', 'republic of korea', 'korea republic of'],
  ['nz', 'nzl', 'new zealand'],
  ['jp', 'jpn', 'japan'],
  ['cn', 'chn', 'china'],
  ['ie', 'irl', 'ireland'],
  ['ch', 'che', 'switzerland'],
  ['se', 'swe', 'sweden'],
  ['no', 'nor', 'norway'],
  ['dk', 'dnk', 'denmark'],
  ['es', 'esp', 'spain'],
  ['it', 'ita', 'italy'],
  ['br', 'bra', 'brazil'],
  ['mx', 'mex', 'mexico'],
  ['tr', 'tur', 'turkey', 'turkiye']
];

export function matchCountryOption(
  options: string[] | undefined,
  country: string
): string | undefined {
  if (!options?.length || !country.trim()) return undefined;
  const direct = matchOption(options, [country]);
  if (direct) return direct;
  const norm = normalizeOption(country);
  const group = COUNTRY_EQUIVALENTS.find((g) => g.includes(norm));
  if (!group) return undefined;
  const matches = options.filter((o) => {
    const oNorm = normalizeOption(o);
    return group.includes(oNorm);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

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
    const group = COUNTRY_EQUIVALENTS.find((g) => g.includes(cNorm));
    if (group) {
      const aliasNarrowed = matches.filter((o) =>
        group.some((alias) => alias.length >= 2 && new RegExp(`(?:^|[^a-z])${alias}(?:$|[^a-z])`).test(normalizeOption(o)))
      );
      if (aliasNarrowed.length === 1) return aliasNarrowed[0];
    }
  }
  const bareRe = new RegExp(`^\\s*(?:00)?${digits}\\s*$`);
  const bareMatches = options.filter((o) => bareRe.test(o));
  if (bareMatches.length === 1) return bareMatches[0];
  if (country.trim()) {
    const hasAnyDigitOption = options.some((o) => /\+\d/.test(o));
    if (!hasAnyDigitOption) return matchCountryOption(options, country);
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

const OTHER_OPTION_RE = /^other(?:\s*[:(-].*|\s+please\s+specify)?$/i;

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
    const exact = nonOther.filter((o) => o.trim() === candidate);
    if (exact.length > 1) return undefined;
    if (exact.length === 1) return exact[0];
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

// Role-family synonyms for semantic mapping of application-intent dropdowns
// (e.g. "Software Engineering Intern" / "Full Stack Developer" -> "Software Developer").
const ROLE_FAMILY_GROUPS: RegExp[] = [
  /\b(?:software\s+(?:developer|engineer|engineering)|sde|swe|full[- ]?stack|back[- ]?end|front[- ]?end|web\s+developer|programmer|(?<!mobile\s+)application\s+developer|coding|systems?\s+engineer)\b/i,
  /\b(?:mobile\s+(?:application\s+)?developer|android|ios|flutter|react\s+native|swift|kotlin\s+developer)\b/i,
  /\b(?:cyber\s*security|infosec|information\s+security|security\s+engineer|penetration|soc\s+analyst|appsec)\b/i,
  /\b(?:it\s+support|it\s+operations|technical\s+support|sysadmin|system\s+administrator|devops|sre|infrastructure|helpdesk|network\s+engineer|operations)\b/i,
  /\b(?:design|user\s+experience|ux|ui\/ux|product\s+designer|ui\s+designer|graphic\s+designer|interaction\s+designer)\b/i,
  /\b(?:ai\s+engineer|ml\s+engineer|machine\s+learning|artificial\s+intelligence|deep\s+learning|data\s+scien(?:ce|tist)|llm|nlp|computer\s+vision)\b/i
];

export function sameRoleFamily(a: string, b: string): boolean {
  return ROLE_FAMILY_GROUPS.some((re) => re.test(a) && re.test(b));
}

export interface SemanticOptionMatch {
  option: string;
  exact: boolean;
  inferred: boolean;
  explanation?: string;
}

/**
 * Multi-stage semantic option resolver for AI-first autofill.
 * Never invents an option: always returns an exact verbatim entry from `options`.
 * Stages:
 *   1. Exact string match
 *   2. Normalized exact match
 *   3. Equivalent-format/synonym match (`matchChoice`)
 *   4. Unambiguous token-boundary inclusion (e.g. "Immediate" -> "Immediately (0-15 days)")
 *   5. Unambiguous role-family or local semantic embedding similarity (never grabbing "Other")
 */
export function resolveSemanticOption(
  options: string[],
  candidate: string
): SemanticOptionMatch | undefined {
  const cleaned = candidate.trim();
  if (!cleaned || !options.length) return undefined;

  // Stage 1: Exact verbatim match
  const exactHits = options.filter((o) => o === cleaned);
  if (exactHits.length === 1) return { option: exactHits[0], exact: true, inferred: false };

  // Stage 2: Whitespace/case normalized match
  const normClean = cleaned.toLowerCase().replace(/\s+/g, ' ');
  const normHits = options.filter((o) => o.trim().toLowerCase().replace(/\s+/g, ' ') === normClean);
  if (normHits.length === 1) return { option: normHits[0], exact: false, inferred: false };

  // Stage 3: Existing strict synonym/equivalent group matcher
  const choiceHit = matchChoice(options, cleaned);
  if (choiceHit) {
    return {
      option: choiceHit,
      exact: choiceHit === cleaned,
      inferred: choiceHit.toLowerCase().trim() !== normClean,
      explanation: `Matched "${cleaned}" to equivalent option "${choiceHit}".`
    };
  }

  // Never auto-select generic "Other" options during semantic fallback.
  const nonOther = options.filter((o) => !OTHER_OPTION_RE.test(o.trim()) && o.trim().length > 0);
  if (!nonOther.length) return undefined;

  // Stage 4: Unambiguous word-boundary / parenthetical match (protecting Java != JavaScript, C != C++).
  const NEGATION_RE = /\b(?:no|not|never|without|except|unavailable|none)\b/i;
  const cNorm = normalizeOption(cleaned);
  const candidateVariants = Array.from(
    new Set([cleaned, ...(equivalentGroup(cNorm) || [])].map((v) => v.trim()).filter((v) => normalizeOption(v).length >= 4))
  );
  const inclusionHits = nonOther.filter((o) => {
    const oNorm = normalizeOption(o);
    if (!oNorm || !cNorm) return false;
    if (NEGATION_RE.test(cleaned) !== NEGATION_RE.test(o)) return false;
    for (const variant of candidateVariants) {
      const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryRe = new RegExp(`(?:^|[^\\p{L}\\p{N}+#])${escaped}(?![\\p{L}\\p{N}+#])`, 'iu');
      if (boundaryRe.test(o)) return true;
    }
    const oEsc = o.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const oBoundary = new RegExp(`(?:^|[^\\p{L}\\p{N}+#])${oEsc}(?![\\p{L}\\p{N}+#])`, 'iu');
    return oNorm.length >= 4 && oBoundary.test(cleaned);
  });
  if (inclusionHits.length === 1) {
    return {
      option: inclusionHits[0],
      exact: false,
      inferred: true,
      explanation: `Matched "${cleaned}" to option "${inclusionHits[0]}".`
    };
  }

  // Stage 5: Role-family equivalence (only if unambiguous).
  const roleHits = nonOther.filter((o) => sameRoleFamily(cleaned, o));
  if (roleHits.length === 1) {
    return {
      option: roleHits[0],
      exact: false,
      inferred: true,
      explanation: `Mapped "${cleaned}" to closest role option "${roleHits[0]}".`
    };
  }

  // Stage 6: Local dense semantic embedding similarity (must clear high floor + margin over runner-up).
  const GENERIC_ROLE_WORDS = new Set([
    'engineer',
    'engineering',
    'developer',
    'development',
    'intern',
    'internship',
    'specialist',
    'associate',
    'lead',
    'manager',
    'analyst',
    'coordinator',
    'assistant',
    'consultant',
    'representative'
  ]);
  const contentTokens = (s: string) =>
    normalizeOption(s)
      .split(' ')
      .filter((t) => t.length >= 2);
  const qTokens = contentTokens(cleaned);
  const qVec = embedText(cleaned);
  const scored = nonOther
    .map((option) => ({ option, score: cosineSimilarity(qVec, embedText(option)) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  const runnerUp = scored[1]?.score ?? 0;
  if (best) {
    const oTokens = new Set(contentTokens(best.option));
    const shared = qTokens.filter((t) => oTokens.has(t));
    const onlyGenericOverlap = shared.length > 0 && shared.every((t) => GENERIC_ROLE_WORDS.has(t));
    const floor = onlyGenericOverlap ? 0.72 : 0.56;
    if (best.score >= floor && best.score - runnerUp >= 0.12) {
      return {
        option: best.option,
        exact: false,
        inferred: true,
        explanation: `Mapped "${cleaned}" semantically to "${best.option}".`
      };
    }
  }

  return undefined;
}
