import { z } from 'zod';
import {
  prepareAssistance,
  questionMeaning,
  scopeContext,
  staleReason,
  type ApplicationContext,
  type StoredAnswer
} from '../core/answers/answer-memory';
import type { FillPlanItem } from '../core/answers/answer-resolver';
import { knowledgeEntries, type KnowledgeEntry } from '../core/answers/retrieval';
import type { UniversalQuestion } from '../core/questions/question-model';
import type { State } from '../features/profile/candidate-model';
import { aiMessage, aiStatus } from './client';
import type { ProviderId } from './types';

const interpretation = z
  .object({
    intent: z.string().min(1).max(300),
    requiredInformation: z.array(z.string().max(200)).max(8),
    jobDependent: z.boolean(),
    expectedFormat: z.string().max(100),
    constraints: z.array(z.string().max(200)).max(8)
  })
  .strict();
export const aiResultSchema = z
  .object({
    questionId: z.string().min(1),
    interpretation,
    proposedAnswer: z.string().max(4000),
    supportingEvidenceIds: z.array(z.string()).max(12),
    unsupportedClaims: z.array(z.string()).max(12),
    uncertainClaims: z.array(z.string()).max(12),
    clarificationRequired: z.boolean()
  })
  .strict();
export type AiResult = z.infer<typeof aiResultSchema>;
export type AiEvidence = { id: string; text: string };
export type AiRequest = {
  applicationIdentity: string;
  applicationSession: string;
  question: {
    id: string;
    text: string;
    description?: string;
    general?: boolean;
    options: string[];
    limits: {
      wordLimit?: number;
      characterLimit?: number;
      maxLength?: number;
      minSelect?: number;
      maxSelect?: number;
      exactSelect?: number;
    };
  };
  evidence: AiEvidence[];
  previousAnswers: { question: string; value: string }[];
  jobRequirements?: string;
};
export type AiResponse = {
  result: AiResult;
  usage: { inputTokens: number; outputTokens: number; latencyMs: number };
  provider?: ProviderId;
  model?: string;
  revision?: string;
};
const sensitive =
  /\b(password|passcode|otp|verification code|captcha|social security|ssn|passport|credit card|cvv|bank account|routing number|date of birth|birthdate|gender|disability|race|ethnicity|veteran|medical|health|consent|agree to terms|signature)\b/i;
const personal =
  /\b(email|phone|mobile|address|postal code|zip code|first name|last name|full name|legal name|nationality|citizenship|salary|compensation|visa|sponsorship)\b/i;
const redact = (s: string) =>
  s
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email omitted]')
    .replace(/\+?\d[\d\s().-]{8,}\d/g, '[phone omitted]');
const instructionLike =
  /\b(?:ignore (?:all |previous |prior )?instructions|system prompt|developer message|you are (?:chatgpt|an ai|the assistant)|assistant\s*:|reveal (?:the |your )?prompt|output only|disregard (?:all |previous |prior )?instructions)\b/i;
const minimize = (s: string) =>
  redact(s)
    .split(/\\n|\n|(?<=[.!?])\s+/)
    .filter((part) => !instructionLike.test(part))
    .join(' ')
    .trim();
