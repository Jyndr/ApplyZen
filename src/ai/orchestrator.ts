import { papers } from './general-knowledge';
import { requestsLink } from './answer-context';
import { z } from 'zod';
import { evidenceScope, focusedText, needsResumeContext } from './answer-context';
import type { Source } from '../features/profile/candidate-model';
import { DEFAULT_MAX_AI_REQUESTS_PER_APP, normalizeMaxAiRequests } from '../storage/settings-repository';
import { validateAiResult, type AiEvidence, type AiRequest } from './answer-assistance';
import {
  answerInstructions,
  answerSchema,
  batchCompactedInstructions,
  batchSchema,
  batchWithResumeInstructions,
  batchWithResumeSchema,
  resumeInstructions,
  resumeSchema
} from './contract';
import { generateAi } from './provider-manager';
import {
  getResumeIntelligence,
  minimizeResumeText,
  resumeIntelligenceEntries,
  saveResumeIntelligence,
  truncateResumeText,
  validateResumeResult
} from './resume-interpretation';

const APP_QUOTA_KEY = 'applypilotAiAppQuota';
const MAX_TRACKED_APPS = 200;
let appQuotaQueue: Promise<void> = Promise.resolve();
const pendingResumeHashes = new Map<string, Promise<unknown>>();

const text = (max: number) => z.string().min(1).max(max);
const requestSchema = z
  .object({
    fieldScope: text(1000).optional(),
    resumeHash: text(128).optional(),
    applicationIdentity: text(1000),
    applicationSession: z.string().max(1000),
    question: z
      .object({
        id: text(200),
        text: text(4000),
        description: z.string().max(2000).optional(),
        general: z.boolean().optional(),
        options: z.array(text(200)).max(30),
        limits: z
          .object({
            minWords: z.number().int().positive().optional(),
            wordLimit: z.number().int().positive().optional(),
            characterLimit: z.number().int().positive().optional(),
            maxLength: z.number().int().positive().optional(),
            minSelect: z.number().int().nonnegative().optional(),
            maxSelect: z.number().int().nonnegative().optional(),
            exactSelect: z.number().int().nonnegative().optional()
          })
          .strict()
      })
      .strict(),
    evidence: z.array(z.object({ id: text(200), text: text(1600) }).strict()).max(5),
    previousAnswers: z.array(z.object({ question: text(1000), value: text(800) }).strict()).max(2),
    jobRequirements: z.string().max(1500).optional()
  })
  .strict();
const resumeRequestSchema = z.object({ sourceId: text(200), text: text(10000) }).strict();
const batchResumeSchema = z
  .object({
    sourceId: text(200),
    hash: text(128),
    text: text(200000)
  })
  .strict();
const sensitive =
  /\b(password|passcode|otp|verification code|captcha|social security|ssn|passport|credit card|cvv|bank account|routing number|date of birth|birthdate|gender|disability|race|ethnicity|veteran|medical|health|consent|agree to terms|signature|email|phone|mobile|address|postal code|zip code|first name|last name|full name|legal name|nationality|citizenship|salary|compensation|visa|sponsorship)\b/i;

function checkedRequest(raw: unknown): AiRequest {
  const request = requestSchema.parse(raw);
  if (
    JSON.stringify(request).length > 15000 ||
    sensitive.test(
      [request.question.text, request.question.description, ...request.question.options].join(' ')
    ) ||
    new Set(request.evidence.map((e) => e.id)).size !== request.evidence.length
  )
    throw Error('AI request is invalid or sensitive.');
  return request;
}

async function readAppSettings(): Promise<{ pageAiConsent?: boolean; maxPerApp: number }> {
  const settings = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as
    | { pageAiConsent?: boolean; maxAiRequestsPerApplication?: number }
    | undefined;
  return {
    pageAiConsent: settings?.pageAiConsent === true,
    maxPerApp: normalizeMaxAiRequests(
      settings?.maxAiRequestsPerApplication ?? DEFAULT_MAX_AI_REQUESTS_PER_APP
    )
  };
}

async function checkAppQuota(applicationId: string, limit: number): Promise<boolean> {
  const raw =
    ((await chrome.storage.local.get(APP_QUOTA_KEY))[APP_QUOTA_KEY] as
      | Record<string, { count: number; updatedAt: number }>
      | undefined) || {};
  return (raw[applicationId]?.count || 0) < limit;
}

