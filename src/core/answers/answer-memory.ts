import { whatsAppNumberLabel } from '../questions/whatsapp';
import { localizedContact } from '../questions/localized-contact';
import type { State } from '../../features/profile/candidate-model';
import { knowledgeEntries, prepareAnswerContext, retrieve, type ReuseScope } from './retrieval';

/** Validation error for an individual learning entry (distinct from storage failures). */
export class LearningValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LearningValidationError';
  }
}
export type ApplicationContext = {
  identity: string;
  session: string;
  resumeHash?: string;
  company?: string;
  role?: string;
};
export type Memory = {
  version: 2;
  resumeHash?: string;
  reuseScope: ReuseScope;
  context: string;
  approvedAt: string;
  expiresAt?: string;
  sources: Record<string, string>;
  snapshot: string;
  origin?: 'user-provided' | 'learned-approved';
  /** Original AI-generated draft before user review/editing (kept distinct from final approved value). */
  generatedAnswer?: string;
  /** True when the candidate edited the AI-generated answer before approving/submitting. */
  userEdited?: boolean;
  /** Evidence IDs used when the original answer was generated. */
  evidenceIds?: string[];
  /** Application context where this answer was confirmed and approved. */
  applicationContext?: {
    company?: string;
    role?: string;
    url?: string;
    submittedAt?: string;
    sessionId?: string;
  };
  /** Distinction between directly entered, AI-generated approved, and user-edited AI answers. */
  learnedProvenance?: 'user-provided' | 'ai-generated-and-user-approved' | 'user-edited-ai-answer';
};
export type StoredAnswer = {
  question: string;
  scope: string;
  value: string;
  savedAt: string;
  memory?: Memory;
};
export const scopes: ReuseScope[] = [
  'application',
  'global-factual',
  'preference',
  'technical',
  'project',
  'role',
  'company'
];
export function inferDefaultScope(question: string, canonical?: string): ReuseScope {
  if (contactMeaning(question) || questionMeaning(question) === 'resume-url') return 'global-factual';
  if (canonical === 'availability' || canonical === 'noticePeriod' || canonical === 'expectedCompensation')
    return 'preference';
  if (
    canonical &&
    [
      'fullName',
      'firstName',
      'middleName',
      'lastName',
      'email',
      'phone',
      'phoneCountryCode',
      'city',
      'state',
      'country',
      'postalCode',
      'street',
      'linkedin',
      'github',
      'portfolio',
      'codingProfile',
      'institution',
      'degree',
      'specialization',
      'graduationYear',
      'gpa'
    ].includes(canonical)
  )
    return 'global-factual';
  if (
    /\b(?:how\s+did\s+you\s+hear|referral|source\s+category|recruitment\s+source|where\s+did\s+you\s+(?:find|see|hear))\b/i.test(
      question
    )
  )
    return 'application';
  const r = restriction(question);
  if (r) return r;
  if (
    /\b(?:previously\s+(?:worked|employed|applied)\s+(?:at|for)|have\s+you\s+ever\s+worked\s+(?:at|for))\b/i.test(
      question
    )
  )
    return 'company';
  return 'application';
}
// Deliberately anchored. Qualifiers such as work, emergency contact, alternate,
// preferred and referee identify different people or facts.
export function contactMeaning(q: string) {
  if (whatsAppNumberLabel(q)) return 'whatsapp-number';
  const label = q.toLowerCase().trim().replace(/[?!.'’:*]/g, '').replace(/\s+/g, ' ')
    .replace(/\s*\((?:optional|required)\)$/, '')
    .replace(/^(?:(?:what is|whats|please provide|provide|enter) )?(?:your |applicant |candidate )?/, '');
  const local = localizedContact(label);
  if (local) return { firstName: 'first-name', lastName: 'last-name', fullName: 'full-name', email: 'email-address' }[local];
  if (/^(?:first name|given name|forename)$/.test(label)) return 'first-name';
  if (/^(?:last name|family name|surname)$/.test(label)) return 'last-name';
  if (/^(?:middle name|additional name)$/.test(label)) return 'middle-name';
  if (/^(?:full name|name)$/.test(label)) return 'full-name';
  if (/^(?:e-?mail)(?: address| id)?$/.test(label)) return 'email-address';
  if (/^(?:(?:mobile|cell)(?: phone)?|telephone|phone|tel)(?: number| no)?$|^contact number$/.test(label))
    return 'phone-number';
}
export function questionMeaning(q: string) {
  const contact = contactMeaning(q);
  if (contact) return contact;
  const text = q
    .toLowerCase()
    .trim()
    .replace(/[?!.'’]/g, '')
    .replace(/\s+/g, ' ');
  // Only narrowly equivalent factual questions are canonicalized. Narrative similarity is insufficient.
  if (
    /\b(?:resume|résumé|curriculum vitae|\bcv\b)\b/.test(text) &&
    /\b(?:url|link|website|web address)\b/.test(text) &&
    !/\b(?:upload|attach|file|document)\b/.test(text)
  )
    return 'resume-url';
  if (
    /^(?:(?:what is|whats|please provide|provide|enter) )?(?:your )?github (?:url|link|profile)(?: url)?$/.test(
      text
    )
  )
    return 'github-url';
  if (
    /^(when can you start|what is your availability|earliest start date|when are you available to start)$/.test(
      text
    )
  )
    return 'availability';
  return text;
}
function restriction(q: string): 'company' | 'role' | undefined {
  if (/\b(company|organization|join us|work here|our mission)\b/i.test(q)) return 'company';
  if (/\b(this role|this position|this job)\b/i.test(q)) return 'role';
}
export function scopeContext(scope: ReuseScope, app: ApplicationContext, project = '') {
  if (scope === 'application') return app.identity;
  if (scope === 'company') return app.company?.trim().toLowerCase() || '';
  if (scope === 'role') return app.role?.trim().toLowerCase() || '';
  if (scope === 'project') return project.trim().toLowerCase();
  return 'candidate';
}
function snapshot(state: State) {
  return JSON.stringify([state.knowledge, state.projects, state.additionalNotes || '']);
}
export function createMemory(
  question: string,
  state: State,
  app: ApplicationContext,
  scope: ReuseScope = 'application',
  project = '',
  expiresAt?: string
): Memory {
  const required = restriction(question);
  if (required && scope !== 'application' && scope !== required)
    throw new LearningValidationError(`This question must remain ${required}-specific or application-specific.`);
  const context = scopeContext(scope, app, project);
  if (scope === 'project' && !questionMeaning(question).includes(context))
    throw new LearningValidationError('Include the project name in the question before saving a project-specific answer.');
  if (!context) throw new LearningValidationError(`Enter the ${scope} context before saving.`);
  if (
    (scope === 'preference' || questionMeaning(question) === 'availability') &&
    (!expiresAt || Date.parse(expiresAt) <= Date.now())
  )
    throw new LearningValidationError('Preferences require a future review date.');
  if (expiresAt && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()))
    throw new LearningValidationError('Choose a future review date.');
  // Manual contact values have no narrative dependencies. Avoid persisting
  // another entire copy of the profile for every learned name or number.
  const independent = scope === 'global-factual' && !!contactMeaning(question);
  const sources = independent ? {} : Object.fromEntries(
    retrieve(question, knowledgeEntries(state, state.documents.find((d) => d.hash === app.resumeHash)?.id))
      .filter((e) => e.approved)
      .map((e) => [e.id, e.text])
  );
  return {
    version: 2,
    ...(app.resumeHash ? { resumeHash: app.resumeHash } : {}),
    reuseScope: scope,
    context,
    approvedAt: new Date().toISOString(),
    expiresAt,
    sources,
    snapshot: independent ? 'contact-v1' : snapshot(state),
    origin: 'user-provided'
  };
}
export function sameResume(m: Memory, app: ApplicationContext) {
  return m.resumeHash
    ? m.resumeHash === app.resumeHash
    : !app.resumeHash || ['preference', 'global-factual'].includes(m.reuseScope);
}
export function answerMatches(a: StoredAnswer, question: string, app: ApplicationContext) {
  const m = a.memory;
  if (!m || !sameResume(m, app) || questionMeaning(a.question) !== questionMeaning(question)) return false;
  const required = restriction(question);
  if (required && m.reuseScope !== 'application' && m.reuseScope !== required) return false;
  // Project answers require the same question, including its project name; never guessed by similarity.
  return m.reuseScope === 'project'
    ? questionMeaning(question).includes(m.context) &&
        questionMeaning(a.question) === questionMeaning(question)
    : m.context === scopeContext(m.reuseScope, app);
}
export function staleReason(a: StoredAnswer, state: State): string | undefined {
  const m = a.memory;
  if (!m) return 'Legacy answer: review its application and reuse scope';
  if (!m.approvedAt) return 'Approval required';
  if (m.expiresAt && (!Number.isFinite(Date.parse(m.expiresAt)) || Date.parse(m.expiresAt) <= Date.now()))
    return 'Review date reached';
  if (m.reuseScope === 'global-factual' && contactMeaning(a.question) && m.snapshot === 'contact-v1' &&
      !Object.keys(m.sources).length) return undefined;
  const entries = knowledgeEntries(state);
  if (
    Object.entries(m.sources).some(
      ([id, text]) => !entries.some((e) => e.id === id && e.approved && e.text === text)
    )
  )
    return 'Supporting candidate information changed';
  // Conservative safety net for dependencies that keyword retrieval cannot identify.
  if (m.snapshot !== snapshot(state)) return 'Candidate information changed — review this answer';
  return undefined;
}
export function findAnswers(
  question: string,
  app: ApplicationContext,
  answers: Record<string, StoredAnswer>,
  state: State
) {
  return Object.values(answers)
    .filter((a) => {
      if (answerMatches(a, question, app)) return true;
      if (a.memory || questionMeaning(a.question) !== questionMeaning(question)) return false;
      try {
        return JSON.parse(a.scope)[0] === JSON.parse(app.identity)[0];
      } catch {
        return false;
      }
    })
    .map((answer) => ({ answer, stale: staleReason(answer, state) }))
    .sort(
      (a, b) => Number(!!a.stale) - Number(!!b.stale) || b.answer.savedAt.localeCompare(a.answer.savedAt)
    );
}

/** Local, evidence-bearing handoff. This never authorizes a network request or generated claim. */
export function prepareAssistance(
  question: string,
  state: State,
  app: ApplicationContext,
  answers: Record<string, StoredAnswer>,
  limits: { jobRequirements?: string; wordLimit?: number; characterLimit?: number } = {}
) {
  const context = prepareAnswerContext(question, state, limits);
  const matches = findAnswers(question, app, answers, state);
  return {
    ...context,
    approvedAnswers: matches.filter((m) => !m.stale).map((m) => m.answer),
    answersNeedingReview: matches.filter((m) => m.stale),
    clarificationRequired: context.clarificationRequired && !matches.some((m) => !m.stale)
  };
}
