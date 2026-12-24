import { z } from 'zod';
export type Origin =
  | 'user-provided'
  | 'resume-extracted'
  | 'user-reviewed'
  | 'ai-generated'
  | 'ai-generated-and-user-approved';
export type Evidence = { origin: Origin; sourceId?: string; excerpt?: string };
export type Entry = Record<string, string>;
export const entryFields = {
  education: ['institution', 'degree', 'specialization', 'startYear', 'graduationYear', 'grade'],
  experience: ['company', 'role', 'employmentType', 'startDate', 'endDate', 'responsibilities'],
  projects: ['name', 'description', 'technologies', 'repository', 'liveDemo', 'personalContributions'],
  achievements: ['type', 'title', 'description', 'supportingLink']
} as const;
export const achievementTypes = [
  'Competitive Programming',
  'Hackathon',
  'Award',
  'Certification',
  'Other'
] as const;
export type Section = keyof typeof entryFields;
export type Knowledge = {
  name: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone: string;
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
    ...(str(input.lastName) ? { lastName: str(input.lastName) } : {}),
    email: str(input.email),
    phone: str(input.phone),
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
export const knowledgeSchema = z.object({
  name: text,
  firstName: text.optional(),
  lastName: text.optional(),
  email: z.union([z.literal(''), z.email()]),
  phone: text,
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
    z.object({
      origin: z.enum([
        'user-provided',
        'resume-extracted',
        'user-reviewed',
        'ai-generated',
        'ai-generated-and-user-approved'
      ]),
      sourceId: text.optional(),
      excerpt: text.optional()
    })
  ),
  legacy: z.record(z.string(), text)
});
export function mergeKnowledge(saved: Knowledge, incoming: Knowledge) {
  const result = structuredClone(saved);
  const conflicts: string[] = [];
  for (const field of ['name', 'email', 'phone'] as const) {
    if (!result[field]) {
      result[field] = incoming[field];
      if (incoming[field]) result.provenance[field] = incoming.provenance[field];
    } else if (incoming[field] && incoming[field] !== result[field]) conflicts.push(field);
  }
  for (const key of Object.keys(result.location) as (keyof Knowledge['location'])[]) {
    if (!result.location[key]) {
      result.location[key] = incoming.location[key];
      if (incoming.location[key]) result.provenance.location = incoming.provenance.location;
    } else if (incoming.location[key] && result.location[key] !== incoming.location[key])
      conflicts.push('location.' + key);
  }
  for (const field of ['links', 'skills', 'education', 'experience', 'projects', 'achievements'] as const) {
    for (const item of incoming[field]) {
      if (field === 'links' && !String((item as Entry).url || '').trim()) continue;
      if (field === 'skills' && !String(item).trim()) continue;
      if (
        !(result[field] as unknown[]).some(
          (v) => JSON.stringify(v).toLowerCase() === JSON.stringify(item).toLowerCase()
        )
      ) {
        (result[field] as unknown[]).push(item);
        result.provenance[`${field}.${result[field].length - 1}`] = incoming.provenance[
          `${field}.${incoming[field].indexOf(item as never)}`
        ] || { origin: 'resume-extracted' };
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