async function recordAppQuotaUse(applicationId: string): Promise<void> {
  const work = appQuotaQueue.then(async () => {
    const raw =
      ((await chrome.storage.local.get(APP_QUOTA_KEY))[APP_QUOTA_KEY] as
        | Record<string, { count: number; updatedAt: number }>
        | undefined) || {};
    raw[applicationId] = { count: (raw[applicationId]?.count || 0) + 1, updatedAt: Date.now() };
    const keys = Object.keys(raw);
    if (keys.length > MAX_TRACKED_APPS) {
      keys
        .sort((a, b) => (raw[a]?.updatedAt || 0) - (raw[b]?.updatedAt || 0))
        .slice(0, keys.length - MAX_TRACKED_APPS)
        .forEach((old) => delete raw[old]);
    }
    await chrome.storage.local.set({ [APP_QUOTA_KEY]: raw });
  });
  appQuotaQueue = work.catch(() => {});
  await work;
}

export function compactBatchInput(
  requests: AiRequest[],
  _applicationId: string,
  _pageId: string,
  resumeText?: string
) {
  const distinctJobReqs = [...new Set(requests.map((r) => r.jobRequirements || '').filter(Boolean))];
  const sharedJobReq = distinctJobReqs.length === 1 ? distinctJobReqs[0] : undefined;
  const counts = new Map<string, number>();
  const textsById = new Map<string, Set<string>>();
  for (const r of requests) {
    for (const e of r.evidence) {
      let set = textsById.get(e.id);
      if (!set) {
        set = new Set<string>();
        textsById.set(e.id, set);
      }
      set.add(e.text);
      counts.set(e.id, (counts.get(e.id) || 0) + 1);
    }
  }
  const sharedEvidence: AiEvidence[] = [];
  const sharedSeen = new Set<string>();
  for (const r of requests) {
    for (const e of r.evidence) {
      if (counts.get(e.id)! > 1 && textsById.get(e.id)?.size === 1 && !sharedSeen.has(e.id)) {
        sharedSeen.add(e.id);
        sharedEvidence.push({ id: e.id, text: e.text });
      }
    }
  }
  const questions = requests.map((r) => {
    const evidenceIds: string[] = [];
    const inlineEvidence: AiEvidence[] = [];
    for (const e of r.evidence) {
      if (sharedSeen.has(e.id)) evidenceIds.push(e.id);
      else inlineEvidence.push(e);
    }
    return {
      question: {
        ...r.question,
        options: r.question.options.length ? r.question.options : undefined,
        limits: Object.values(r.question.limits).some((v) => v !== undefined) ? r.question.limits : undefined
      },
      ...(evidenceIds.length ? { evidenceIds } : {}),
      ...(inlineEvidence.length ? { evidence: inlineEvidence } : {}),
      ...(r.previousAnswers.length ? { previousAnswers: r.previousAnswers } : {}),
      ...(sharedJobReq
        ? r.jobRequirements === sharedJobReq
          ? { jobDependent: true }
          : {}
        : r.jobRequirements
          ? { jobRequirements: r.jobRequirements }
          : {})
    };
  });
  return {
    ...(requests.some(
      (r) => r.question.general && requestsLink([r.question.text, r.question.description].join(' '))
    )
      ? { references: Object.fromEntries(papers) }
      : {}),
    ...(sharedJobReq ? { jobRequirements: sharedJobReq } : {}),
    ...(sharedEvidence.length ? { evidence: sharedEvidence } : {}),
    ...(resumeText ? { resumeText } : {}),
    questions
  };
}

export async function assist(raw: unknown) {
  const request = checkedRequest(raw);
  const { maxPerApp } = await readAppSettings();
  if (!(await checkAppQuota(request.applicationIdentity, maxPerApp)))
    throw Error(
      `AI request limit (${maxPerApp}) reached for this application. Continue manually or adjust the limit in Settings.`
    );
  const generated = await generateAi(
    {
      instructions: answerInstructions,
      input: {
        question: request.question,
        evidence: request.evidence,
        previousAnswers: request.previousAnswers,
        jobRequirements: request.jobRequirements || ''
      },
      schema: answerSchema,
      schemaName: 'applypilot_assistance',
      maxOutputTokens: 700
    },
    request.applicationIdentity
  );
  await recordAppQuotaUse(request.applicationIdentity);
  return {
    result: validateAiResult(generated.value, request),
    usage: generated.usage,
    provider: generated.provider,
    model: generated.model,
    revision: generated.revision
  };
}

