import { answerBudget, deliverable } from './deliverable';
import { isAcademicIdentifier } from '../core/questions/application-facts';
import { papers } from './general-knowledge';
import { questionKind } from './question-policy';
import { requestsLink } from './answer-context';
import { z } from 'zod';
import { evidenceScope, focusedText, needsResumeContext } from './answer-context';
import type { Source } from '../features/profile/candidate-model';
import { DEFAULT_MAX_AI_REQUESTS_PER_APP, normalizeMaxAiRequests } from '../storage/settings-repository';
import { validateAiResult, type AiEvidence, type AiRequest } from './answer-assistance';
import {
  aiFirstBatchSchema,
  aiFirstBatchWithResumeSchema,
  aiFirstBatchWithResumeInstructions,
  aiFirstInstructions,
  answerInstructions,
  answerSchema,
  batchCompactedInstructions,
  batchSchema,
  batchWithResumeInstructions,
  batchWithResumeSchema,
  resumeInstructions,
  resumeSchema
} from './contract';
import { repairAndValidateAiFirstResult, type ValidationStatus } from './ai-first';
import { DIRECT_PII_RE, HARD_SENSITIVE_RE, LEGACY_SENSITIVE_RE, redactSecrets } from './security';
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
        text: text(12000),
        description: z.string().max(6000).optional(),
        general: z.boolean().optional(),
        options: z.array(text(200)).max(30),
        limits: z
          .object({
            minLength: z.number().int().positive().optional(),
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
const resumeRequestSchema = z.object({ sourceId: text(200), text: text(10000), revision: text(128) }).strict();
const batchResumeSchema = z
  .object({
    sourceId: text(200),
    hash: text(128),
    text: text(200000)
  })
  .strict();
function checkedRequest(raw: unknown, aiFirst = false): AiRequest {
  const request = requestSchema.parse(raw);
  const fullQuestion = [request.question.text, request.question.description, ...request.question.options].join(
    ' '
  );
  const blocked = aiFirst
    ? HARD_SENSITIVE_RE.test(fullQuestion) || DIRECT_PII_RE.test(request.question.text)
    : LEGACY_SENSITIVE_RE.test(fullQuestion);
  if (
    JSON.stringify(request).length > 24000 ||
    blocked || isAcademicIdentifier(fullQuestion) ||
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

async function changeAppReservation(applicationId: string, limit: number, change: 1 | -1): Promise<void> {
  const work = appQuotaQueue.then(async () => {
    const raw =
      ((await chrome.storage.local.get(APP_QUOTA_KEY))[APP_QUOTA_KEY] as
        | Record<string, { count: number; updatedAt: number }>
        | undefined) || {};
    if (change === 1 && (raw[applicationId]?.count || 0) >= limit) throw Error('AI request limit (' + limit + ') reached for this application.');
    raw[applicationId] = { count: Math.max(0, (raw[applicationId]?.count || 0) + change), updatedAt: Date.now() };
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

async function generateForApplication(request: Parameters<typeof generateAi>[0], identity: string, limit: number, revision?: string) {
  await changeAppReservation(identity, limit, 1);
  try {
    return await generateAi(request, identity, 1, revision);
  } catch (error) {
    await changeAppReservation(identity, limit, -1);
    throw error;
  }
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
        deliverable: deliverable(r.question),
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
    ...(requests.some((r) => {
      const prompt = [r.question.text, r.question.description].join(' ');
      return r.question.general && (requestsLink(prompt) || questionKind(prompt) === 'reference');
    })
      ? { references: Object.fromEntries(papers), referenceAuthors: { 'https://arxiv.org/abs/1706.03762': 'Ashish Vaswani and colleagues', 'https://arxiv.org/abs/1810.04805': 'Jacob Devlin and colleagues' } }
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
  const generated = await generateForApplication(
    {
      instructions: answerInstructions,
      input: {
        question: request.question,
        evidence: request.evidence,
        previousAnswers: request.previousAnswers,
        jobRequirements: request.jobRequirements || ''
      },
      schema: answerSchema,
      schemaName: 'applyzen_assistance',
      maxOutputTokens: answerBudget(request.question)
    },
    request.applicationIdentity, maxPerApp
  );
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
      resume: batchResumeSchema.optional(),
      aiFirst: z.boolean().optional(),
      appRole: z.string().max(300).optional(),
      revision: text(128).optional()
    })
    .strict()
    .parse(raw);
  const aiFirst = parsed.aiFirst === true;
  if (JSON.stringify(parsed.requests).length > 150000) throw Error('AI batch is too large.');
  const requests = parsed.requests.map((r) => checkedRequest(r, aiFirst));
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

  let calls = 0;
  const beforePost = async () => {
    calls++;
  };
  const generated = await generateForApplication(
    {
      beforePost,
      instructions: aiFirst
        ? resumeBootstrap
          ? aiFirstBatchWithResumeInstructions
          : aiFirstInstructions
        : resumeBootstrap
          ? batchWithResumeInstructions
          : batchCompactedInstructions,
      input: compactBatchInput(
        requests,
        parsed.applicationIdentity,
        parsed.applicationSession,
        resumeBootstrap?.minimizedText
      ),
      schema: aiFirst
        ? resumeBootstrap
          ? aiFirstBatchWithResumeSchema
          : aiFirstBatchSchema
        : resumeBootstrap
          ? batchWithResumeSchema
          : batchSchema,
      schemaName: 'applyzen_batch',
      maxOutputTokens: resumeBootstrap
        ? Math.min(12000, Math.max(3200, requests.reduce((n, r) => n + answerBudget(r.question), 0) + 1800))
        : Math.min(12000, Math.max(2400, requests.reduce((n, r) => n + answerBudget(r.question), 0)))
    },
    parsed.applicationIdentity, maxPerApp, parsed.revision
  );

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
  const qcFailures = new Map<
    string,
    { req: AiRequest; retryHint: string; diagnosticMessage: string; validationStatus: ValidationStatus }
  >();
  const resolvedResults = new Map<string, unknown>();

  const evalItem = (req: AiRequest, rawVal: unknown) => {
    const id = req.question.id;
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
    if (aiFirst) {
      const qc = repairAndValidateAiFirstResult(rawVal, req, supplemental, aliases, parsed.appRole);
      if (qc.ok) {
        if (supplemental.length && qc.value.supportingEvidenceIds.length) {
          const existingIds = new Set(req.evidence.map((e) => e.id));
          const citedFresh = supplemental.filter(
            (e) => qc.value.supportingEvidenceIds.includes(e.id) && !existingIds.has(e.id)
          );
          if (citedFresh.length) supplementalEvidence[id] = citedFresh;
        }
        return { ok: true as const, value: qc.value };
      }
      return { ok: false as const, qc };
    }
    if (!rawVal) {
      return {
        ok: false as const,
        legacyError: 'Missing or duplicate answer for this question.'
      };
    }
    try {
      const validated = validateAiResult(rawVal, req, supplemental, aliases);
      if (supplemental.length && validated.supportingEvidenceIds.length) {
        const existingIds = new Set(req.evidence.map((e) => e.id));
        const citedFresh = supplemental.filter(
          (e) => validated.supportingEvidenceIds.includes(e.id) && !existingIds.has(e.id)
        );
        if (citedFresh.length) supplementalEvidence[id] = citedFresh;
      }
      return { ok: true as const, value: validated };
    } catch (err) {
      const reason =
        err instanceof Error && err.name === 'Error' && err.message
          ? redactSecrets(err.message)
          : 'AI returned an invalid answer format.';
      return { ok: false as const, legacyError: reason };
    }
  };

  for (const req of requests) {
    const id = req.question.id;
    const rawVal = byId.get(id);
    const out = evalItem(req, rawVal);
    if (out.ok) {
      resolvedResults.set(id, out.value);
    } else if (aiFirst && 'qc' in out && out.qc) {
      const qc = out.qc;
      if (qc.needsRetry) {
        qcFailures.set(id, {
          req,
          retryHint: qc.retryHint,
          diagnosticMessage: qc.diagnosticMessage,
          validationStatus: qc.validationStatus
        });
      } else {
        resolvedResults.set(id, {
          questionId: id,
          interpretation: {
            intent: req.question.text.slice(0, 200),
            requiredInformation: [],
            jobDependent: false,
            expectedFormat: req.question.options.length ? 'option' : 'paragraph',
            constraints: []
          },
          proposedAnswer: '',
          answerType: 'unresolved',
          supportingEvidenceIds: [],
          provenance: 'unresolved',
          confidence: 'low',
          unresolvedReason: 'Please add your answer directly.',
          unsupportedClaims: [],
          uncertainClaims: [],
          clarificationRequired: true,
          validationStatus: qc.validationStatus,
          diagnosticMessage: redactSecrets(qc.diagnosticMessage)
        });
      }
    } else {
      resolvedResults.set(id, {
        questionId: id,
        proposedAnswer: '' as const,
        validationError: out.legacyError || 'Missing or duplicate answer for this question.'
      });
    }
  }

  let totalUsage = { ...generated.usage };
  // At most one compact targeted internal correction retry for questions that failed QC.
  if (aiFirst && qcFailures.size > 0 && (await checkAppQuota(parsed.applicationIdentity, maxPerApp))) {
    try {
      const retryEntries = [...qcFailures.values()];
      const retryInput = compactBatchInput(
        retryEntries.map((e) => e.req),
        parsed.applicationIdentity,
        parsed.applicationSession
      );
      const retryInstructions =
        aiFirstInstructions +
        ' INTERNAL CORRECTION PASS: Fix each failed question according to its correctionHint. Return valid JSON with exact questionId and grounded paste-ready answers only.';
      const retryInputWithHints = {
        ...retryInput,
        questions: retryInput.questions.map((qEntry, idx) => ({
          ...qEntry,
          correctionHint: retryEntries[idx].retryHint
        }))
      };
      const retried = await generateForApplication(
        {
          beforePost,
          instructions: retryInstructions,
          input: retryInputWithHints,
          schema: aiFirstBatchSchema,
          schemaName: 'applyzen_batch_retry',
          maxOutputTokens: Math.min(8000, Math.max(1200, retryEntries.reduce((n, e) => n + answerBudget(e.req.question), 0)))
        },
        parsed.applicationIdentity, maxPerApp, generated.revision
      );
          totalUsage = {
        inputTokens: totalUsage.inputTokens + retried.usage.inputTokens,
        outputTokens: totalUsage.outputTokens + retried.usage.outputTokens,
        latencyMs: totalUsage.latencyMs + retried.usage.latencyMs
      };
      const retryObj =
        retried.value && typeof retried.value === 'object' && !Array.isArray(retried.value)
          ? (retried.value as Record<string, unknown>)
          : undefined;
      const retryValues = retryObj && Array.isArray(retryObj.results) ? retryObj.results : [];
      const retryById = new Map<string, unknown>();
      for (const rv of retryValues) {
        const rid = rv && typeof rv === 'object' && 'questionId' in rv ? (rv as { questionId?: unknown }).questionId : undefined;
        if (typeof rid === 'string') retryById.set(rid, retryById.has(rid) ? undefined : rv);
      }
      for (const entry of retryEntries) {
        const rid = entry.req.question.id;
        const retriedRaw = retryById.get(rid);
        if (!retriedRaw) continue;
        const recheck = evalItem(entry.req, retriedRaw);
        if (recheck.ok) {
          resolvedResults.set(rid, {
            ...(recheck.value as Record<string, unknown>),
            qcRepaired: true,
            qcNotes: [
              ...((recheck.value as { qcNotes?: string[] }).qcNotes || []),
              'Corrected automatically via internal quality retry.'
            ].slice(0, 8)
          });
          qcFailures.delete(rid);
        }
      }
    } catch {
      // Never fail the valid answers in the batch if the internal repair retry fails.
    }
  }

  // Any item still unresolved after internal repair + retry becomes a calm user-input item;
  // technical QC reasons remain strictly in diagnosticMessage for Developer diagnostics.
  for (const [id, fail] of qcFailures) {
    resolvedResults.set(id, {
      questionId: id,
      interpretation: {
        intent: fail.req.question.text.slice(0, 200),
        requiredInformation: [],
        jobDependent: false,
        expectedFormat: fail.req.question.options.length ? 'option' : 'paragraph',
        constraints: []
      },
      proposedAnswer: '',
      answerType: 'unresolved',
      supportingEvidenceIds: [],
      provenance: 'unresolved',
      confidence: 'low',
      unresolvedReason: 'Please enter your answer directly.',
      unsupportedClaims: [],
      uncertainClaims: [],
      clarificationRequired: true,
      validationStatus: fail.validationStatus,
      diagnosticMessage: redactSecrets(fail.diagnosticMessage).slice(0, 400)
    });
  }

  const results = requests.map((req) => resolvedResults.get(req.question.id)!);
  return {
    result: { results },
    ...(Object.keys(supplementalEvidence).length ? { supplementalEvidence } : {}),
    ...(resumeIntelligenceSaved ? { resumeIntelligenceSaved: true } : {}),
    ...(resumeIntelligenceWarning ? { resumeIntelligenceWarning } : {}),
    calls,
    usage: totalUsage,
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

function resumeValidationMessage(error: unknown): string {
  if (error instanceof z.ZodError) {
    const first = error.issues[0];
    const path = first?.path?.join('.') || 'response';
    return `Resume output format mismatch at ${path}. Return valid JSON with facts[] (path, non-empty value, verbatim sourceExcerpt, uncertain) and warnings[].`;
  }
  return error instanceof Error && error.message
    ? redactSecrets(error.message).slice(0, 300)
    : 'Resume extraction did not pass validation.';
}

export async function interpretResume(raw: unknown, signal?: AbortSignal) {
  let request: z.infer<typeof resumeRequestSchema>;
  try {
    request = resumeRequestSchema.parse(raw);
  } catch {
    throw Error('This resume request is invalid or too large. Please try importing the file again.');
  }
  const source = { id: request.sourceId, text: request.text, normalizedText: request.text } as Source;
  let generated = await generateAi(
    {
      signal,
      instructions: resumeInstructions,
      input: { resumeText: request.text },
      schema: resumeSchema,
      schemaName: 'applyzen_resume',
      maxOutputTokens: 10000
    },
    `resume:${request.sourceId}`,
    1,
    request.revision
  );
  let totalUsage = { ...generated.usage };
  try {
    return {
      result: validateResumeResult(generated.value, source),
      usage: totalUsage,
      provider: generated.provider,
      model: generated.model,
      revision: generated.revision
    };
  } catch (firstError) {
    const hint = resumeValidationMessage(firstError);
    // One bounded correction retry so minor formatting/placeholder slips recover without weakening validation.
    try {
      const retried = await generateAi(
        {
          signal,
          instructions:
            resumeInstructions +
            ' CORRECTION PASS: Fix the previous validation issue. Do not include email, phone, or [omitted] placeholders. Copy every sourceExcerpt verbatim from resumeText and keep each value inside its excerpt.',
          input: { resumeText: request.text, correctionHint: hint },
          schema: resumeSchema,
          schemaName: 'applyzen_resume_retry',
          maxOutputTokens: 10000
        },
        `resume:${request.sourceId}`,
        1,
        generated.revision
      );
      totalUsage = {
        inputTokens: totalUsage.inputTokens + retried.usage.inputTokens,
        outputTokens: totalUsage.outputTokens + retried.usage.outputTokens,
        latencyMs: totalUsage.latencyMs + retried.usage.latencyMs
      };
      return {
        result: validateResumeResult(retried.value, source),
        usage: totalUsage,
        provider: retried.provider,
        model: retried.model,
        revision: retried.revision
      };
    } catch (retryError) {
      if (retryError instanceof Error && retryError.name === 'ProviderError') throw retryError;
      if (retryError instanceof z.ZodError) {
        throw Error('The AI response did not match the expected resume format. Retry or try another model in Settings.');
      }
      throw Error(
        retryError instanceof Error && retryError.message
          ? redactSecrets(retryError.message)
          : 'The AI response could not be validated. Retry or try another model in Settings.'
      );
    }
  }
}
