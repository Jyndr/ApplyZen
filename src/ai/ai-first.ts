import { z } from 'zod';
import {
  buildUnifiedKnowledgeBase,
  type UnifiedKnowledgeBase
} from '../features/knowledge/unified-knowledge';
import { retrieveHybrid, type HybridRetrievalDiagnostics } from '../core/rag/hybrid-rag';
import type { ApplicationContext, StoredAnswer } from '../core/answers/answer-memory';
import { questionMeaning } from '../core/answers/answer-memory';
import type { FillPlanItem } from '../core/answers/answer-resolver';
import {
  choiceKey,
  matchChoice,
  resolveSemanticOption,
  sameRoleFamily
} from '../core/answers/option-matcher';
import { cosineSimilarity, embedText } from '../core/rag/local-embeddings';
import type { UniversalQuestion } from '../core/questions/question-model';
import type { Source, State } from '../features/profile/candidate-model';
import type { ApplicationSessionRecord } from '../features/application/application-session';
import type { ResumeIntelligenceRecord } from './resume-interpretation';
import type { AiEvidence, AiRequest, AiResult } from './answer-assistance';
import { requiredFacts, suppliedFact, type WebsiteFacts } from '../features/application/question-dependencies';
import { isCoverLetter, evidenceScope, requestsLink, withoutLinks } from './answer-context';
import { generalQuestion } from './general-knowledge';
import { questionKind } from './question-policy';
import { resolveCitations, supportedChoice } from './answer-evidence';
import { validateAnswerFormat, validateNarrative } from './answer-quality';
import { checkGeneralAnswer } from './general-knowledge';
import { applicationFact, confirmsEmployment, isAcademicIdentifier } from '../core/questions/application-facts';
import {
  DIRECT_PII_RE,
  HARD_SENSITIVE_RE,
  RESTRICTED_PERSONAL_RE,
  sanitizeUntrustedPageText
} from './security';

export type ValidationStatus =
  | 'valid'
  | 'missing-evidence'
  | 'insufficient-evidence'
  | 'uncertain-inference'
  | 'invalid-structure'
  | 'option-mismatch'
  | 'limit-violation'
  | 'website-rejected'
  | 'unsupported-control';

export type AnswerType =
  | 'direct-fact'
  | 'contextual-narrative'
  | 'option-mapping'
  | 'reasonable-inference'
  | 'general-knowledge'
  | 'unresolved';

export type AnswerProvenance =
  | 'evidence-backed'
  | 'reasonable-inference'
  | 'approved-history'
  | 'general-knowledge'
  | 'unresolved';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export const aiFirstResultSchema = z
  .object({
    questionId: z.string().min(1),
    interpretation: z
      .object({
        intent: z.string().min(1).max(300),
        requiredInformation: z.array(z.string().max(200)).max(8),
        jobDependent: z.boolean(),
        expectedFormat: z.string().max(100),
        constraints: z.array(z.string().max(200)).max(8)
      })
      .strict(),
    proposedAnswer: z.string().max(4000),
    answerType: z
      .enum([
        'direct-fact',
        'contextual-narrative',
        'option-mapping',
        'reasonable-inference',
        'general-knowledge',
        'unresolved'
      ])
      .optional(),
    supportingEvidenceIds: z.array(z.string()).max(12),
    provenance: z
      .enum([
        'evidence-backed',
        'reasonable-inference',
        'approved-history',
        'general-knowledge',
        'unresolved'
      ])
      .optional(),
    confidence: z.enum(['high', 'medium', 'low']).optional(),
    inferenceExplanation: z.string().max(600).optional(),
    unresolvedReason: z.string().max(400).optional(),
    unsupportedClaims: z.array(z.string()).max(12),
    uncertainClaims: z.array(z.string()).max(12),
    clarificationRequired: z.boolean(),
    validationStatus: z
      .enum([
        'valid',
        'missing-evidence',
        'insufficient-evidence',
        'uncertain-inference',
        'invalid-structure',
        'option-mismatch',
        'limit-violation',
        'website-rejected',
        'unsupported-control'
      ])
      .optional(),
    diagnosticMessage: z.string().max(400).optional(),
    qcRepaired: z.boolean().optional(),
    qcNotes: z.array(z.string().max(240)).max(8).optional()
  })
  .strict();

export type NormalizedAiMeta = {
  answerType?: AnswerType;
  provenance?: AnswerProvenance;
  confidence?: ConfidenceLevel;
  inferenceExplanation?: string;
  unresolvedReason?: string;
  validationStatus?: ValidationStatus;
  diagnosticMessage?: string;
  qcRepaired?: boolean;
  qcNotes?: string[];
};

export interface AiFirstCandidate {
  q: UniversalQuestion;
  item: FillPlanItem;
  request?: AiRequest;
  verifiedIds?: string[];
  localOnly?: boolean;
  directPiiLocal?: boolean;
  reason: string;
  validationStatus?: ValidationStatus;
  deterministicHint?: string;
  ragDiagnostics?: HybridRetrievalDiagnostics;
}

export interface AiFirstPagePlan {
  kb: UnifiedKnowledgeBase;
  candidates: AiFirstCandidate[];
  requests: AiRequest[];
  ragSummary: {
    totalQuestions: number;
    aiEligibleCount: number;
    structuredHits: number;
    keywordHits: number;
    semanticHits: number;
    dedupedCount: number;
    cacheHits: number;
    excludedForeignOrStale: number;
    localOnlyCount: number;
  };
}

