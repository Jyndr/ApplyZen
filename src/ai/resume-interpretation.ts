import { z } from 'zod';
import type { KnowledgeEntry } from '../core/answers/retrieval';
import type { Entry, Knowledge } from '../features/profile/candidate-knowledge';
import type { Source } from '../features/profile/candidate-model';
import { canonicalSkill } from '../features/profile/skill-catalog';
import { aiMessage, aiStatus } from './client';
import type { ProviderId } from './types';

export const RESUME_INTELLIGENCE_KEY = 'applypilotResumeIntelligence';
export const MAX_RESUME_TEXT_CHARS = 10000;
const MAX_SAVED_RESUMES = 20;

const redactedPlaceholder = /\[(?:email|phone) omitted\]/i;
const instructionLikeLine =
  /\b(?:ignore (?:all |previous |prior )?instructions|system prompt|developer message|you are (?:chatgpt|an ai|the assistant)|assistant\s*:|reveal (?:the |your )?prompt|output only|disregard (?:all |previous |prior )?instructions)\b/i;

export function minimizeResumeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email omitted]')
    .replace(/\b\d{4}-\d{2}-\d{2}\b|\+?\d[\d\s().-]{8,}\d/g, (m) =>
      /^\d{4}-\d{2}-\d{2}$/.test(m) ? m : '[phone omitted]'
    )
    .split('\n')
    .filter((line) => !instructionLikeLine.test(line))
    .join('\n')
    .trim();
}

