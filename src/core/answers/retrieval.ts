import { evidenceForSource, sourceFilter } from '../../features/resume/scoped-knowledge';
import type { Evidence } from '../../features/profile/candidate-knowledge';
import type { State } from '../../features/profile/candidate-model';
export type KnowledgeEntry = {
  id: string;
  text: string;
  source: string;
  approved: boolean;
  evidence?: Evidence;
  references?: { path: string; claim: string }[];
};
export type SearchHit = KnowledgeEntry & { score: number };
const aliases: Record<string, string[]> = {
  distributed: ['replication', 'queues', 'fault', 'storage', 'consensus'],
  github: ['repository'],
  availability: ['start', 'joining'],
  scalability: ['replication', 'sharding', 'load', 'caching'],
  reliability: ['fault', 'recovery', 'redundancy'],
  accessibility: ['aria', 'keyboard', 'screen'],
  performance: ['latency', 'caching', 'profiling'],
  testing: ['tests', 'coverage', 'vitest'],
  deployment: ['docker', 'kubernetes', 'ci'],
  authentication: ['oauth', 'sessions'],
  database: ['sql', 'postgresql', 'storage'],
  leadership: ['mentoring', 'led']
};
const stop = new Set([
  'your',
  'with',
  'the',
  'and',
  'describe',
  'experience',
  'you',
  'about',
  'what',
  'have',
  'a',
  'an',
  'in',
  'of',
  'to',
  'how',
  'did',
  'do',
  'can',
  'us',
  'tell',
  'project',
  'projects'
]);
function tokens(text: string) {
  return [...new Set(text.toLowerCase().match(/[a-z0-9+#]+/g) || [])].filter((t) => !stop.has(t));
}
export function knowledgeEntries(state: State, sourceId?: string): KnowledgeEntry[] {
  const keep = sourceFilter(state.knowledge, sourceId);
  const entries: KnowledgeEntry[] = [];
  const add = (id: string, value: unknown, evidence?: Evidence, approved = true, source = id) => {
    if (!keep(id)) return;
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (text && text !== '[]' && text !== '{}')
      entries.push({
        id,
        text,
        source,
        evidence: evidenceForSource(evidence, sourceId),
        approved: approved && !['resume-extracted', 'ai-generated'].includes(evidence?.origin || '')
      });
  };
  const k = state.knowledge;
  if (k)
    for (const [section, value] of Object.entries(k)) {
      if (section === 'provenance' || section === 'whatsapp') continue;
      const reviewed = (path: string) =>
        !Object.entries(k.provenance).some(
          ([key, e]) =>
            (key === section || key.startsWith(path + '.')) &&
            ['resume-extracted', 'ai-generated'].includes(e.origin)
        );
      if (Array.isArray(value))
        value.forEach((entry, i) =>
          add(
            section + '.' + i,
            entry,
            k.provenance[section + '.' + i] || k.provenance[section],
            reviewed(section + '.' + i)
          )
        );
      else add(section, value, k.provenance[section], reviewed(section));
    }
  for (const project of state.projects)
    for (const [section, value] of Object.entries(project.report)) {
      const before = entries.length;
      add(
        'report.' + project.id + '.' + section,
        value,
        undefined,
        !!project.approvedAt,
        'project:' + project.id
      );
      if (entries.length > before) entries[entries.length - 1].references = project.report.sources;
    }
  for (const doc of state.documents)
    if (!doc.pendingReview && (!sourceId || doc.id === sourceId))
      add('document.' + doc.id, doc.text, undefined, false, 'document:' + doc.id);
  add('notes', state.additionalNotes || '');
  return entries;
}
export function retrieve(question: string, entries: KnowledgeEntry[], limit = 6): SearchHit[] {
  const query = tokens(question),
    expanded = new Set(query.flatMap((t) => [t, ...(aliases[t] || [])]));
  return entries
    .map((entry) => {
      const words = new Set(tokens(entry.text + ' ' + entry.id));
      const score = [...expanded].reduce(
        (sum, t) => sum + (words.has(t) ? (query.includes(t) ? 3 : 1) : 0),
        0
      );
      return { ...entry, score };
    })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}
export type ReuseScope =
  | 'global-factual'
  | 'preference'
  | 'technical'
  | 'project'
  | 'role'
  | 'company'
  | 'application';
export type ReusableAnswer = {
  question: string;
  value: string;
  scope: ReuseScope;
  context?: string;
  approvedAt: string;
  expiresAt?: string;
  sources: Record<string, string>;
};
export function reusableAnswers(
  question: string,
  scope: ReuseScope,
  context: string | undefined,
  answers: ReusableAnswer[],
  entries: KnowledgeEntry[],
  now = new Date()
) {
  // Exact normalized meaning by default; similarity alone never authorizes reuse.
  const normalize = (v: string) =>
    v
      .trim()
      .toLowerCase()
      .replace(/[?!]+$/, '')
      .replace(/\s+/g, ' ');
  return answers.filter(
    (a) =>
      a.approvedAt &&
      a.scope === scope &&
      normalize(a.question) === normalize(question) &&
      (scope === 'global-factual' || (!!context && a.context === context)) &&
      (!a.expiresAt || Date.parse(a.expiresAt) > now.getTime()) &&
      Object.entries(a.sources).every(([id, text]) =>
        entries.some((e) => e.id === id && e.approved && e.text === text)
      )
  );
}
export function prepareAnswerContext(
  question: string,
  state: State,
  options: { jobRequirements?: string; wordLimit?: number; characterLimit?: number } = {}
) {
  const hits = retrieve(question, knowledgeEntries(state));
  return {
    question,
    ...options,
    knowledge: hits.filter((h) => h.approved),
    needsReview: hits.filter((h) => !h.approved),
    clarificationRequired: !hits.some((h) => h.approved),
    externalRequestsAllowed: false as const
  };
}
