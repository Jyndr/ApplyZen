import { z } from 'zod';
export type Origin =
  | 'user-provided'
  | 'resume-extracted'
  | 'user-reviewed'
  | 'ai-generated'
  | 'ai-generated-and-user-approved';
type SourceCitation = {
  method?: 'parser' | 'ai';
  sourceId?: string;
  sourceHash?: string;
  excerpt?: string;
  confidence?: string | number;
  uncertain?: boolean;
  explicit?: boolean;
};
export type Evidence = SourceCitation & { origin: Origin; otherSources?: SourceCitation[] };
export type Entry = Record<string, string>;
export const entryFields = {
  education: ['institution', 'degree', 'specialization', 'startYear', 'graduationYear', 'grade', 'status', 'details'],
  experience: ['company', 'role', 'employmentType', 'startDate', 'endDate', 'responsibilities', 'technologies', 'achievements'],
  projects: ['name', 'description', 'technologies', 'repository', 'liveDemo', 'personalContributions'],
  achievements: ['type', 'title', 'description', 'supportingLink']
} as const;
export const achievementTypes = [
  'Competitive Programming',
  'Hackathon',
  'Award',
  'Certification',
  'Publication',
  'Other'
] as const;
export type Section = keyof typeof entryFields;
export type Knowledge = {
  name: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  email: string;
  phone: string;
  whatsapp?: string;
  location: { country: string; state: string; city: string; postalCode: string; street: string };
  links: Entry[];
  skills: string[];
  education: Entry[];
  experience: Entry[];
  projects: Entry[];
  achievements: Entry[];
  preferences: Record<string, string | string[]>;
  provenance: Record<string, Evidence>;
  legacy: Record<string, string>;
};
/** Shared contract so a future AI semantic extractor can replace or augment deterministic parsing. */
export type ExtractorResult = {
  knowledge: Knowledge;
  normalizedText: string;
  warnings: string[];
  latencyMs: number;
  engine: 'deterministic' | 'ai';
};
export const blankKnowledge = (): Knowledge => ({
  name: '',
  email: '',
  phone: '',
  location: { country: '', state: '', city: '', postalCode: '', street: '' },
  links: [],
  skills: [],
  education: [],
  experience: [],
  projects: [],
  achievements: [],
  preferences: {},
  provenance: {},
  legacy: {}
});
export function normalizeKnowledge(input?: Partial<Knowledge>): Knowledge {
  const base = blankKnowledge();
  if (!input || typeof input !== 'object') return base;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const entries = (v: unknown) =>
    Array.isArray(v)
      ? v
          .filter((r): r is Entry => !!r && typeof r === 'object' && !Array.isArray(r))
          .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, str(v)])))
      : [];
  return {
    name: str(input.name),
    ...(str(input.firstName) ? { firstName: str(input.firstName) } : {}),
    ...(str(input.middleName) ? { middleName: str(input.middleName) } : {}),
    ...(str(input.lastName) ? { lastName: str(input.lastName) } : {}),
    email: str(input.email),
    phone: str(input.phone),
    ...(str(input.whatsapp) ? { whatsapp: str(input.whatsapp) } : {}),
    location: {
      country: str(input.location?.country),
      state: str(input.location?.state),
      city: str(input.location?.city),
      postalCode: str(input.location?.postalCode),
      street: str(input.location?.street)
    },
    links: entries(input.links),
    skills: Array.isArray(input.skills) ? input.skills.filter((s): s is string => typeof s === 'string') : [],
    education: entries(input.education),
    experience: entries(input.experience),
    projects: entries(input.projects),
    achievements: entries(input.achievements),
    preferences: input.preferences && typeof input.preferences === 'object' ? input.preferences : {},
    provenance: input.provenance && typeof input.provenance === 'object' ? input.provenance : {},
    legacy: input.legacy && typeof input.legacy === 'object' ? input.legacy : {}
  };
}
const text = z.string().max(50000);
const citation = z.object({
  sourceId: text.optional(),
  method: z.enum(['parser', 'ai']).optional(),
  sourceHash: text.optional(),
  confidence: z.union([text, z.number()]).optional(),
  uncertain: z.boolean().optional(),
  explicit: z.boolean().optional(),
  excerpt: text.optional()
});
export const knowledgeSchema = z.object({
  name: text,
  firstName: text.optional(),
  middleName: text.optional(),
  lastName: text.optional(),
  email: z.union([z.literal(''), z.email()]),
  phone: text,
  whatsapp: text.optional(),
  location: z.object({ country: text, state: text, city: text, postalCode: text, street: text }),
  links: z.array(z.record(z.string(), text)),
  skills: z.array(text),
  education: z.array(z.record(z.string(), text)),
  experience: z.array(z.record(z.string(), text)),
  projects: z.array(z.record(z.string(), text)),
  achievements: z.array(z.record(z.string(), text)),
  preferences: z.record(z.string(), z.union([text, z.array(text)])),
  provenance: z.record(
    z.string(),
    citation.extend({
      origin: z.enum([
        'user-provided',
        'resume-extracted',
        'user-reviewed',
        'ai-generated',
        'ai-generated-and-user-approved'
      ]),
      otherSources: z.array(citation).optional()
    })
  ),
  legacy: z.record(z.string(), text)
});
export function mergeKnowledge(saved: Knowledge, incoming: Knowledge) {
  const result = structuredClone(saved);
  const conflicts: string[] = [];
  // The same reviewed value may occur in several resumes. Preserve all supporting
  // references without making a second profile row or transferring approval to a different value.
  function addSource(path: string, evidence?: Evidence) {
    const saved = result.provenance[path];
    if (!saved?.sourceId || !evidence?.sourceId || saved.sourceId === evidence.sourceId ||
        saved.otherSources?.some(other => other.sourceId === evidence.sourceId)) return;
    const { sourceId, sourceHash, method, explicit, confidence, uncertain, excerpt } = evidence;
    (saved.otherSources ??= []).push({ sourceId, sourceHash, method, explicit, confidence, uncertain, excerpt });
  }
  for (const field of ['name', 'firstName', 'middleName', 'lastName', 'email', 'phone'] as const) {
    if (!result[field]) {
      if (!incoming[field]) continue;
      result[field] = incoming[field] || '';
      if (incoming[field]) result.provenance[field] = incoming.provenance[field];
    } else if (incoming[field] && incoming[field] !== result[field]) conflicts.push(field);
    else if (incoming[field]) addSource(field, incoming.provenance[field]);
  }
  for (const key of Object.keys(result.location) as (keyof Knowledge['location'])[]) {
    if (!result.location[key]) {
      result.location[key] = incoming.location[key];
      if (incoming.location[key]) {
        const evidence = incoming.provenance['location.' + key] || incoming.provenance.location;
        result.provenance['location.' + key] = evidence;
        result.provenance.location ??= evidence;
      }
    } else if (incoming.location[key] && result.location[key] !== incoming.location[key])
      conflicts.push('location.' + key);
    else if (incoming.location[key]) {
      addSource('location.' + key, incoming.provenance['location.' + key] || incoming.provenance.location);
      addSource('location', incoming.provenance.location);
    }
  }
  for (const field of ['links', 'skills', 'education', 'experience', 'projects', 'achievements'] as const) {
    const rows = result[field] as (string | Entry)[];
    const signature = (value: string | Entry) => typeof value === 'string'
      ? value.toLowerCase() : JSON.stringify(value, Object.keys(value).sort());
    const indexes = new Map(rows.map((value, i) => [signature(value), i]));
    for (const [i, item] of incoming[field].entries()) {
      if (field === 'links' && !String((item as Entry).url || '').trim()) continue;
      if (field === 'skills' && !String(item).trim()) continue;
      const key = signature(item);
      const prior = indexes.get(key);
      const from = field + '.' + i;
      const to = field + '.' + (prior ?? rows.length);
      if (prior === undefined) {
        indexes.set(key, rows.length);
        rows.push(item);
        result.provenance[to] = incoming.provenance[from] || { origin: 'resume-extracted' };
      } else addSource(to, incoming.provenance[from]);
      for (const [path, evidence] of Object.entries(incoming.provenance)) {
        if (!path.startsWith(from + '.')) continue;
        const target = to + path.slice(from.length);
        if (prior === undefined) result.provenance[target] = evidence;
        else addSource(target, evidence);
      }
    }
  }
  return { knowledge: result, conflicts };
}
export function reviewed(k: Knowledge, sourceId: string): Knowledge {
  const result = structuredClone(k);
  for (const [key, e] of Object.entries(result.provenance))
    if (e.origin === 'resume-extracted') result.provenance[key] = { ...e, origin: 'user-reviewed', sourceId };
  return result;
}