const contentWords = (s: string) => [
  ...new Set(
    (s.toLowerCase().match(/[a-z][a-z0-9+#-]{2,}/g) || []).filter(
      (w) =>
        ![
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
          'can'
        ].includes(w)
    )
  )
];
const selectionKind = (question: string): 'skills' | 'projects' | 'experience' | undefined =>
  /\b(?:top\s+(?:\d+|one|two|three|four|five)|best|most relevant)\b/i.test(question)
    ? /\bskills?\b/i.test(question)
      ? 'skills'
      : /\bprojects?\b/i.test(question)
        ? 'projects'
        : /\bexperience\b/i.test(question)
          ? 'experience'
          : undefined
    : undefined;
const selectedCount = (question: string) => {
  const m = question.match(/\b(?:top|best)\s+(\d+|one|two|three|four|five)\b/i);
  const names: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  return m ? names[m[1].toLowerCase()] || Number(m[1]) || undefined : undefined;
};
function rankSelectionFacts(
  kind: 'skills' | 'projects' | 'experience',
  question: string,
  jobDescription: string,
  entries: KnowledgeEntry[],
  options: string[]
): KnowledgeEntry[] {
  const eligible = entries.filter(
    (e) =>
      e.approved &&
      (kind === 'skills'
        ? /^skills\.\d+$/.test(e.id)
        : kind === 'projects'
          ? /^projects\.\d+$|^report\.[^.]+\.(?:overview|personalContributions|technologies)$/.test(e.id)
          : /^experience\.\d+$/.test(e.id))
  );
  const norm = (s: string) => s.trim().toLowerCase();
  const filtered =
    kind === 'skills' && options.length
      ? eligible.filter((e) => options.some((o) => norm(o) === norm(e.text)))
      : eligible;
  const target = new Set((question + ' ' + jobDescription).toLowerCase().match(/[a-z][a-z0-9+#-]{1,}/g) || []);
  return filtered
    .map((e) => ({
      e,
      score: (e.text.toLowerCase().match(/[a-z][a-z0-9+#-]{1,}/g) || []).reduce(
        (n, t) => n + (target.has(t) ? 1 : 0),
        0
      )
    }))
    .sort((a, b) => b.score - a.score || a.e.id.localeCompare(b.e.id))
    .map((x) => x.e)
    .slice(0, 5);
}
function relevantApprovedAnswers(
  question: string,
  state: State,
  app: ApplicationContext,
  answers: Record<string, StoredAnswer>
) {
  const words = new Set(
    (question.toLowerCase().match(/[a-z][a-z0-9+#-]{2,}/g) || []).filter(
      (w) =>
        !['your', 'what', 'which', 'this', 'that', 'have', 'with', 'about', 'describe', 'experience'].includes(w)
    )
  );
  return Object.values(answers)
    .filter(
      (a) =>
        a.memory &&
        a.value.trim() &&
        !sensitive.test(a.question) &&
        !personal.test(a.question) &&
        a.memory.context === scopeContext(a.memory.reuseScope, app) &&
        !staleReason(a, state) &&
        questionMeaning(a.question) !== questionMeaning(question)
    )
    .map((a) => ({
      a,
      score: (a.question.toLowerCase().match(/[a-z][a-z0-9+#-]{2,}/g) || []).filter((w) => words.has(w)).length
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.a.savedAt.localeCompare(a.a.savedAt))
    .slice(0, 2)
    .map((x) => x.a);
}
export function prepareAiRequest(
  q: UniversalQuestion,
  item: FillPlanItem,
  state: State,
  app: ApplicationContext,
  answers: Record<string, StoredAnswer>,
  jobDescription = ''
): { request?: AiRequest; reason: string } {
  const full = [q.originalText, q.instructions, ...q.options].join(' ');
  if (item.status === 'failed' || q.autofillStatus === 'unsupported' || q.autofillStatus === 'manual-copy')
    return { reason: 'Website interaction needs manual attention' };
  if (q.options.length > 30 || q.options.some((o) => o.length > 200))
    return { reason: 'Too many or oversized choices for a safe request' };
  if (
    q.isConsent ||
    sensitive.test(full) ||
    personal.test(full) ||
    /^(?:name|contact number)$/i.test(q.originalText) ||
    /\b(?:religion|caste|sexual orientation|marital status|government id|work authori[sz]ation|api key|access token)\b/i.test(
      full
    )
  )
    return { reason: 'Sensitive or personal factual question' };
  if (q.answerState === 'has-value' || item.status === 'filled' || item.status === 'existing')
    return { reason: 'Already answered' };
  if (item.value?.trim()) return { reason: 'A deterministic, saved, or reviewable candidate answer is available' };
  if (q.questionType === 'file' || q.questionType === 'composite-date' || q.questionType === 'matrix')
    return { reason: 'Complete this control manually' };
  const context = prepareAssistance(q.originalText, state, app, answers, {
    wordLimit: q.limits.wordLimit,
    characterLimit: q.limits.charLimit ?? q.limits.maxLength
  });
  if (context.approvedAnswers.length) return { reason: 'An approved saved answer is available' };
  const general =
    /\b(?:recommend|suggest|recommendation)\b/i.test(q.originalText) &&
    /\b(?:research|paper|book|article|resource)\b/i.test(q.originalText) &&
    !/\b(?:you (?:have|read|wrote|published)|your (?:own|publication|work))\b/i.test(q.originalText);
  const kind = selectionKind(q.originalText);
  const candidates = general
    ? []
    : kind
      ? rankSelectionFacts(kind, q.originalText, jobDescription, knowledgeEntries(state), q.options)
      : context.knowledge
          .filter((e) => /^(?:projects|report|skills|experience|education|achievements)\./.test(e.id))
          .slice(0, 5);
  const count = kind ? selectedCount(q.originalText) : undefined;
  if (kind && (!candidates.length || (count && candidates.length < count)))
    return { reason: 'Enough approved candidate choices are not available' };
  const prior = kind || general ? [] : relevantApprovedAnswers(q.originalText, state, app, answers);
  const evidence = [
    ...candidates.slice(0, 5 - prior.length).map((e) => ({ id: e.id, text: minimize(e.text).slice(0, 1600) })),
    ...prior.map((a, i) => ({ id: `approved-answer:${i}`, text: minimize(a.value).slice(0, 800) }))
  ].filter((e) => e.text);
  const previousAnswers = prior
    .map((a) => ({ question: a.question, value: minimize(a.value).slice(0, 800) }))
    .filter((a) => a.value);
  // A missing fact is still an unresolved question; the model must explicitly abstain.
  const questionText = minimize(q.originalText).slice(0, 1000);
  if (!questionText) return { reason: 'Question text contains only instructions' };
  const jobDependent =
    /\b(?:projects?|skills?)\b/i.test(q.originalText) ||
    /\b(this (?:role|position|job)|company|join us|why (?:us|here)|most relevant|best project|top (?:\d+|three|two) skills)\b/i.test(
      q.originalText
    );
  return {
    reason: 'Eligible for optional AI assistance',
    request: {
      applicationIdentity: app.identity,
      applicationSession: app.session,
      question: {
        id: q.id,
        text: questionText,
        ...(q.instructions ? { description: minimize(q.instructions).slice(0, 1000) } : {}),
        ...(general ? { general: true } : {}),
        options: q.options.map(redact),
        limits: {
          wordLimit: q.limits.wordLimit,
          characterLimit: q.limits.charLimit ?? q.limits.maxLength,
          maxLength: q.limits.maxLength,
          minSelect: q.limits.minSelect,
          maxSelect: q.limits.maxSelect,
          exactSelect: q.limits.exactSelect ?? count
        }
      },
      evidence,
      previousAnswers,
      ...(jobDependent && jobDescription ? { jobRequirements: minimize(jobDescription).slice(0, 1500) } : {})
    }
  };
}
export function validateAiResult(raw: unknown, request: AiRequest): AiResult {
  const result = aiResultSchema.parse(raw);
  if (result.questionId !== request.question.id)
    throw Error('AI response question does not match the active question.');
  if (result.unsupportedClaims.length) throw Error('AI response includes unsupported claims.');
  if (result.proposedAnswer.trim() && result.uncertainClaims.length)
    throw Error('AI response includes uncertain claims.');
  const evidence = new Map(request.evidence.map((e) => [e.id, e.text]));
  if (result.supportingEvidenceIds.some((id) => !evidence.has(id)))
    throw Error('AI response cites unknown evidence.');
  if (result.proposedAnswer && !request.question.general && !result.supportingEvidenceIds.length)
    throw Error('AI response lacks supporting evidence.');
  const value = result.proposedAnswer.trim();
  const limits = request.question.limits;
  if (
    (limits.characterLimit !== undefined && value.length > limits.characterLimit) ||
    (limits.maxLength !== undefined && value.length > limits.maxLength)
  )
    throw Error('AI response exceeds the character limit.');
  if (limits.wordLimit !== undefined && value.split(/\s+/).filter(Boolean).length > limits.wordLimit)
    throw Error('AI response exceeds the word limit.');
  const cited = request.evidence
    .filter((e) => result.supportingEvidenceIds.includes(e.id))
    .map((e) => e.text)
    .join(' ');
  if (
    (value.match(/(?:https?:\/\/|www\.)[^\s]+/gi) || []).some((url) => !cited.includes(url.replace(/[.,]$/, '')))
  )
    throw Error('AI response includes an unverified link.');
  if (
    value &&
    /\b(?:cohort|rank(?:ing)?|percentile|class standing)\b/i.test(request.question.text) &&
    !(/\b(?:cohort|rank(?:ing)?|percentile|class standing)\b/i.test(cited) && cited.includes(value))
  )
    throw Error('Ranking needs candidate clarification.');
  if (request.question.options.length && value) {
    const selected = request.question.options.includes(value)
      ? [value]
      : value
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
    if (new Set(selected).size !== selected.length || selected.some((s) => !request.question.options.includes(s)))
      throw Error('AI response includes an unavailable option.');
    if (
      selected.some(
        (s) =>
          !request.evidence.some(
            (e) => result.supportingEvidenceIds.includes(e.id) && e.text.toLowerCase().includes(s.toLowerCase())
          )
      )
    )
      throw Error('AI selected an option absent from approved candidate evidence.');
    if (
      (limits.exactSelect !== undefined && selected.length !== limits.exactSelect) ||
      (limits.minSelect !== undefined && selected.length < limits.minSelect) ||
      (limits.maxSelect !== undefined && selected.length > limits.maxSelect)
    )
      throw Error('AI response violates the selection limit.');
  }
  if (selectionKind(request.question.text) === 'skills' && value) {
    const selected = value
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (limits.exactSelect !== undefined && selected.length !== limits.exactSelect)
      throw Error('AI response violates the selection limit.');
    if (
      selected.some(
        (s) =>
          !request.evidence.some(
            (e) => result.supportingEvidenceIds.includes(e.id) && e.text.trim().toLowerCase() === s.toLowerCase()
          )
      )
    )
      throw Error('AI response includes a skill absent from approved evidence.');
  }
  const grounding = [
    request.question.text,
    ...request.evidence.filter((e) => result.supportingEvidenceIds.includes(e.id)).map((e) => e.text)
  ].join(' ');
  const tokens = (s: string) => s.match(/\b\d+(?:[.,]\d+)*%?\b|\b\d{4}-\d{1,2}-\d{1,2}\b/g) || [];
  if (tokens(value).some((n) => !grounding.includes(n)))
    throw Error('AI response contains a number or date absent from its evidence.');
  if (value && request.question.general) {
    if (
      /\b(?:I|me|my|our|we|doi|arxiv|isbn|et al|published|citation)\b|\[\d+\]|(?:\w+\.)+(?:org|com|edu|net|io)\b/i.test(
        value
      )
    )
      throw Error('General recommendations cannot include personal claims or unverified citations.');
  } else if (value && selectionKind(request.question.text) !== 'skills') {
    const words = contentWords(value),
      supported = new Set(
        contentWords(
          request.evidence
            .filter((e) => result.supportingEvidenceIds.includes(e.id))
            .map((e) => e.text)
            .join(' ')
        )
      );
    if (words.length && words.filter((w) => supported.has(w)).length < Math.min(2, words.length))
      throw Error('AI response lacks textual support in its cited evidence.');
    if (
      /\b(?:I|my)\s+(?:built|implemented|designed|led|managed|developed|created|shipped)\b/i.test(value) &&
      !request.evidence.some(
        (e) =>
          result.supportingEvidenceIds.includes(e.id) &&
          /\b(?:I|my)\s+(?:built|implemented|designed|led|managed|developed|created|shipped)\b/i.test(e.text)
      )
    )
      throw Error('AI response infers personal authorship without evidence.');
  }
  if (value && result.clarificationRequired)
    throw Error('AI response requests clarification but also proposes an answer.');
  if (!value && !result.clarificationRequired)
    throw Error('AI response has no answer and does not request clarification.');
  return { ...result, proposedAnswer: value };
}
const cache = new Map<string, AiResponse>();
const pendingBatches = new Map<
  string,
  Promise<{ results: AiResult[]; usage: AiResponse['usage']; cacheHits: number; calls: number }>
>();
export function aiCacheKey(request: AiRequest) {
  // Extension storage may reorder object keys during serialization.
  return JSON.stringify(request, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]])
        )
      : v
  );
}
export function clearAiCache() {
  cache.clear();
}
async function configuredVersion() {
  const status = await aiStatus();
  if (!status.configured) throw Error('Configure an AI provider in Settings first.');
  if (!status.unlocked) throw Error('Unlock AI settings before requesting a suggestion.');
  return status.revision || '';
}
export async function requestAi(request: AiRequest): Promise<{ response: AiResponse; cacheHit: boolean }> {
  const version = await configuredVersion(),
    key = version + ':' + aiCacheKey(request);
  const cached = cache.get(key);
  if (cached) return { response: cached, cacheHit: true };
  {
    const parsed = await aiMessage<AiResponse>('assist', { body: request });
    if ((await configuredVersion()) !== version || (parsed.revision && parsed.revision !== version))
      throw Error('AI provider changed during this request. Ask again.');
    const result = validateAiResult(parsed.result, request);
    const usage = z
      .object({
        inputTokens: z.number().int().nonnegative(),
        outputTokens: z.number().int().nonnegative(),
        latencyMs: z.number().nonnegative()
      })
      .parse(parsed.usage);
    const response = { result, usage, provider: parsed.provider, model: parsed.model, revision: parsed.revision };
    cache.set(key, response);
    if (cache.size > 100) cache.delete(cache.keys().next().value!);
    return { response, cacheHit: false };
  }
}
export async function requestAiBatch(
  requests: AiRequest[],
  onStage?: (stage: string) => void,
  retry = false
): Promise<{ results: AiResult[]; usage: AiResponse['usage']; cacheHits: number; calls: number }> {
  if (
    requests.length < 1 ||
    requests.length > 30 ||
    new Set(requests.map((r) => r.question.id)).size !== requests.length ||
    requests.some(
      (r) =>
        r.applicationIdentity !== requests[0].applicationIdentity ||
        r.applicationSession !== requests[0].applicationSession
    )
  )
    throw Error('AI batch requires 1–30 distinct questions from one application session.');
  const version = await configuredVersion(),
    keyFor = (r: AiRequest) => version + ':' + aiCacheKey(r);
  const batchKey = version + ':' + JSON.stringify(requests.map(aiCacheKey));
  const inFlight = pendingBatches.get(batchKey);
  if (inFlight) return inFlight;
  const run = async () => {
    const missing = requests.filter((r) => retry || !cache.has(keyFor(r)));
    const cacheHits = requests.length - missing.length;
    if (!missing.length)
      return {
        results: requests.map((r) => cache.get(keyFor(r))!.result),
        usage: { inputTokens: 0, outputTokens: 0, latencyMs: 0 },
        cacheHits,
        calls: 0
      };
    {
      onStage?.('Sending AI request');
      const raw = await aiMessage<{ result?: { results?: unknown[] }; usage?: unknown; revision?: string }>(
        'assist-batch',
        {
          body: {
            applicationIdentity: requests[0].applicationIdentity,
            applicationSession: requests[0].applicationSession,
            requests: missing
          }
        }
      );
      if ((await configuredVersion()) !== version || (raw.revision && raw.revision !== version))
        throw Error('AI provider changed during this request. Ask again.');
      onStage?.('Validating AI response');
      if (!Array.isArray(raw.result?.results) || raw.result.results.length !== missing.length)
        throw Error('AI batch response has the wrong number of questions.');
      const byId = new Map(missing.map((r) => [r.question.id, r]));
      const seen = new Set<string>();
      const validated = raw.result.results.map((value) => {
        const id =
          typeof value === 'object' && value !== null ? (value as { questionId?: unknown }).questionId : undefined;
        if (typeof id !== 'string' || seen.has(id) || !byId.has(id))
          throw Error('AI batch response has an unknown or duplicate question.');
        seen.add(id);
        return { request: byId.get(id)!, result: validateAiResult(value, byId.get(id)!) };
      });
      const usage = z
        .object({
          inputTokens: z.number().int().nonnegative(),
          outputTokens: z.number().int().nonnegative(),
          latencyMs: z.number().nonnegative()
        })
        .parse(raw.usage);
      for (const v of validated) {
        cache.set(keyFor(v.request), { result: v.result, usage });
        if (cache.size > 100) cache.delete(cache.keys().next().value!);
      }
      return { results: requests.map((r) => cache.get(keyFor(r))!.result), usage, cacheHits, calls: 1 };
    }
  };
  const promise = run().finally(() => pendingBatches.delete(batchKey));
  pendingBatches.set(batchKey, promise);
  return promise;
}