export function truncateResumeText(
  text: string,
  maxChars = MAX_RESUME_TEXT_CHARS
): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  const slice = text.slice(0, maxChars);
  const lastNewline = slice.lastIndexOf('\n');
  const cut = lastNewline > maxChars * 0.5 ? slice.slice(0, lastNewline).trimEnd() : slice;
  return { text: cut, truncated: true };
}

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
export type ResumeIntelligenceRecord = {
  version: 1;
  hash: string;
  sourceId: string;
  result: ResumeResult;
  truncated?: boolean;
  createdAt: string;
  provider?: ProviderId;
  model?: string;
  revision?: string;
};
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
export function validateResumeResult(
  raw: unknown,
  source: Pick<Source, 'normalizedText' | 'text'>
): ResumeResult {
  const result = resumeResultSchema.parse(raw);
  const text = source.normalizedText || source.text;
  if (
    result.facts.some((f) => redactedPlaceholder.test(f.value) || redactedPlaceholder.test(f.sourceExcerpt))
  )
    throw Error('AI extraction cannot cite redacted placeholders.');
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
/**
 * Converts validated resume intelligence into deduplicated, non-PII retrievable entries.
 * These remain unverified (`approved: false`, `origin: 'ai-generated'`) and never overwrite
 * reviewed candidate knowledge.
 */
export function resumeIntelligenceEntries(record: ResumeIntelligenceRecord): KnowledgeEntry[] {
  const entries: KnowledgeEntry[] = [];
  const grouped = new Map<string, { excerpts: string[]; section: string; seen: Set<string> }>();
  const seenSkills = new Set<string>();
  for (const fact of record.result.facts) {
    if (fact.uncertain) continue;
    if (scalar.has(fact.path) || fact.path.startsWith('location.')) continue;
    if (redactedPlaceholder.test(fact.value) || redactedPlaceholder.test(fact.sourceExcerpt)) continue;
    const parts = fact.path.split('.');
    if (parts[0] === 'skills' && parts.length === 2) {
      const normSkill = fact.value.trim().toLowerCase();
      if (!normSkill || seenSkills.has(normSkill)) continue;
      seenSkills.add(normSkill);
      entries.push({
        id: `resume-intel:${fact.path}`,
        text: fact.value.trim(),
        source: `resume:${record.sourceId}`,
        approved: false,
        evidence: { origin: 'ai-generated', sourceId: record.sourceId, excerpt: fact.sourceExcerpt }
      });
      continue;
    }
    if (parts.length !== 3 || !rowFields[parts[0]]) continue;
    const groupKey = `${parts[0]}.${parts[1]}`;
    let bucket = grouped.get(groupKey);
    if (!bucket) {
      bucket = { excerpts: [], section: parts[0], seen: new Set<string>() };
      grouped.set(groupKey, bucket);
    }
    const cleanExcerpt = minimizeResumeText(fact.sourceExcerpt).replace(/\n+/g, ' ').trim();
    const normExcerpt = cleanExcerpt.toLowerCase().replace(/\s+/g, ' ');
    if (cleanExcerpt && !bucket.seen.has(normExcerpt)) {
      bucket.seen.add(normExcerpt);
      bucket.excerpts.push(cleanExcerpt);
    }
  }
  for (const [groupKey, bucket] of grouped) {
    const text = bucket.excerpts.join(' · ').slice(0, 1600);
    if (!text) continue;
    entries.push({
      id: `resume-intel:${groupKey}`,
      text,
      source: `resume:${record.sourceId}`,
      approved: false,
      evidence: { origin: 'ai-generated', sourceId: record.sourceId, excerpt: text }
    });
  }
  return entries;
}
const excerptStop = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'your',
  'you',
  'our',
  'using',
  'was',
  'were',
  'have',
  'has',
  'had',
  'are',
  'its',
  'into',
  'about',
  'can',
  'describe',
  'explain',
  'tell',
  'what',
  'which',
  'how',
  'experience',
  'project',
  'projects'
]);
function excerptTerms(value: string): string[] {
  const raw = value.toLowerCase().match(/[a-z][a-z0-9+#.-]{1,}/g) || [];
  const out = new Set<string>();
  for (const token of raw) {
    if (excerptStop.has(token)) continue;
    out.add(token);
    const canon = canonicalSkill(token).toLowerCase();
    if (canon && canon !== token) out.add(canon);
  }
  return [...out];
}
/**
 * Retrieves at most `limit` short, privacy-minimized original resume excerpts only when
 * saved intelligence and approved knowledge do not already cover the question.
 */
export function retrieveResumeExcerpts(
  question: string,
  source: Source,
  existingEvidenceTexts: string[],
  limit = 2
): { id: string; text: string }[] {
  if (limit <= 0) return [];
  const minimized = minimizeResumeText(source.normalizedText || source.text);
  if (!minimized) return [];
  const qTerms = new Set(excerptTerms(question));
  if (!qTerms.size) return [];
  const covered = existingEvidenceTexts.map((t) => t.toLowerCase().replace(/\s+/g, ' ').trim());
  const blocks = minimized
    .split(/\n{2,}|(?=\n[A-Z][A-Z &/]{3,}\n)/)
    .flatMap((chunk) => (chunk.length > 600 ? chunk.split('\n') : [chunk]))
    .map((b) =>
      b
        .replace(/^\[Page \d+\]\s*/gm, '')
        .replace(/\n+/g, ' ')
        .trim()
    )
    .filter((b) => b.length >= 12 && !/^\[(?:email|phone) omitted\]$/i.test(b));
  const seen = new Set<string>();
  return blocks
    .map((text, idx) => {
      const norm = text.toLowerCase().replace(/\s+/g, ' ');
      if (seen.has(norm) || covered.some((c) => c.includes(norm) || (norm.length > 24 && norm.includes(c))))
        return { idx, text: '', score: 0 };
      seen.add(norm);
      const terms = excerptTerms(text);
      const score = terms.reduce((sum, t) => sum + (qTerms.has(t) ? 1 : 0), 0);
      return { idx, text: text.slice(0, 600), score };
    })
    .filter((x) => x.score > 0 && x.text)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, limit)
    .map((x) => ({ id: `resume-excerpt:${x.idx}`, text: x.text }));
}
let intelQueue: Promise<void> = Promise.resolve();
async function readIntelStore(): Promise<Record<string, ResumeIntelligenceRecord>> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return {};
  return (
    ((await chrome.storage.local.get(RESUME_INTELLIGENCE_KEY))[RESUME_INTELLIGENCE_KEY] as
      | Record<string, ResumeIntelligenceRecord>
      | undefined) || {}
  );
}
export async function getResumeIntelligence(
  hash: string,
  originalText?: string
): Promise<ResumeIntelligenceRecord | undefined> {
  if (!hash) return undefined;
  const store = await readIntelStore();
  const entry = store[hash];
  if (
    entry?.version !== 1 ||
    entry.hash !== hash ||
    typeof entry.sourceId !== 'string' ||
    typeof entry.createdAt !== 'string'
  )
    return;
  if (originalText === undefined)
    return resumeResultSchema.safeParse(entry.result).success ? entry : undefined;
  try {
    validateResumeResult(entry.result, { text: minimizeResumeText(originalText) });
    return entry;
  } catch {
    return undefined;
  }
}
export function saveResumeIntelligence(record: ResumeIntelligenceRecord): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return Promise.resolve();
  const work = intelQueue.then(async () => {
    const store = await readIntelStore();
    store[record.hash] = record;
    const keys = Object.keys(store);
    if (keys.length > MAX_SAVED_RESUMES) {
      keys
        .sort((a, b) => (store[a]?.createdAt || '').localeCompare(store[b]?.createdAt || ''))
        .slice(0, keys.length - MAX_SAVED_RESUMES)
        .forEach((old) => delete store[old]);
    }
    await chrome.storage.local.set({ [RESUME_INTELLIGENCE_KEY]: store });
  });
  intelQueue = work.catch(() => {});
  return work;
}
export function deleteResumeIntelligenceIfUnused(hash: string, remainingDocuments: Source[]): Promise<void> {
  if (!hash || remainingDocuments.some((d) => d.hash === hash)) return Promise.resolve();
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return Promise.resolve();
  const work = intelQueue.then(async () => {
    const store = await readIntelStore();
    if (!(hash in store)) return;
    delete store[hash];
    await chrome.storage.local.set({ [RESUME_INTELLIGENCE_KEY]: store });
  });
  intelQueue = work.catch(() => {});
  return work;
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
