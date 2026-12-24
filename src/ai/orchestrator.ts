import { z } from 'zod';
import type { Source } from '../features/profile/candidate-model';
import { validateAiResult, type AiRequest } from './answer-assistance';
import { answerInstructions, answerSchema, batchSchema, resumeInstructions, resumeSchema } from './contract';
import { generateAi } from './provider-manager';
import { validateResumeResult } from './resume-interpretation';

const text = (max: number) => z.string().min(1).max(max);
const requestSchema = z
  .object({
    applicationIdentity: text(1000),
    applicationSession: z.string().max(1000),
    question: z
      .object({
        id: text(200),
        text: text(1000),
        description: z.string().max(1000).optional(),
        general: z.boolean().optional(),
        options: z.array(text(200)).max(30),
        limits: z
          .object({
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
const sensitive =
  /\b(password|passcode|otp|verification code|captcha|social security|ssn|passport|credit card|cvv|bank account|routing number|date of birth|birthdate|gender|disability|race|ethnicity|veteran|medical|health|consent|agree to terms|signature|email|phone|mobile|address|postal code|zip code|first name|last name|full name|legal name|nationality|citizenship|salary|compensation|visa|sponsorship)\b/i;
function checkedRequest(raw: unknown): AiRequest {
  const request = requestSchema.parse(raw);
  if (
    JSON.stringify(request).length > 15000 ||
    sensitive.test([request.question.text, request.question.description, ...request.question.options].join(' ')) ||
    new Set(request.evidence.map((e) => e.id)).size !== request.evidence.length
  )
    throw Error('AI request is invalid or sensitive.');
  return request;
}
export async function assist(raw: unknown) {
  const request = checkedRequest(raw);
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
  return {
    result: validateAiResult(generated.value, request),
    usage: generated.usage,
    provider: generated.provider,
    model: generated.model,
    revision: generated.revision
  };
}
export async function assistBatch(raw: unknown) {
  const settings = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as
    | { pageAiConsent?: boolean }
    | undefined;
  if (!settings?.pageAiConsent) throw Error('Automatic AI consent required.');
  const parsed = z
    .object({
      applicationIdentity: text(1000),
      applicationSession: z.string().max(1000),
      requests: z.array(z.unknown()).min(1).max(30)
    })
    .strict()
    .parse(raw);
  if (JSON.stringify(parsed).length > 150000) throw Error('AI batch is too large.');
  const requests = parsed.requests.map(checkedRequest);
  if (
    requests.some(
      (r) =>
        r.applicationIdentity !== parsed.applicationIdentity || r.applicationSession !== parsed.applicationSession
    ) ||
    new Set(requests.map((r) => r.question.id)).size !== requests.length
  )
    throw Error('AI batch context mismatch.');
  const generated = await generateAi(
    {
      instructions: answerInstructions + ' Return exactly one result per question ID.',
      input: {
        applicationId: parsed.applicationIdentity,
        pageId: parsed.applicationSession,
        questions: requests.map((r) => ({
          question: r.question,
          evidence: r.evidence,
          previousAnswers: r.previousAnswers,
          jobRequirements: r.jobRequirements || ''
        }))
      },
      schema: batchSchema,
      schemaName: 'applypilot_batch',
      maxOutputTokens: Math.min(12000, Math.max(2400, requests.length * 700))
    },
    parsed.applicationIdentity
  );
  const shape = z
    .object({ results: z.array(z.unknown()).length(requests.length) })
    .strict()
    .parse(generated.value);
  const byId = new Map(requests.map((r) => [r.question.id, r])),
    seen = new Set<string>();
  const results = shape.results.map((value) => {
    const id = value && typeof value === 'object' && 'questionId' in value ? value.questionId : undefined;
    if (typeof id !== 'string' || seen.has(id) || !byId.has(id)) throw Error('AI batch result mismatch.');
    seen.add(id);
    try {
      return validateAiResult(value, byId.get(id)!);
    } catch {
      return {
        questionId: id,
        interpretation: {
          intent: 'Clarification',
          requiredInformation: ['The suggestion could not be verified. Provide your own answer.'],
          expectedFormat: 'manual',
          constraints: [],
          jobDependent: false
        },
        proposedAnswer: '',
        supportingEvidenceIds: [],
        unsupportedClaims: [],
        uncertainClaims: [],
        clarificationRequired: true
      };
    }
  });
  return {
    result: { results },
    usage: generated.usage,
    provider: generated.provider,
    model: generated.model,
    revision: generated.revision
  };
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