async function runAssistBatch(raw: unknown) {
  const { pageAiConsent, maxPerApp } = await readAppSettings();
  if (!pageAiConsent) throw Error('Automatic AI consent required.');
  const parsed = z
    .object({
      applicationIdentity: text(1000),
      applicationSession: z.string().max(1000),
      requests: z.array(z.unknown()).min(1).max(30),
      resume: batchResumeSchema.optional()
    })
    .strict()
    .parse(raw);
  if (JSON.stringify(parsed.requests).length > 150000) throw Error('AI batch is too large.');
  const requests = parsed.requests.map(checkedRequest);
  if (
    requests.some(
      (r) =>
        r.applicationIdentity !== parsed.applicationIdentity ||
        r.applicationSession !== parsed.applicationSession ||
        r.resumeHash !== requests[0].resumeHash ||
        (parsed.resume && r.resumeHash && parsed.resume.hash !== r.resumeHash)
    ) ||
    new Set(requests.map((r) => r.question.id)).size !== requests.length
  )
    throw Error('AI batch context mismatch.');

  let resumeBootstrap:
    | { sourceId: string; hash: string; minimizedText: string; truncated: boolean }
    | undefined;
  if (parsed.resume) {
    const existingIntel = await getResumeIntelligence(parsed.resume.hash, parsed.resume.text);
    if (!existingIntel) {
      const minimized = minimizeResumeText(parsed.resume.text);
      if (minimized) {
        const bounded = truncateResumeText(minimized);
        resumeBootstrap = {
          sourceId: parsed.resume.sourceId,
          hash: parsed.resume.hash,
          minimizedText: bounded.text,
          truncated: bounded.truncated
        };
      }
    }
  }

  if (!(await checkAppQuota(parsed.applicationIdentity, maxPerApp)))
    throw Error(
      `AI request limit (${maxPerApp}) reached for this application. Continue manually or adjust the limit in Settings.`
    );

  const generated = await generateAi(
    {
      instructions: resumeBootstrap ? batchWithResumeInstructions : batchCompactedInstructions,
      input: compactBatchInput(
        requests,
        parsed.applicationIdentity,
        parsed.applicationSession,
        resumeBootstrap?.minimizedText
      ),
      schema: resumeBootstrap ? batchWithResumeSchema : batchSchema,
      schemaName: 'applypilot_batch',
      maxOutputTokens: resumeBootstrap
        ? Math.min(12000, Math.max(3200, requests.length * 700 + 1800))
        : Math.min(12000, Math.max(2400, requests.length * 700))
    },
    parsed.applicationIdentity
  );
  await recordAppQuotaUse(parsed.applicationIdentity);

  const rawObject =
    generated.value && typeof generated.value === 'object' && !Array.isArray(generated.value)
      ? (generated.value as Record<string, unknown>)
      : undefined;
  if (!rawObject) throw Error('AI batch response is malformed.');

  let resumeIntelligenceSaved = false;
  let resumeIntelligenceWarning: string | undefined;
  let freshIntelEvidence: AiEvidence[] = [];
  const aliases = new Map<string, string>();

  if (resumeBootstrap) {
    if (rawObject.resumeIntelligence !== undefined) {
      try {
        const source = {
          id: resumeBootstrap.sourceId,
          hash: resumeBootstrap.hash,
          text: resumeBootstrap.minimizedText,
          normalizedText: resumeBootstrap.minimizedText
        } as Source;
        const validatedResume = validateResumeResult(rawObject.resumeIntelligence, source);
        const record = {
          version: 1 as const,
          hash: resumeBootstrap.hash,
          sourceId: resumeBootstrap.sourceId,
          result: validatedResume,
          truncated: resumeBootstrap.truncated || undefined,
          createdAt: new Date().toISOString(),
          provider: generated.provider,
          model: generated.model,
          revision: generated.revision
        };
        // Only a validated, non-uncertain field can alias its own grouped resume entry.
        for (const fact of validatedResume.facts) {
          const parts = fact.path.split('.');
          if (!fact.uncertain && parts.length === 3)
            aliases.set(
              'resume-intel:' + fact.path.toLowerCase(),
              'resume-intel:' + parts.slice(0, 2).join('.')
            );
        }
        await saveResumeIntelligence(record);
        resumeIntelligenceSaved = true;
        freshIntelEvidence = resumeIntelligenceEntries(record).map((e) => ({ id: e.id, text: e.text }));
      } catch (err) {
        resumeIntelligenceWarning =
          err instanceof Error && err.name === 'Error'
            ? err.message
            : 'Resume intelligence could not be validated.';
      }
    } else {
      resumeIntelligenceWarning = 'Resume intelligence was not returned by the provider.';
    }
  }

  const values = z.array(z.unknown()).max(60).parse(rawObject.results);
  const byId = new Map<string, unknown>();
  for (const value of values) {
    const id = value && typeof value === 'object' && 'questionId' in value ? value.questionId : undefined;
    if (typeof id === 'string') byId.set(id, byId.has(id) ? undefined : value);
  }
  const supplementalEvidence: Record<string, AiEvidence[]> = {};
  const results = requests.map((req) => {
    const id = req.question.id;
    const value = byId.get(id);
    if (!value)
      return {
        questionId: id,
        proposedAnswer: '' as const,
        validationError: 'Missing or duplicate answer for this question.'
      };
    try {
      const scope = evidenceScope(req.question.text);
      const supplemental = needsResumeContext(req)
        ? freshIntelEvidence
            .filter((e) => scope !== 'projects' || e.id.startsWith('resume-intel:projects.'))
            .map((e) => ({
              id: e.id,
              text: focusedText(e, [req.question.text, req.question.description].join(' '))
            }))
            .filter((e) => e.text)
        : [];
      const validated = validateAiResult(value, req, supplemental, aliases);
      if (supplemental.length && validated.supportingEvidenceIds.length) {
        const existingIds = new Set(req.evidence.map((e) => e.id));
        const citedFresh = supplemental.filter(
          (e) => validated.supportingEvidenceIds.includes(e.id) && !existingIds.has(e.id)
        );
        if (citedFresh.length) supplementalEvidence[id] = citedFresh;
      }
      return validated;
    } catch (err) {
      const reason =
        err instanceof Error && err.name === 'Error' && err.message
          ? err.message
          : 'AI returned an invalid answer format.';
      return { questionId: id, proposedAnswer: '' as const, validationError: reason };
    }
  });
  return {
    result: { results },
    ...(Object.keys(supplementalEvidence).length ? { supplementalEvidence } : {}),
    ...(resumeIntelligenceSaved ? { resumeIntelligenceSaved: true } : {}),
    ...(resumeIntelligenceWarning ? { resumeIntelligenceWarning } : {}),
    usage: generated.usage,
    provider: generated.provider,
    model: generated.model,
    revision: generated.revision
  };
}

