import { z } from 'zod';
import type { Entry, Knowledge } from '../features/profile/candidate-knowledge';
import type { Source } from '../features/profile/candidate-model';
import { aiMessage, aiStatus } from './client';

const factSchema = z
  .object({
    path: z.string().max(100),
    value: z.string().min(1).max(1000),
    sourceExcerpt: z.string().min(1).max(500),
    uncertain: z.boolean()
  })
  .strict();
export const resumeResultSchema = z
  .object({ facts: z.array(factSchema).max(60), warnings: z.array(z.string().max(300)).max(20) })
  .strict();
export type ResumeResult = z.infer<typeof resumeResultSchema>;
const scalar = new Set(['name', 'email', 'phone']);
const location = new Set(['country', 'state', 'city', 'postalCode', 'street']);
const rowFields: Record<string, Set<string>> = {
  education: new Set(['institution', 'degree', 'specialization', 'startYear', 'graduationYear', 'grade']),
  experience: new Set(['company', 'role', 'employmentType', 'startDate', 'endDate', 'responsibilities']),
  projects: new Set(['name', 'description', 'technologies', 'repository', 'liveDemo']),
  achievements: new Set(['type', 'title', 'description', 'supportingLink'])
};
export function needsAiResumeInterpretation(source: Source, knowledge: Knowledge) {
  return (
    !!source.warnings.length ||
    !knowledge.name ||
    !knowledge.email ||
    (!knowledge.education.length && !knowledge.experience.length && !knowledge.projects.length)
  );
}
export function validateResumeResult(raw: unknown, source: Source): ResumeResult {
  const result = resumeResultSchema.parse(raw);
  const text = source.normalizedText || source.text;
  if (result.facts.some((f) => !text.includes(f.sourceExcerpt)))
    throw Error('AI extraction cited text absent from the imported resume.');
  const numbers = (value: string): string[] => value.match(/\b\d+(?:[.,]\d+)*%?\b/g) || [];
  if (result.facts.some((f) => numbers(f.value).some((n) => !numbers(f.sourceExcerpt).includes(n))))
    throw Error('AI extraction includes a number or date absent from its cited excerpt.');
  if (
    result.facts.some(
      (f) =>
        (f.path === 'name' ||
          f.path === 'email' ||
          f.path === 'phone' ||
          f.path.startsWith('skills.') ||
          f.path.startsWith('location.')) &&
        !f.sourceExcerpt.toLowerCase().includes(f.value.toLowerCase())
    )
  )
    throw Error('AI extraction value is absent from its cited excerpt.');
  if (
    result.facts.some((f) => {
      if (scalar.has(f.path)) return false;
      const parts = f.path.split('.');
      if (parts[0] === 'location') return parts.length !== 2 || !location.has(parts[1]);
      if (parts[0] === 'skills') return parts.length !== 2 || !/^(?:[0-9]|1[0-9])$/.test(parts[1]);
      if (
        !rowFields[parts[0]] ||
        parts.length !== 3 ||
        !/^(?:[0-9]|1[0-9])$/.test(parts[1]) ||
        !rowFields[parts[0]].has(parts[2])
      )
        return true;
      return false;
    })
  )
    throw Error('AI extraction returned an unsupported candidate field.');
  if (result.facts.some((f) => /^(?:projects|experience)\.\d+\.personalContributions$/.test(f.path)))
    throw Error('AI extraction cannot infer personal authorship.');
  return result;
}
export function mergeResumeSuggestions(saved: Knowledge, result: ResumeResult, source: Source): Knowledge {
  const next = structuredClone(saved);
  for (const fact of result.facts) {
    const evidence = { origin: 'ai-generated' as const, sourceId: source.id, excerpt: fact.sourceExcerpt };
    if (scalar.has(fact.path)) {
      const key = fact.path as 'name' | 'email' | 'phone';
      if (!next[key]) {
        next[key] = fact.value;
        next.provenance[key] = evidence;
      }
      continue;
    }
    const parts = fact.path.split('.');
    if (parts[0] === 'location') {
      const key = parts[1] as keyof Knowledge['location'];
      if (!next.location[key]) {
        next.location[key] = fact.value;
        next.provenance.location = evidence;
      }
      continue;
    }
    if (parts[0] === 'skills') {
      if (!next.skills.some((s) => s.toLowerCase() === fact.value.toLowerCase())) {
        next.skills.push(fact.value);
        next.provenance[`skills.${next.skills.length - 1}`] = evidence;
      }
      continue;
    }
    const section = parts[0] as 'education' | 'experience' | 'projects' | 'achievements';
    const index = Number(parts[1]);
    const rows = next[section] as Entry[];
    if (index > rows.length) continue;
    if (index === rows.length) rows.push({});
    if (!rows[index][parts[2]]) {
      rows[index][parts[2]] = fact.value;
      next.provenance[`${section}.${index}`] = evidence;
    }
  }
  return next;
}
type ResumeResponse = {
  result: ResumeResult;
  usage: { inputTokens: number; outputTokens: number; latencyMs: number };
};
const resumeCache = new Map<string, ResumeResponse>();
export function clearResumeAiCache() {
  resumeCache.clear();
}
export async function requestResumeInterpretation(
  source: Source
): Promise<ResumeResponse & { cacheHit: boolean }> {
  const text = source.normalizedText || source.text;
  if (text.length > 10000)
    throw Error('Resume text is too long for bounded AI interpretation. Review it manually.');
  const status = await aiStatus();
  if (!status.configured || !status.unlocked)
    throw Error('Configure and unlock an AI provider in Settings first.');
  const cacheKey = status.revision + ':' + source.hash + ':' + text;
  const cached = resumeCache.get(cacheKey);
  if (cached) return { ...cached, cacheHit: true };
  {
    const raw = await aiMessage<{ result: unknown; usage: unknown; revision?: string }>('resume', {
      body: { sourceId: source.id, text }
    });
    const latest = await aiStatus();
    if (
      !latest.unlocked ||
      latest.revision !== status.revision ||
      (raw.revision && raw.revision !== status.revision)
    )
      throw Error('AI provider changed during resume interpretation. Ask again.');
    const response = {
      result: validateResumeResult(raw.result, source),
      usage: z
        .object({
          inputTokens: z.number().int().nonnegative(),
          outputTokens: z.number().int().nonnegative(),
          latencyMs: z.number().nonnegative()
        })
        .parse(raw.usage)
    };
    resumeCache.set(cacheKey, response);
    if (resumeCache.size > 20) resumeCache.delete(resumeCache.keys().next().value!);
    return { ...response, cacheHit: false };
  }
}