// Broad semantic option groups specifically for degree/experience/availability dropdown mapping.
const DEGREE_EQUIVALENTS: Array<{ source: RegExp; options: RegExp }> = [
  {
    source: /\b(?:b\.?\s?tech|b\.?\s?e\.?|bachelor(?:'?s)?(?: of)? (?:technology|engineering|science|arts|computer)?|undergraduate)\b/i,
    options: /\b(?:bachelor(?:'?s)?(?: degree| of (?:technology|engineering|science|arts))?|b\.?\s?tech|b\.?\s?e\.?|undergraduate|bs|ba|bsc)\b/i
  },
  {
    source: /\b(?:m\.?\s?tech|m\.?\s?e\.?|master(?:'?s)?(?: of)? (?:technology|engineering|science|arts)?|postgraduate)\b/i,
    options: /\b(?:master(?:'?s)?(?: degree| of (?:technology|engineering|science|arts))?|m\.?\s?tech|m\.?\s?e\.?|postgraduate|ms|ma|msc)\b/i
  },
  {
    source: /\b(?:ph\.?\s?d|doctorate|doctoral)\b/i,
    options: /\b(?:ph\.?\s?d|doctorate|doctoral)\b/i
  },
  {
    source: /\bdiploma\b/i,
    options: /\bdiploma\b/i
  }
];

const WORK_MODE_EQUIVALENTS: Array<{ source: RegExp; options: RegExp }> = [
  {
    source: /\b(?:remote|wfh|work from home|fully remote)\b/i,
    options: /\b(?:remote|wfh|work from home|fully remote|anywhere)\b/i
  },
  {
    source: /\b(?:hybrid|flexible)\b/i,
    options: /\b(?:hybrid|flexible|partially remote)\b/i
  },
  {
    source: /\b(?:on[- ]?site|onsite|in[- ]?office|in[- ]?person|wfo)\b/i,
    options: /\b(?:on[- ]?site|onsite|in[- ]?office|in[- ]?person|work from office|wfo)\b/i
  }
];

const AVAILABILITY_EQUIVALENTS: Array<{ source: RegExp; options: RegExp }> = [
  {
    source: /\b(?:immediate(?:ly)?|asap|right away|0 days?|now)\b/i,
    options: /\b(?:immediate(?:ly)?|asap|right away|0 days?|available now)\b/i
  },
  {
    source: /\b(?:2 weeks?|14 days?|15 days?)\b/i,
    options: /\b(?:2 weeks?|two weeks?|14 days?|15 days?|within 2 weeks?)\b/i
  },
  {
    source: /\b(?:30 days?|1 month|4 weeks?)\b/i,
    options: /\b(?:30 days?|1 month|one month|4 weeks?|within 1 month)\b/i
  }
];

const POSTAL_CODE_RE = /\b(?:postal\s*code|post\s*code|zip(?:\s*code)?|pin\s*code|pincode)\b/i;

/**
 * Classifies a validation error message into a typed ValidationStatus so the UI
 * never shows generic vague error labels.
 */
export function classifyValidationStatus(message: string): ValidationStatus {
  const m = message.toLowerCase();
  if (/unavailable option|option mismatch|does not match any option/.test(m)) return 'option-mismatch';
  if (/character limit|word limit|minimum word|selection limit|too long|too short/.test(m))
    return 'limit-violation';
  if (/lacks supporting evidence|unknown evidence|without supporting evidence|missing evidence/.test(m))
    return 'missing-evidence';
  if (/insufficient|cannot establish|absent from|no verified|number or date absent/.test(m))
    return 'insufficient-evidence';
  if (/uncertain|unsupported claim|infers personal authorship/.test(m)) return 'uncertain-inference';
  if (/rejected by page|website rejected|validation failed on page|accepted/.test(m))
    return 'website-rejected';
  if (/unsupported control|manual/.test(m)) return 'unsupported-control';
  return 'invalid-structure';
}

function isPriorExperienceQuestion(question: string): boolean {
  if (applicationFact(question) === 'priorExperience') return true;
  const cleaned = question.trim().replace(/\s+/g, ' ').replace(/[?:*\s]+$/, '');
  if (/\b(?:exclud\w*|without|formal|full[- ]?time\s+only|paid\s+only)\b/i.test(cleaned)) return false;
  return /^(?:do you have|have you had)(?: any)?(?: prior| previous| past| relevant)?(?: work| professional)? experience(?: in (?:this|the same)(?: particular)? (?:field|role|area|domain|industry))?$/i.test(
    cleaned
  );
}

/**
 * Checks whether a semantically mapped option (like "Bachelor's Degree" from "B.Tech in CS",
 * or "Work from home" from "Remote") is genuinely backed by the cited evidence without
 * inventing unsupported facts or crossing incompatible categories (e.g. B.Tech != PhD).
 */
export function supportedSemanticChoice(
  option: string,
  question: string,
  cited: AiEvidence[],
  appRole?: string
): { supported: boolean; inferred: boolean; explanation?: string } {
  if (supportedChoice(option, question, cited)) {
    return { supported: true, inferred: false };
  }
  const fact = applicationFact(question);
  const combined = cited.map((e) => e.text).join(' ');
  const qLower = question.toLowerCase();
  const optLower = option.toLowerCase();

  // Position applied: application-intent question — match against active job title/role
  // using exact match, role-family equivalence, or semantic alignment with the candidate's
  // skills/projects (without requiring the exact job title wording to appear in the resume).
  if (fact === 'positionApplied') {
    const cleanRole = (appRole || '').replace(/\s+at\s+[^@]+$/i, '').trim().toLowerCase();
    if (cleanRole) {
      if (
        optLower === cleanRole ||
        cleanRole.includes(optLower) ||
        optLower.includes(cleanRole) ||
        sameRoleFamily(cleanRole, option)
      ) {
        return {
          supported: true,
          inferred: optLower !== cleanRole,
          explanation: `Matched position option "${option}" to the target role "${appRole}".`
        };
      }
      if (cosineSimilarity(embedText(cleanRole), embedText(option)) >= 0.42) {
        return {
          supported: true,
          inferred: true,
          explanation: `Matched position option "${option}" semantically to "${appRole}".`
        };
      }
    }
    if (
      !/^other(?:\s*[:(\-]|$)/i.test(option.trim()) &&
      cited.some((e) => /^(?:resume-intel:)?(?:projects|experience|skills)\.\d+$|^report\.|^application:context$/.test(e.id))
    ) {
      if (
        sameRoleFamily(combined, option) ||
        cosineSimilarity(embedText(combined), embedText(option)) >= 0.32
      ) {
        return {
          supported: true,
          inferred: true,
          explanation: `Matched position option "${option}" based on role context and candidate background.`
        };
      }
    }
  }

  // Prior experience: distinguish formal employment/internships from documented projects,
  // and map Yes / Maybe / No accurately rather than failing when only projects exist.
  if (isPriorExperienceQuestion(question)) {
    const optKey = choiceKey(option);
    const hasEmployment = cited.some((e) => {
      if (!/^(?:resume-intel:)?experience\.\d+$/.test(e.id)) return false;
      try {
        return confirmsEmployment(JSON.parse(e.text), false);
      } catch {
        return e.text.trim().length > 0;
      }
    });
    const hasProject = cited.some((e) => /^(?:resume-intel:)?projects\.\d+$|^report\./.test(e.id));
    if (optKey === 'yes' && hasEmployment) {
      return { supported: true, inferred: false };
    }
    if (optKey === 'maybe' && (hasProject || hasEmployment)) {
      return {
        supported: true,
        inferred: true,
        explanation: 'Selected "Maybe" to distinguish documented project experience from formal employment.'
      };
    }
    if (optKey === 'yes' && hasProject) {
      return {
        supported: true,
        inferred: true,
        explanation: 'Mapped documented project experience to "Yes" (not formal employment).'
      };
    }
    if (optKey === 'no' && !hasEmployment && !hasProject && cited.length > 0) {
      return {
        supported: true,
        inferred: true,
        explanation: 'No prior employment or matching project records were found.'
      };
    }
  }

  // Degree equivalence (B.Tech -> Bachelor's Degree / Undergraduate, etc.).
  if (cited.some((e) => /^(?:resume-intel:)?education\.\d+$/.test(e.id))) {
    for (const rule of DEGREE_EQUIVALENTS) {
      if (rule.source.test(combined) && rule.options.test(option)) {
        return {
          supported: true,
          inferred: true,
          explanation: `Mapped education record to equivalent option "${option}".`
        };
      }
    }
    // Major / field of study equivalence (CSE <-> Computer Science)
    if (
      /\b(?:cse|computer science(?: and engineering)?)\b/i.test(combined) &&
      /\bcomputer science\b/i.test(option)
    ) {
      return {
        supported: true,
        inferred: true,
        explanation: `Mapped specialization to equivalent option "${option}".`
      };
    }
  }

  // Work mode equivalence (Remote <-> Work from home, etc.).
  if (cited.some((e) => e.id.startsWith('preferences.'))) {
    for (const rule of [...WORK_MODE_EQUIVALENTS, ...AVAILABILITY_EQUIVALENTS]) {
      if (rule.source.test(combined) && rule.options.test(option)) {
        return {
          supported: true,
          inferred: true,
          explanation: `Mapped saved preference to equivalent option "${option}".`
        };
      }
    }
  }

  // Documented skills inferred from project descriptions/technologies (e.g. "Do you have backend experience?").
  if (
    /\b(?:experience|familiar|background|worked)\b/i.test(qLower) &&
    choiceKey(option) === 'yes' &&
    cited.some((e) => /^(?:resume-intel:)?(?:projects|experience)\.\d+$|^report\./.test(e.id))
  ) {
    if (
      /\b(?:backend|server[- ]side)\b/i.test(qLower) &&
      /\b(?:node\.?js|express|fastapi|django|flask|spring|postgresql|mysql|mongodb|redis|kafka|rest|api|microservice)\b/i.test(
        combined
      )
    ) {
      return {
        supported: true,
        inferred: true,
        explanation: 'Inferred backend experience from documented server/database project work.'
      };
    }
    if (
      /\b(?:frontend|ui|client[- ]side)\b/i.test(qLower) &&
      /\b(?:react|vue|angular|svelte|html|css|typescript|javascript)\b/i.test(combined)
    ) {
      return {
        supported: true,
        inferred: true,
        explanation: 'Inferred frontend experience from documented client-side project work.'
      };
    }
  }

  // Binary yes/no skill question where the skill appears inside a cited project or report.
  const skillQuery = question
    .trim()
    .match(/\b(?:do you know|are you familiar with|experience (?:with|in)|used) ([\w.+#-]+)\b/i)?.[1];
  if (skillQuery && choiceKey(option) === 'yes') {
    const escaped = skillQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[^\\p{L}\\p{N}+#])${escaped}(?![\\p{L}\\p{N}+#])`, 'iu').test(combined)) {
      return {
        supported: true,
        inferred: true,
        explanation: `Confirmed ${skillQuery} from cited project/experience evidence.`
      };
    }
  }

  // Experience range mapping (e.g., "0-1 years" / "Fresher" / "Entry level" when only internship or no full-time history exists).
  if (
    /\byears?\b/i.test(qLower) &&
    /\b(?:fresher|entry[- ]?level|0\s*[-–to]\s*1|less than 1|0 years?)\b/i.test(option) &&
    cited.some((e) => /^(?:resume-intel:)?(?:experience|education)\.\d+$/.test(e.id)) &&
    /\bintern(?:ship)?\b/i.test(combined)
  ) {
    return {
      supported: true,
      inferred: true,
      explanation: `Mapped internship-level background to "${option}".`
    };
  }

  return { supported: false, inferred: false };
}

/**
 * Retrieves evidence for eligible unresolved questions after local resolution.
 * Candidate choices are scoped to the application and only affect dependent questions.
 *
 * Strictly excludes:
 * - Hard-sensitive credentials, anti-bot widgets, protected demographics, legal consent/signatures
 * - Direct contact PII values (email/phone/name/street) from external transmission
 * - Already filled fields, file pickers, matrices, composite dates, unresolved labels
 * - Unknowable personal facts with zero supporting evidence (e.g. missing postal code from city alone)
 */
export function prepareAiFirstPagePlan(
  questions: UniversalQuestion[],
  plan: FillPlanItem[],
  state: State,
  app: ApplicationContext,
  answers: Record<string, StoredAnswer>,
  options: {
    jobDescription?: string;
    websiteFacts?: WebsiteFacts;
    resumeSource?: Source;
    resumeIntelligence?: ResumeIntelligenceRecord;
    applicationSessions?: ApplicationSessionRecord[];
    primaryFrameId?: number;
    drafts?: ReadonlyMap<string, string>;
    now?: Date;
  } = {}
): AiFirstPagePlan {
  const jobDescription = sanitizeUntrustedPageText(options.jobDescription || '');
  const resumeSource = options.resumeSource;
  const scopedApp: ApplicationContext = resumeSource ? { ...app, resumeHash: resumeSource.hash } : app;
  const kb = buildUnifiedKnowledgeBase(state, {
    source: resumeSource,
    resumeIntelligence: options.resumeIntelligence,
    approvedAnswers: answers,
    applicationSessions: options.applicationSessions,
    appContext: scopedApp,
    now: options.now
  });

  const candidates: AiFirstCandidate[] = [];
  const requests: AiRequest[] = [];
  let structuredHits = 0;
  let keywordHits = 0;
  let semanticHits = 0;
  let dedupedCount = 0;
  let cacheHits = 0;
  let excludedForeignOrStale = 0;
  let localOnlyCount = 0;

  for (let index = 0; index < questions.length; index++) {
    const q = questions[index];
    const item = plan.find((p) => p.key === q.controlKey);
    if (!item || (options.primaryFrameId !== undefined && q.frameId !== options.primaryFrameId)) {
      if (item) candidates.push({ q, item, reason: 'Outside the active form', validationStatus: 'unsupported-control' });
      continue;
    }
    if (options.drafts?.has(item.key)) {
      candidates.push({ q, item, reason: 'Candidate draft in progress' });
      continue;
    }
    if (q.answerState === 'has-value' || item.status === 'filled' || item.status === 'existing') {
      candidates.push({ q, item, reason: 'Already answered on website' });
      continue;
    }
    if (item.status === 'failed' || q.autofillStatus === 'unsupported' || q.autofillStatus === 'manual-copy') {
      candidates.push({
        q,
        item,
        reason: 'Unsupported input control — complete manually',
        validationStatus: 'unsupported-control'
      });
      continue;
    }
    if (q.questionType === 'file' || q.questionType === 'composite-date' || q.questionType === 'matrix') {
      candidates.push({
        q,
        item,
        reason: 'Complete this control manually',
        validationStatus: 'unsupported-control'
      });
      continue;
    }
    if (
      q.certainty === 'unresolved' &&
      /^(?:unlabeled field|question text unavailable|unresolved .*)$/i.test(q.originalText)
    ) {
      candidates.push({
        q,
        item,
        reason: 'Question text is unclear — review on the website',
        validationStatus: 'invalid-structure'
      });
      continue;
    }

    const fullText = [q.originalText, q.instructions, ...q.options].join(' ');
    if (q.isConsent || HARD_SENSITIVE_RE.test(fullText) || isAcademicIdentifier(fullText)) {
      candidates.push({
        q,
        item,
        reason: 'Sensitive or personal factual question — never sent to AI'
      });
      continue;
    }
    if (q.options.length > 30 || q.options.some((o) => o.length > 200)) {
      candidates.push({
        q,
        item,
        reason: 'Too many or oversized choices for a safe AI request',
        validationStatus: 'limit-violation'
      });
      continue;
    }
    if (q.options.some((o) => o !== sanitizeUntrustedPageText(o))) {
      candidates.push({
        q,
        item,
        reason: 'Options contain unsafe content — review manually',
        validationStatus: 'invalid-structure'
      });
      continue;
    }

    const questionText = sanitizeUntrustedPageText(q.originalText);
    const instructions = sanitizeUntrustedPageText(q.instructions || '');
    if (!questionText) {
      candidates.push({ q, item, reason: 'Question contains only unsafe or empty instructions' });
      continue;
    }
    if (questionText.length > 4000 || instructions.length > 2000) {
      candidates.push({
        q,
        item,
        reason: 'Question or instructions exceed safe size limits — review manually',
        validationStatus: 'limit-violation'
      });
      continue;
    }

    const prompt = [questionText, instructions].filter(Boolean).join(' ');

    // Direct contact PII (email, phone, full/first/last name, street address):
    // kept local so raw contact identifiers never leave the browser unnecessarily.
    if (
      DIRECT_PII_RE.test(q.originalText) ||
      /^(?:name|contact number|address)$/i.test(q.originalText.trim())
    ) {
      localOnlyCount++;
      candidates.push({
        q,
        item,
        localOnly: true,
        directPiiLocal: true,
        deterministicHint: item.value || undefined,
        reason: item.value
          ? 'Direct contact detail handled locally for privacy'
          : 'Needs your input — no verified contact detail on file',
        validationStatus: item.value ? 'valid' : 'missing-evidence'
      });
      continue;
    }

    if (item.value && (item.decision === 'autofill' || item.status === 'ready')) {
      localOnlyCount++;
      candidates.push({ q, item, localOnly: true, deterministicHint: item.value, reason: 'Resolved from verified local evidence' });
      continue;
    }
    // Postal / ZIP / PIN code: check locality evidence explicitly.
    // Knowing only a city (e.g. "Jabalpur") NEVER establishes a unique postal code!
    if (POSTAL_CODE_RE.test(prompt)) {
      const savedPostal = state.knowledge?.location.postalCode?.trim() || '';
      const postalProv = state.knowledge?.provenance['location.postalCode'] || state.knowledge?.provenance.location;
      const verified =
        !!savedPostal && !['resume-extracted', 'ai-generated'].includes(postalProv?.origin || '');
      if (verified) {
        candidates.push({
          q,
          item,
          localOnly: true,
          deterministicHint: savedPostal,
          reason: 'Verified postal code handled locally for privacy',
          validationStatus: 'valid'
        });
      } else {
        localOnlyCount++;
        const city = state.knowledge?.location.city?.trim();
        candidates.push({
          q,
          item,
          localOnly: true,
          reason: city
            ? `Needs your input — only city (${city}) is saved, which cannot uniquely determine a postal code.`
            : 'Needs your input — no verified postal code is saved in your profile.',
          validationStatus: 'insufficient-evidence'
        });
      }
      continue;
    }

    // Restricted personal declarations (salary, visa, sponsorship, work authorization, citizenship, nationality):
    // never fabricate or infer! Only pass through if explicit verified preference exists; else keep unresolved locally.
    if (RESTRICTED_PERSONAL_RE.test(prompt)) {
      const hasVerifiedPref =
        !!item.value && item.decision === 'autofill' && !item.evidence?.some((e) => e.includes('stale'));
      localOnlyCount++;
      candidates.push({
        q,
        item,
        localOnly: true,
        deterministicHint: hasVerifiedPref ? item.value : undefined,
        reason: hasVerifiedPref
          ? 'Explicit verified declaration handled locally'
          : 'Needs your input — legal declarations, sponsorship, and compensation are never guessed.',
        validationStatus: hasVerifiedPref ? 'valid' : 'missing-evidence'
      });
      continue;
    }

    // Check if the question is purely general technical knowledge (no candidate PII/context).
    const isGeneral = generalQuestion(prompt);
    const scope = evidenceScope(prompt);
    const includeLinks = requestsLink(prompt);
    const fact = suppliedFact(questionText) || applicationFact(prompt);

    const dependencies = requiredFacts(prompt);
    const dependentFacts: AiEvidence[] = [];
    let waitingOn = '';
    for (const key of dependencies) {
      const controls = questions.filter(other => other.frameId === q.frameId && suppliedFact(other.originalText) === key);
      const control = controls[0];
      const local = control && plan.find(p => p.key === control.controlKey && p.decision === 'autofill');
      // Native and framework selects can replace the node that emitted the event.
      // A live, exact option is page context only. Free text requires a committed edit.
      const selected = control?.answerState === 'has-value' && control.options.find(option =>
        option.trim() === control.currentValue?.trim());
      const committed = options.websiteFacts?.[key];
      const current = !control || (control.answerState === 'has-value' &&
        (!control.currentValue || control.currentValue.trim() === committed));
      const value = sanitizeUntrustedPageText(selected || (current && committed) || '').slice(0, 300);
      if (control && (controls.length > 1 || (!value && !local?.value))) {
        waitingOn = control.originalText;
        break;
      }
      if (value && !isGeneral) dependentFacts.push({ id: 'application:' + key, text: value });
    }
    if (fact === 'positionApplied' || waitingOn) {
      localOnlyCount++;
      candidates.push({
        q, item, localOnly: true, validationStatus: 'missing-evidence',
        reason: waitingOn ? 'First answer “' + waitingOn + '” on the website.'
          : 'Choose the position you intend to apply for on the website.'
      });
      continue;
    }
    const targetRole = dependentFacts.find(e => e.id === 'application:positionApplied')?.text || scopedApp.role;
    // Hybrid RAG retrieval over the Unified Candidate Knowledge Base (skipped for pure general questions).
    const ragResult = isGeneral
      ? undefined
      : retrieveHybrid(prompt, kb, {
          jobContext: [targetRole, jobDescription].filter(Boolean).join(' '),
          appContext: scopedApp,
          profileId: kb.profileId,
          maxItems: 5,
          maxContextChars: 4200,
          maxItemChars: 1100,
          includeLinks,
          includeAiInferred: !isCoverLetter(prompt),
          ...(isCoverLetter(prompt) ? { allowedKinds: [
            'project', 'project-report', 'experience', 'skill', 'education', 'certification', 'achievement', 'approved-answer'
          ] } : {}),
          includeUnreviewed: false,
          excludePersonalPii: true,
          now: options.now
        });

    if (ragResult) {
      structuredHits += ragResult.diagnostics.structuredHits;
      keywordHits += ragResult.diagnostics.keywordHits;
      semanticHits += ragResult.diagnostics.semanticHits;
      dedupedCount += ragResult.diagnostics.dedupedCount;
      if (ragResult.diagnostics.embeddingCacheHit) cacheHits++;
      excludedForeignOrStale = Math.max(
        excludedForeignOrStale,
        ragResult.diagnostics.excludedForeignOrStale
      );
    }

    const evidence: AiEvidence[] = [...dependentFacts];
    const previousAnswers: { question: string; value: string }[] = [];

    if (!isGeneral && ragResult) {
      for (const hit of ragResult.hits.slice(0, 4)) {
        if (!hit.excerpt || evidence.some((e) => e.id === hit.item.id)) continue;
        evidence.push({ id: hit.item.id, text: hit.excerpt });
      }
      // Prior-experience questions often share no keywords with project/degree descriptions;
      // attach verified employment/project/education evidence so AI can accurately map Yes/Maybe/No.
      if (
        isPriorExperienceQuestion(q.originalText) &&
        !evidence.some((e) => /^(?:resume-intel:)?(?:experience|projects|education)\.\d+$|^report\./.test(e.id))
      ) {
        const fallbackKinds = ['experience', 'project', 'education'];
        for (const kind of fallbackKinds) {
          const itemMatch = kb.items.find(
            (it) =>
              it.kind === kind &&
              (it.verificationStatus === 'verified' || it.verificationStatus === 'ai-inferred') &&
              !evidence.some((e) => e.id === it.id)
          );
          const rawExcerpt = itemMatch?.sourceExcerpt || itemMatch?.text || '';
          const excerpt = includeLinks ? rawExcerpt : withoutLinks(rawExcerpt);
          if (itemMatch && excerpt.trim() && evidence.length < 4) {
            evidence.push({ id: itemMatch.id, text: excerpt.slice(0, 600) });
          }
        }
      }
      for (const ans of ragResult.approvedAnswers.slice(0, 2)) {
        if (evidence.length >= 5) break;
        const cleanVal = sanitizeUntrustedPageText(
          includeLinks ? ans.item.approvedAnswerText || ans.excerpt : withoutLinks(ans.item.approvedAnswerText || ans.excerpt)
        ).slice(0, 800);
        if (!cleanVal) continue;
        // Include exact-meaning approved answer as evidence so AI can reuse or adapt cleanly.
        if (questionMeaning(ans.item.questionText || '') === questionMeaning(q.originalText) || evidence.length < 5) {
          evidence.push({ id: ans.item.id, text: cleanVal });
          previousAnswers.push({
            question: sanitizeUntrustedPageText(ans.item.questionText || '').slice(0, 1000),
            value: cleanVal
          });
        }
      }
    }

    // Leave clearly unknowable personal facts unresolved locally when no matching
    // evidence kind exists — never waste tokens or risk fabricating preferences from projects.
    if (!isGeneral && !item.value) {
      const hasPref = evidence.some(e => e.id.startsWith('preferences.') ||
        e.id === 'application:availability' || e.id === 'application:workPreference');
      const hasExp = evidence.some((e) => /^(?:resume-intel:)?experience\.\d+$/.test(e.id));
      const hasProjectOrEdu = evidence.some((e) =>
        /^(?:resume-intel:)?(?:projects|education|skills)\.\d+$|^report\./.test(e.id)
      );
      const hasCert = evidence.some((e) => /^(?:resume-intel:)?achievements\.\d+$/.test(e.id));
      const hasMetric = evidence.some((e) => /\d+\s*(?:users?|%|ms|requests?|seconds?)\b/i.test(e.text));
      const missingRequiredFact =
        /\b(?:like to learn|want to learn|personally read|have you read|did you read)\b/i.test(prompt) ||
        (!hasPref &&
          (scope === 'preferences' ||
            /\b(?:relocat\w*|preferred (?:work|location)|work arrangement|notice period|start date|joining date|when can you|how soon can you)\b/i.test(
              prompt
            ))) ||
        (!hasExp &&
          ((scope === 'experience' &&
            !(isPriorExperienceQuestion(q.originalText) && hasProjectOrEdu && q.options.length > 0)) ||
            (scope === 'current' && !state.knowledge?.experience.length))) ||
        (!hasCert && /\b(?:certificat\w*)\b/i.test(prompt)) ||
        (!hasMetric &&
          /\b(?:how many|how much|what (?:was|is))\b.*\b(?:users|traffic|latency|uptime|throughput|percentage improvement)\b/i.test(
            prompt
          ));
      if (missingRequiredFact) {
        localOnlyCount++;
        candidates.push({
          q,
          item,
          localOnly: true,
          reason: 'Needs your input — no relevant verified knowledge found in your profile.',
          validationStatus: 'missing-evidence',
          ragDiagnostics: ragResult?.diagnostics
        });
        continue;
      }
    }

    const qId = `q${index + 1}`;
    const roleContext = [targetRole, scopedApp.company, jobDescription].filter(Boolean).join(' · ');
    const request: AiRequest = {
      fieldScope: JSON.stringify([
        q.questionType,
        q.sectionContext,
        q.multiple,
        q.required,
        q.frameId,
        q.isRepeatedGroup ? q.id : undefined
      ]),
      ...(resumeSource?.hash ? { resumeHash: resumeSource.hash } : {}),
      applicationIdentity: scopedApp.identity,
      applicationSession: scopedApp.session,
      question: {
        id: qId,
        text: questionText,
        ...(instructions ? { description: instructions } : {}),
        ...(isGeneral ? { general: true } : {}),
        options: [...q.options],
        limits: {
          minWords: q.limits.minWords,
          wordLimit: q.limits.wordLimit,
          characterLimit: q.limits.charLimit ?? q.limits.maxLength,
          maxLength: q.limits.maxLength,
          minSelect: q.limits.minSelect,
          maxSelect:
            q.options.length && !q.multiple && q.questionType !== 'checkbox-group' ? 1 : q.limits.maxSelect,
          exactSelect: q.limits.exactSelect
        }
      },
      evidence: evidence.slice(0, 5),
      previousAnswers: previousAnswers.slice(0, 2),
      ...(!isGeneral && roleContext ? { jobRequirements: roleContext.slice(0, 1500) } : {})
    };

    // Trim trailing evidence if serialized request crosses worker per-item cap.
    while (JSON.stringify(request).length > 15000) {
      const last = request.evidence.at(-1);
      if (!last || request.evidence.length <= 1) break;
      if (last.id.startsWith('approved-answer:')) request.previousAnswers.pop();
      request.evidence.pop();
    }
    if (JSON.stringify(request).length > 15000) {
      candidates.push({
        q,
        item,
        reason: 'Question context too large for safe request — review manually',
        validationStatus: 'limit-violation',
        ragDiagnostics: ragResult?.diagnostics
      });
      continue;
    }

    requests.push(request);
    candidates.push({
      q,
      item,
      request,
      verifiedIds: evidence.filter(e => kb.items.some(i => i.id === e.id && i.approved && i.verificationStatus === 'verified')).map(e => e.id),
      deterministicHint: item.value || undefined,
      reason: 'Eligible for AI-first processing with Hybrid RAG evidence',
      ragDiagnostics: ragResult?.diagnostics
    });
  }

  return {
    kb,
    candidates,
    requests,
    ragSummary: {
      totalQuestions: questions.length,
      aiEligibleCount: requests.length,
      structuredHits,
      keywordHits,
      semanticHits,
      dedupedCount,
      cacheHits,
      excludedForeignOrStale,
      localOnlyCount
    }
  };
}

const META_EXPLANATION_RE =
  /^(?:i (?:selected|chose|picked) (?:this|the) option|based on (?:your|the candidate'?s?) (?:resume|profile)|according to (?:your|the) (?:resume|profile)|the best matching option is)\b/i;

// Standard natural engineering fit/motivation phrases that do not invent factual claims.
const NATURAL_FIT_PROSE_RE =
  /\b(?:passionate|enjoy|focus(?:ed)? on|committed|motivated|love|thrive|eager|excited|keen|collaborat\w*|team player|fast learner|quick learner|problem[- ]solving|clean,? maintainable|reliable|practical|value|contribute|aligns?|well[- ]suited|strong fit|good fit|would|could|can help|ready to|look forward|opportunity|grow|learn)\b/i;

export function isRoleFitQuestion(question: string): boolean {
  return isCoverLetter(question) || /\b(?:good fit|great fit|strong fit|right fit|ideal fit|best fit|suitable|suitability|hire you|why should we hire|strengths? do you bring|value (?:will|can|would) you bring|why are you interested|why do you want to join|why do you want to work|relevant capabilities|align(?:s)? with this (?:role|position|job)|what makes you (?:a good|a strong|a great|suitable|qualified)|why this (?:role|position|company|team)|stand out)\b/i.test(
    question
  );
}

const HARD_TECH_RE =
  /\b(?:Kubernetes|Angular|Vue|Django|Flask|Spring|AWS|GCP|Azure|Terraform|GraphQL|Swift|Kotlin|Rust|Ruby|Scala|C\+\+|C#|PHP|Laravel|S3|PyTorch|TensorFlow|Docker)\b/g;

// Errors that represent actual fabricated facts — never silently waved through!
const HARD_FABRICATION_RE =
  /number or date absent|unsupported result or metric|claimed an unsupported service|claimed a technology absent|unverified current employment|claimed employment without a supporting employment record|claimed a job title absent|availability without a matching|qualification absent from verified education|unsupported achievement|unverified link/i;

const LEADERSHIP_RE =
  /\b(?:led|managed|supervised|mentored|coached|solely|single-handedly|team lead|director|principal)\b/i;

function referenceKeyLoose(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/^\[([^\[\]]+)\]$/, '$1')
    .replace(/\[\s*(\d+)\s*\]/g, '.$1')
    .replace(/\s*([.:])\s*/g, '$1');
}

function hasHardTechMismatch(text: string, references: AiEvidence[]): boolean {
  const hits = text.match(HARD_TECH_RE);
  if (!hits?.length) return false;
  const corpus = references.map((r) => r.text.toLowerCase()).join(' ');
  return hits.some((term) => !corpus.includes(term.toLowerCase()));
}

function sentenceSupportedAsAssessment(
  sentence: string,
  references: AiEvidence[],
  isRoleFit: boolean
): boolean {
  if (!sentence.trim()) return false;
  if (hasHardTechMismatch(sentence, references)) return false;
  if (LEADERSHIP_RE.test(sentence) && !references.some((r) => LEADERSHIP_RE.test(r.text))) return false;
  // Never allow fabricated employment history / employers / degrees / certs / numeric metrics.
  if (
    /\b(?:\d{4}|\d+(?:\.\d+)?%|\d+\+?\s*(?:years?|months?|users?|engineers?|developers?|ms|requests?))\b/i.test(
      sentence
    ) &&
    !references.some((r) => {
      const nums = sentence.match(/\d+(?:\.\d+)?/g) || [];
      return nums.every((n) => r.text.includes(n));
    })
  ) {
    return false;
  }
  if (
    /\b(?:won|awarded|finalist|certified|certification|patent(?:ed)?|scholarship|graduated|earned a (?:bachelor|master|doctorate|degree|ph\.?d|mba))\b/i.test(
      sentence
    ) &&
    !references.some((r) =>
      /\b(?:won|awarded|finalist|certified|certification|patent|scholarship|graduated|degree|b\.?\s?tech|m\.?\s?tech|bachelor|master|ph\.?\s?d|education)\b/i.test(
        r.text
      )
    )
  ) {
    return false;
  }
  try {
    validateNarrative(sentence, references, [], [], false);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (HARD_FABRICATION_RE.test(msg) || /infers personal authorship/i.test(msg)) return false;
    // Allow reasoned suitability assessments / inferred domain alignment (e.g., Node.js/Express/MongoDB
    // projects -> "backend development" suitability) for role-fit questions or grounded narratives.
    if (
      /described an unsupported area of experience|factual claim without supporting evidence|named an unsupported tool|infers personal authorship|lacks a supported candidate fact/i.test(
        msg
      )
    ) {
      const hasGroundedSource = references.some((r) =>
        /^(?:resume-intel:)?(?:projects|experience|education|skills|achievements)\.\d+$|^report\.|^notes$|^approved-answer:|^application:context$/.test(
          r.id
        )
      );
      if (!hasGroundedSource) return false;
      // On role-fit questions, prospective suitability statements referencing target-role areas
      // are allowed when no unsupported formal employment/metric/tech claim is made.
      if (
        isRoleFit &&
        !/\b(?:worked (?:at|for)|interned (?:at|for)|employed (?:at|by)|previous employer|my last job|as a (?:senior|lead|staff|principal|manager))\b/i.test(
          sentence
        )
      ) {
        // Also ensure any claimed technical domain matches either cited evidence or prospective wording.
        const corpus = references.map((r) => r.text.toLowerCase()).join(' ');
        const backendDerived =
          /\b(?:backend|back[- ]?end|server[- ]?side|api|rest(?:ful)?|database|web services?|full[- ]?stack)\b/i.test(
            sentence
          ) &&
          /\b(?:node\.?js|express|fastapi|django|flask|spring|postgres(?:ql)?|mysql|mongodb|redis|kafka|rest|api|microservice)\b/i.test(
            corpus
          );
        const frontendDerived =
          /\b(?:frontend|front[- ]?end|client[- ]?side|ui|user interface|web app|full[- ]?stack)\b/i.test(
            sentence
          ) && /\b(?:react|vue|angular|svelte|html|css|typescript|javascript)\b/i.test(corpus);
        if (backendDerived || frontendDerived || NATURAL_FIT_PROSE_RE.test(sentence)) return true;
      }
      const hasOverlap = references.some((r) => {
        const words = (r.text.toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/g) || []).filter(
          (w) => !['the', 'and', 'for', 'with', 'from', 'that', 'this', 'name', 'description'].includes(w)
        );
        const valLower = sentence.toLowerCase();
        return words.some((w) => valLower.includes(w));
      });
      if (hasOverlap || NATURAL_FIT_PROSE_RE.test(sentence)) return true;
    }
    return false;
  }
}

function shortenToLimits(
  value: string,
  limits: AiRequest['question']['limits']
): { value: string; shortened: boolean } {
  const maxChars =
    limits.characterLimit !== undefined && limits.maxLength !== undefined
      ? Math.min(limits.characterLimit, limits.maxLength)
      : limits.characterLimit ?? limits.maxLength;
  const maxWords = limits.wordLimit;
  const fits = (s: string) =>
    (maxChars === undefined || s.length <= maxChars) &&
    (maxWords === undefined || s.split(/\s+/).filter(Boolean).length <= maxWords);

  let out = value.trim();
  if (fits(out)) return { value: out, shortened: false };

  // Stage 1: drop trailing sentences until the remaining text fits cleanly.
  const sentences = out.split(/(?<=[.!?])\s+/).filter(Boolean);
  while (sentences.length > 1 && !fits(sentences.join(' '))) {
    sentences.pop();
  }
  out = sentences.join(' ').trim();
  if (out && fits(out)) return { value: out, shortened: true };

  // Stage 2: word-boundary trim reserving space for a trailing period if helpful.
  let words = out.split(/\s+/).filter(Boolean);
  if (maxWords !== undefined && words.length > maxWords) {
    words = words.slice(0, maxWords);
  }
  out = words.join(' ').replace(/[,;:\s]+$/, '');
  if (maxChars !== undefined && out.length > maxChars) {
    while (words.length > 1 && words.join(' ').length > maxChars - 1) {
      words.pop();
    }
    out = words.join(' ').replace(/[,;:\s]+$/, '');
    if (out.length > maxChars) out = out.slice(0, maxChars).trim();
  }
  if (out && !/[.!?]$/.test(out) && (maxChars === undefined || out.length + 1 <= maxChars)) {
    out += '.';
  }
  return { value: out, shortened: true };
}

function stripMetaAndLeaks(text: string): { value: string; cleaned: boolean } {
  let out = text.trim();
  const before = out;
  // Strip wrapping markdown code fences or stray quotes.
  out = out.replace(/^```(?:[a-z]+)?\s*/i, '').replace(/\s*```$/, '').trim();
  // Strip inline citations like [projects.0] or (evidence: experience.0).
  out = out.replace(/\s*\[(?:resume-intel:|resume-excerpt:|approved-answer:)?(?:projects|experience|education|skills|achievements|notes|preferences|report)[^\]]*\]/gi, '');
  // Strip leading meta-explanation clauses only if a direct answer follows after a colon/period.
  const metaLead = out.match(
    /^(?:i (?:selected|chose|picked) [^.:]+[:.]\s*|based on (?:your|the candidate'?s?) (?:resume|profile)[^.:]*[:.]\s*|according to (?:your|the) (?:resume|profile)[^.:]*[:.]\s*|the best matching option is[:\s]+)/i
  );
  if (metaLead && out.slice(metaLead[0].length).trim().length >= 2) {
    out = out.slice(metaLead[0].length).trim();
  }
  out = out.replace(/\s{2,}/g, ' ').trim();
  return { value: out, cleaned: out !== before };
}

function resolveSemanticSelections(
  rawValue: string,
  question: AiRequest['question']
): { selected: string[]; inferred: boolean; explanations: string[] } {
  const { options, limits } = question;
  const explanations: string[] = [];
  let inferred = false;
  const single = resolveSemanticOption(options, rawValue);
  let parts: string[];
  let resolved: string[];
  if (single) {
    resolved = [single.option];
    if (single.inferred) {
      inferred = true;
      if (single.explanation) explanations.push(single.explanation);
    }
  } else {
    parts = rawValue
      .split(/[,;\n]+/)
      .map((part) => part.trim())
      .filter(Boolean);
    resolved = parts.map((part) => {
      const hit = resolveSemanticOption(options, part);
      if (!hit) throw Error(`Option mismatch: "${part}" does not match any available option.`);
      if (hit.inferred) {
        inferred = true;
        if (hit.explanation) explanations.push(hit.explanation);
      }
      return hit.option;
    });
  }
  const unique = [...new Set(resolved)];
  if (
    !unique.length ||
    (limits.exactSelect !== undefined && unique.length !== limits.exactSelect) ||
    (limits.minSelect !== undefined && unique.length < limits.minSelect) ||
    (limits.maxSelect !== undefined && unique.length > limits.maxSelect)
  ) {
    throw Error('AI response violates the selection limit.');
  }
  return { selected: unique, inferred, explanations };
}

/**
 * AI-first narrative validation: preserves strict guards against fabricated numbers,
 * metrics, dates, degrees, certifications, employers, links, and unsupported technologies,
 * while accepting natural fit/motivation prose and documented project contributions
 * without unnecessary false-positive rejections.
 */
function validateAiFirstNarrative(
  value: string,
  references: AiEvidence[],
  unsupported: string[],
  uncertain: string[],
  isRoleFit = false
): string {
  if (META_EXPLANATION_RE.test(value.trim())) {
    throw Error('AI returned an explanation instead of a direct paste-ready answer.');
  }
  try {
    return validateNarrative(value, references, unsupported, uncertain);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    // Never bypass hard factual/hallucination rejections (numbers, dates, metrics,
    // employment, current status, qualifications, achievements, links, explicit flags).
    if (
      !/factual claim without supporting evidence|named an unsupported tool|infers personal authorship|described an unsupported area of experience/i.test(
        message
      )
    ) {
      throw err;
    }
    if (/infers personal authorship/i.test(message)) throw err;
    if (LEADERSHIP_RE.test(value) && !references.some((r) => LEADERSHIP_RE.test(r.text))) {
      throw err;
    }
    if (hasHardTechMismatch(value, references)) {
      throw err;
    }
    const sentences = value.split(/(?<=[.!?])\s+/).filter(Boolean);
    if (sentences.length > 0 && sentences.every((s) => sentenceSupportedAsAssessment(s, references, isRoleFit))) {
      return value;
    }
    throw err;
  }
}

/**
 * Validates an AI-first structured response (supports both v2 rich schema and legacy 7-field output).
 * Preserves semantic dropdown mapping, reasonable inferences with explanations,
 * strict hallucination/fabrication guards, and precise ValidationStatus classification.
 */
export function validateAiFirstResult(
  raw: unknown,
  request: AiRequest,
  supplementalEvidence: AiEvidence[] = [],
  aliases?: Map<string, string>,
  appRole?: string
): z.infer<typeof aiFirstResultSchema> & {
  validationStatus: ValidationStatus;
  diagnosticMessage?: string;
} {
  const result = aiFirstResultSchema.parse(raw);
  if (result.questionId !== request.question.id) {
    throw Error('AI response question does not match the active question.');
  }
  const allEvidence = [...request.evidence, ...supplementalEvidence];
  const references = resolveCitations(
    result.supportingEvidenceIds,
    allEvidence,
    supplementalEvidence.length ? aliases : undefined
  );
  result.supportingEvidenceIds = references.map((e) => e.id);

  const rawValue = result.proposedAnswer.trim();
  if (rawValue && !request.question.general && !result.supportingEvidenceIds.length) {
    throw Error('AI response lacks supporting evidence.');
  }

  let inferred = result.answerType === 'reasonable-inference' || result.provenance === 'reasonable-inference';
  let inferenceExplanation = result.inferenceExplanation || '';

  // Option validation & semantic dropdown mapping (never invents an option)
  const optionRes =
    rawValue && request.question.options.length
      ? resolveSemanticSelections(rawValue, request.question)
      : undefined;
  const selected = optionRes?.selected;
  if (optionRes?.inferred) {
    inferred = true;
    if (!inferenceExplanation && optionRes.explanations.length) {
      inferenceExplanation = optionRes.explanations[0];
    }
  }
  let value = selected ? selected.join(', ') : rawValue;

  const limits = request.question.limits;
  if (
    (limits.characterLimit !== undefined && value.length > limits.characterLimit) ||
    (limits.maxLength !== undefined && value.length > limits.maxLength)
  ) {
    throw Error('AI response exceeds the character limit.');
  }
  if (limits.wordLimit !== undefined && value.split(/\s+/).filter(Boolean).length > limits.wordLimit) {
    throw Error('AI response exceeds the word limit.');
  }
  if (value) validateAnswerFormat(value, request.question, references);

  if (selected) {
    for (const option of selected) {
      const check = supportedSemanticChoice(option, request.question.text, references, appRole);
      if (!check.supported) {
        throw Error(`Option mismatch: "${option}" is not supported by the cited candidate evidence.`);
      }
      if (check.inferred) {
        inferred = true;
        if (!inferenceExplanation && check.explanation) inferenceExplanation = check.explanation;
      }
    }
  } else if (value && request.question.general) {
    if (!generalQuestion([request.question.text, request.question.description].join(' '))) {
      throw Error('Personal questions require candidate evidence.');
    }
    if (references.length) throw Error('General knowledge cannot cite candidate facts.');
    checkGeneralAnswer(withoutLinks(value));
  } else if (value && applicationFact(request.question.text)) {
    const fact = applicationFact(request.question.text);
    const matchesRole =
      fact === 'positionApplied' &&
      !!appRole &&
      (appRole.toLowerCase().includes(value.toLowerCase()) || sameRoleFamily(appRole, value));
    if (!matchesRole && !supportedChoice(value, request.question.text, references)) {
      throw Error('AI answer is unsupported by the cited candidate facts.');
    }
  } else if (value) {
    // Allow approved-history direct reuse or exact match; otherwise validate narrative claims.
    const exactApprovedReuse = references.some(
      (r) => r.id.startsWith('approved-answer:') && choiceKey(r.text) === choiceKey(value)
    );
    if (!exactApprovedReuse) {
      const repaired = validateAiFirstNarrative(
        value,
        references,
        result.unsupportedClaims,
        result.uncertainClaims,
        isRoleFitQuestion(request.question.text)
      );
      if (repaired !== value) {
        validateAnswerFormat(repaired, request.question, references);
        result.unsupportedClaims = [];
        result.uncertainClaims = [];
        value = repaired;
      }
    }
  }

  if (value && limits.minWords !== undefined && value.split(/\s+/).length < limits.minWords) {
    throw Error('AI response is below the minimum word count.');
  }
  if (result.unsupportedClaims.length) throw Error('AI response includes unsupported claims.');
  if (value && result.uncertainClaims.length) throw Error('AI response includes uncertain claims.');
  if (value && result.clarificationRequired) {
    throw Error('AI response requests clarification but also proposes an answer.');
  }
  if (!value && !result.clarificationRequired) {
    throw Error('AI response has no answer and does not request clarification.');
  }

  const fromApproved = references.some((r) => r.id.startsWith('approved-answer:'));
  const hasOnlyAiInferred =
    references.length > 0 && references.every((r) => r.id.startsWith('resume-intel:') || r.id.startsWith('resume-excerpt:'));

  const provenance: AnswerProvenance = !value
    ? 'unresolved'
    : request.question.general
      ? 'general-knowledge'
      : fromApproved
        ? 'approved-history'
        : inferred || hasOnlyAiInferred
          ? 'reasonable-inference'
          : 'evidence-backed';

  const answerType: AnswerType = !value
    ? 'unresolved'
    : request.question.general
      ? 'general-knowledge'
      : selected
        ? 'option-mapping'
        : result.answerType ||
          (provenance === 'reasonable-inference'
            ? 'reasonable-inference'
            : applicationFact(request.question.text)
              ? 'direct-fact'
              : 'contextual-narrative');

  const confidence: ConfidenceLevel = !value
    ? 'low'
    : result.confidence || (provenance === 'reasonable-inference' ? 'medium' : 'high');

  const unresolvedReason =
    !value
      ? result.unresolvedReason ||
        result.interpretation.requiredInformation.join(', ') ||
        'Insufficient candidate evidence to answer reliably.'
      : undefined;

  return {
    ...result,
    proposedAnswer: value,
    answerType,
    provenance,
    confidence,
    ...(inferenceExplanation ? { inferenceExplanation } : {}),
    ...(unresolvedReason ? { unresolvedReason } : {}),
    validationStatus: value ? 'valid' : 'insufficient-evidence',
    ...(unresolvedReason ? { diagnosticMessage: unresolvedReason } : {})
  };
}

export type QcOutcome = {
  ok: true;
  value: z.infer<typeof aiFirstResultSchema> & {
    validationStatus: ValidationStatus;
    diagnosticMessage?: string;
    qcRepaired?: boolean;
    qcNotes?: string[];
  };
} | {
  ok: false;
  needsRetry: boolean;
  retryHint: string;
  diagnosticMessage: string;
  validationStatus: ValidationStatus;
};

/**
 * Generation-first internal QC & repair pipeline:
 * 1. Normalizes structure / strips meta-explanations and inline ID leaks
 * 2. Repairs formatted/unknown evidence IDs safely (never inventing support)
 * 3. Semantically remaps dropdown options to exact supplied labels (never inventing options)
 * 4. Removes unrequested URLs and trims over-length answers at sentence/word boundaries
 * 5. Allows reasoned role-fit assessments while stripping unsupported experience/metric/tech claims
 * 6. Records repair notes internally for Developer diagnostics — never surfacing raw errors to users
 */
export function repairAndValidateAiFirstResult(
  raw: unknown,
  request: AiRequest,
  supplementalEvidence: AiEvidence[] = [],
  aliases?: Map<string, string>,
  appRole?: string
): QcOutcome {
  const qcNotes: string[] = [];
  const allEvidence = [...request.evidence, ...supplementalEvidence];
  const isRoleFit = isRoleFitQuestion(request.question.text);

  // Fast path: already cleanly valid (still record qcRepaired if option mapping or sentence repair adjusted text).
  try {
    const clean = validateAiFirstResult(raw, request, supplementalEvidence, aliases, appRole);
    const rawAns =
      raw && typeof raw === 'object' && 'proposedAnswer' in raw && typeof raw.proposedAnswer === 'string'
        ? raw.proposedAnswer.trim()
        : undefined;
    if (rawAns !== undefined && rawAns !== clean.proposedAnswer) {
      return {
        ok: true,
        value: {
          ...clean,
          qcRepaired: true,
          qcNotes: ['Internally normalized answer to match evidence or available options.']
        }
      };
    }
    return { ok: true, value: clean };
  } catch {
    // Fall through to deterministic internal repair.
  }

  // Step 1: coerce loose object structure into schema shape safely.
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      needsRetry: true,
      retryHint: `Return valid JSON with questionId="${request.question.id}" and all required fields.`,
      diagnosticMessage: 'Malformed JSON object returned by provider.',
      validationStatus: 'invalid-structure'
    };
  }
  const src = raw as Record<string, unknown>;
  const rawInterp = src.interpretation && typeof src.interpretation === 'object'
    ? (src.interpretation as Record<string, unknown>)
    : {};
  const draft = {
    questionId: typeof src.questionId === 'string' && src.questionId.trim() ? src.questionId.trim() : request.question.id,
    interpretation: {
      intent: typeof rawInterp.intent === 'string' && rawInterp.intent.trim() ? rawInterp.intent.trim().slice(0, 300) : request.question.text.slice(0, 200),
      requiredInformation: Array.isArray(rawInterp.requiredInformation)
        ? rawInterp.requiredInformation.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : [],
      jobDependent: typeof rawInterp.jobDependent === 'boolean' ? rawInterp.jobDependent : isRoleFit,
      expectedFormat: typeof rawInterp.expectedFormat === 'string' && rawInterp.expectedFormat.trim()
        ? rawInterp.expectedFormat.trim().slice(0, 100)
        : request.question.options.length ? 'option' : 'paragraph',
      constraints: Array.isArray(rawInterp.constraints)
        ? rawInterp.constraints.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : []
    },
    proposedAnswer: typeof src.proposedAnswer === 'string' ? src.proposedAnswer.slice(0, 4000) : '',
    answerType: typeof src.answerType === 'string' ? src.answerType : undefined,
    supportingEvidenceIds: Array.isArray(src.supportingEvidenceIds)
      ? src.supportingEvidenceIds.filter((x): x is string => typeof x === 'string').slice(0, 12)
      : [],
    provenance: typeof src.provenance === 'string' ? src.provenance : undefined,
    confidence: typeof src.confidence === 'string' ? src.confidence : undefined,
    inferenceExplanation: typeof src.inferenceExplanation === 'string' ? src.inferenceExplanation.slice(0, 600) : '',
    unresolvedReason: typeof src.unresolvedReason === 'string' ? src.unresolvedReason.slice(0, 400) : '',
    unsupportedClaims: Array.isArray(src.unsupportedClaims)
      ? src.unsupportedClaims.filter((x): x is string => typeof x === 'string').slice(0, 12)
      : [],
    uncertainClaims: Array.isArray(src.uncertainClaims)
      ? src.uncertainClaims.filter((x): x is string => typeof x === 'string').slice(0, 12)
      : [],
    clarificationRequired: Boolean(src.clarificationRequired)
  };
  if (draft.questionId !== request.question.id) {
    return {
      ok: false,
      needsRetry: true,
      retryHint: `Use exact questionId="${request.question.id}".`,
      diagnosticMessage: 'Question ID mismatch in provider output.',
      validationStatus: 'invalid-structure'
    };
  }

  // Step 2: Repair evidence IDs (resolve aliases, drop unknown IDs; for empty IDs match exact grounded keywords).
  const byId = new Map<string, AiEvidence>();
  for (const e of allEvidence) {
    if (!byId.has(e.id)) byId.set(e.id, e);
  }
  const resolvedEv: AiEvidence[] = [];
  let droppedBadIds = false;
  for (const id of draft.supportingEvidenceIds) {
    if (byId.has(id)) {
      const hit = byId.get(id)!;
      if (!resolvedEv.includes(hit)) resolvedEv.push(hit);
      continue;
    }
    const key = referenceKeyLoose(id);
    const aliasHit = aliases?.get(key);
    const matched = [...byId.values()].filter((e) => referenceKeyLoose(e.id) === key || e.id === aliasHit);
    if (matched.length === 1) {
      if (!resolvedEv.includes(matched[0])) resolvedEv.push(matched[0]);
      qcNotes.push(`Normalized evidence reference "${id}" -> "${matched[0].id}".`);
    } else {
      droppedBadIds = true;
    }
  }
  if (droppedBadIds) {
    qcNotes.push('Dropped unrecognized evidence reference(s).');
  }
  if (request.question.general) {
    if (resolvedEv.length) qcNotes.push('Cleared candidate evidence IDs from general-knowledge answer.');
    resolvedEv.length = 0;
  } else if (!resolvedEv.length && draft.proposedAnswer.trim() && allEvidence.length) {
    // Only recover evidence IDs that actually corroborate tokens in the answer or role context.
    const ansLower = draft.proposedAnswer.toLowerCase();
    const matched = allEvidence.filter((e) => {
      if (e.id === 'application:context' && applicationFact(request.question.text) === 'positionApplied') return true;
      const tokens = (e.text.toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/g) || []).filter(
        (w) => !['the', 'and', 'for', 'with', 'from', 'that', 'this', 'name', 'role', 'description'].includes(w)
      );
      return tokens.some((t) => ansLower.includes(t));
    });
    const fallbackPool = matched.length
      ? matched.slice(0, 3)
      : isRoleFit
        ? allEvidence.filter((e) => /^(?:resume-intel:)?(?:projects|experience|skills|education)\.\d+$|^report\./.test(e.id)).slice(0, 3)
        : [];
    for (const e of fallbackPool) resolvedEv.push(e);
    if (resolvedEv.length) qcNotes.push('Repaired missing supporting evidence reference(s) from retrieved knowledge.');
  }
  draft.supportingEvidenceIds = resolvedEv.map((e) => e.id);

  // Step 3: Clean meta-explanations, inline citations, and unrequested URLs.
  let ans = draft.proposedAnswer.trim();
  if (ans) {
    const cleaned = stripMetaAndLeaks(ans);
    if (cleaned.cleaned) {
      ans = cleaned.value;
      qcNotes.push('Removed meta-commentary or inline reference leak.');
    }
    const prompt = [request.question.text, request.question.description].join(' ');
    const allowsPaperLink =
      !!request.question.general &&
      questionKind(prompt) === 'reference' &&
      /\b(?:paper|publication)s?\b/i.test(prompt);
    if (!requestsLink(prompt) && !allowsPaperLink && /https?:\/\/|www\./i.test(ans)) {
      ans = withoutLinks(ans);
      qcNotes.push('Stripped unrequested URL from answer.');
    }
  }

  // Step 4: Dropdown / radio / checkbox semantic remapping (never invent options).
  if (ans && request.question.options.length) {
    let remapped: { selected: string[]; inferred: boolean; explanations: string[] } | undefined;
    try {
      remapped = resolveSemanticSelections(ans, request.question);
    } catch {
      // Fall back to matching target role for "Which position are you applying for?"
      if (applicationFact(request.question.text) === 'positionApplied' && appRole) {
        const cleanRole = appRole.replace(/\s+at\s+[^@]+$/i, '').trim();
        const roleHit = resolveSemanticOption(request.question.options, cleanRole);
        if (roleHit) {
          remapped = {
            selected: [roleHit.option],
            inferred: true,
            explanations: [`Mapped target role "${cleanRole}" to available option "${roleHit.option}".`]
          };
        }
      }
    }
    if (!remapped) {
      return {
        ok: false,
        needsRetry: true,
        retryHint: `Return ONLY exact option label(s) from: ${JSON.stringify(request.question.options)}.`,
        diagnosticMessage: `Option mismatch: "${ans.slice(0, 80)}" could not be mapped to available options.`,
        validationStatus: 'option-mismatch'
      };
    }
    if (remapped.selected.join(', ') !== ans) {
      qcNotes.push(`Mapped option "${ans}" -> "${remapped.selected.join(', ')}".`);
      ans = remapped.selected.join(', ');
    }
    if (remapped.inferred) {
      draft.answerType = 'reasonable-inference';
      draft.provenance = 'reasonable-inference';
      if (!draft.inferenceExplanation && remapped.explanations.length) {
        draft.inferenceExplanation = remapped.explanations[0];
      }
    }
    // Check semantic support of chosen option(s)
    for (const opt of remapped.selected) {
      const check = supportedSemanticChoice(opt, request.question.text, resolvedEv, appRole);
      if (!check.supported) {
        return {
          ok: false,
          needsRetry: true,
          retryHint: `Choose only an option supported by the provided candidate evidence from ${JSON.stringify(request.question.options)}, or leave proposedAnswer empty with clarificationRequired=true.`,
          diagnosticMessage: `Option "${opt}" lacked supporting candidate evidence.`,
          validationStatus: 'option-mismatch'
        };
      }
      if (check.inferred && !draft.inferenceExplanation && check.explanation) {
        draft.inferenceExplanation = check.explanation;
        draft.provenance = 'reasonable-inference';
      }
    }
  } else if (ans && !request.question.general) {
    // Step 5: Strip unsupported individual claim sentences while preserving grounded content.
    const sentences = ans.split(/(?<=[.!?])\s+/).filter(Boolean);
    if (sentences.length > 0) {
      const kept = sentences.filter((s) => sentenceSupportedAsAssessment(s, resolvedEv, isRoleFit));
      if (kept.length > 0 && kept.length < sentences.length) {
        ans = kept.join(' ').trim();
        draft.unsupportedClaims = [];
        draft.uncertainClaims = [];
        qcNotes.push(`Removed ${sentences.length - kept.length} unsupported sentence(s) during internal QC.`);
      } else if (kept.length === 0) {
        return {
          ok: false,
          needsRetry: true,
          retryHint:
            'Rewrite using ONLY facts grounded in the provided evidence. Avoid unsupported employment history, metrics, absent technologies, or meta-commentary.',
          diagnosticMessage: 'Generated answer contained no verifiable grounded claims.',
          validationStatus: 'insufficient-evidence'
        };
      } else {
        // Every sentence passed assessment check — reconcile stray self-flags if present.
        if (draft.unsupportedClaims.length || draft.uncertainClaims.length) {
          draft.unsupportedClaims = [];
          draft.uncertainClaims = [];
          qcNotes.push('Cleared reconciled claim flags after assessment check.');
        }
      }
    }
  }

  // Step 6: Automatic shortening for character/word limits.
  if (ans && !request.question.options.length) {
    const trimmed = shortenToLimits(ans, request.question.limits);
    if (trimmed.shortened) {
      ans = trimmed.value;
      qcNotes.push('Automatically shortened answer to fit field limit.');
    }
  }

  // Step 7: Reconcile clarificationRequired vs non-empty answer cleanly.
  if (ans && draft.clarificationRequired) {
    draft.clarificationRequired = false;
    draft.unresolvedReason = '';
    qcNotes.push('Cleared contradictory clarificationRequired flag for grounded answer.');
  }
  if (!ans && !draft.clarificationRequired) {
    if (!allEvidence.length && !request.question.general) {
      draft.clarificationRequired = true;
      draft.unresolvedReason = draft.unresolvedReason || 'No matching details saved in your profile yet.';
      qcNotes.push('Marked empty answer without evidence as needing user input.');
    } else {
      return {
        ok: false,
        needsRetry: true,
        retryHint: 'Provide a concise direct answer using the supplied evidence, or set clarificationRequired=true with a clear unresolvedReason.',
        diagnosticMessage: 'Provider returned an empty answer without requesting clarification.',
        validationStatus: 'invalid-structure'
      };
    }
  }

  // Step 8: Final validation pass to guarantee zero fabricated facts escape!
  draft.proposedAnswer = ans;
  draft.answerType = !ans
    ? 'unresolved'
    : request.question.general
      ? 'general-knowledge'
      : request.question.options.length
        ? 'option-mapping'
        : isRoleFit
          ? 'reasonable-inference'
          : (['direct-fact', 'contextual-narrative', 'option-mapping', 'reasonable-inference', 'general-knowledge', 'unresolved'].includes(draft.answerType || '')
              ? draft.answerType
              : 'contextual-narrative');
  draft.provenance = !ans
    ? 'unresolved'
    : request.question.general
      ? 'general-knowledge'
      : resolvedEv.some((r) => r.id.startsWith('approved-answer:'))
        ? 'approved-history'
        : (draft.answerType === 'reasonable-inference' || draft.provenance === 'reasonable-inference')
          ? 'reasonable-inference'
          : 'evidence-backed';
  draft.confidence = ['high', 'medium', 'low'].includes(draft.confidence || '')
    ? draft.confidence
    : !ans
      ? 'low'
      : draft.provenance === 'reasonable-inference'
        ? 'medium'
        : 'high';

  try {
    const validated = validateAiFirstResult(draft, request, supplementalEvidence, aliases, appRole);
    return {
      ok: true,
      value: {
        ...validated,
        ...(qcNotes.length ? { qcRepaired: true, qcNotes: qcNotes.slice(0, 8) } : {})
      }
    };
  } catch (err) {
    const msg = err instanceof Error && err.message ? err.message : 'Answer did not pass internal quality checks.';
    return {
      ok: false,
      needsRetry: true,
      retryHint: `Fix issue: ${msg}`,
      diagnosticMessage: msg.slice(0, 400),
      validationStatus: classifyValidationStatus(msg)
    };
  }
}

/** Convenience wrapper converting a `AiResult` validation error string into a structured failure object. */
export function buildValidationFailure(
  questionId: string,
  error: unknown
): {
  questionId: string;
  proposedAnswer: '';
  validationError: string;
  validationStatus: ValidationStatus;
} {
  const msg = error instanceof Error && error.message ? error.message.slice(0, 200) : 'AI returned an invalid answer format.';
  return {
    questionId,
    proposedAnswer: '',
    validationError: msg,
    validationStatus: classifyValidationStatus(msg)
  };
}

export function stripAiFirstMeta(r: AiResult): AiResult {
  if ('validationError' in r) {
    return {
      questionId: r.questionId,
      proposedAnswer: '',
      validationError: r.validationError
    };
  }
  return r;
}

export function isMatchOptionExact(options: string[], value: string): boolean {
  return !!matchChoice(options, value);
}