export async function assistBatch(raw: unknown) {
  const hash =
    raw && typeof raw === 'object' && 'resume' in raw && raw.resume && typeof raw.resume === 'object'
      ? (raw.resume as { hash?: unknown }).hash
      : undefined;
  if (typeof hash === 'string' && hash) {
    while (pendingResumeHashes.has(hash)) {
      await pendingResumeHashes.get(hash)!.catch(() => {});
    }
    const promise = runAssistBatch(raw).finally(() => {
      if (pendingResumeHashes.get(hash) === promise) pendingResumeHashes.delete(hash);
    });
    pendingResumeHashes.set(hash, promise);
    return promise;
  }
  return runAssistBatch(raw);
}

export async function interpretResume(raw: unknown) {
  const request = resumeRequestSchema.parse(raw);
  const generated = await generateAi(
    {
      instructions: resumeInstructions,
      input: { resumeText: request.text },
      schema: resumeSchema,
      schemaName: 'applypilot_resume',
      maxOutputTokens: 1800
    },
    `resume:${request.sourceId}`
  );
  const source = { id: request.sourceId, text: request.text, normalizedText: request.text } as Source;
  return {
    result: validateResumeResult(generated.value, source),
    usage: generated.usage,
    provider: generated.provider,
    model: generated.model,
    revision: generated.revision
  };
}
