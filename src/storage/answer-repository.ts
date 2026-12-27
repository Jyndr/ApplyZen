import { z } from 'zod';
import {
  scopes,
  createMemory,
  LearningValidationError,
  questionMeaning,
  type ApplicationContext,
  type StoredAnswer
} from '../core/answers/answer-memory';
import { answersEquivalent } from '../core/answers/candidate-identity';
import type { ReuseScope } from '../core/answers/retrieval';
import type { DetectedField } from '../core/questions/field-classifier';
import { load, save } from './candidate-repository';
export type Answer = StoredAnswer;
export function answerKey(question: string, url: string) {
  const u = new URL(url);
  return JSON.stringify([u.origin + u.pathname + u.search, question.trim().replace(/\s+/g, ' ')]);
}
const storedAnswer = z.object({
  question: z.string(),
  value: z.string(),
  scope: z.string(),
  savedAt: z.string(),
  memory: z
    .object({
      version: z.literal(2),
      reuseScope: z.enum(scopes),
      context: z.string().min(1),
      approvedAt: z.string().min(1),
      sources: z.record(z.string(), z.string()),
      snapshot: z.string(),
      expiresAt: z.string().optional(),
      resumeHash: z.string().min(1).optional(),
      origin: z.enum(['user-provided', 'learned-approved']).optional(),
      generatedAnswer: z.string().optional(),
      userEdited: z.boolean().optional(),
      evidenceIds: z.array(z.string()).optional(),
      applicationContext: z
        .object({
          company: z.string().optional(),
          role: z.string().optional(),
          url: z.string().optional(),
          submittedAt: z.string().optional(),
          sessionId: z.string().optional()
        })
        .optional(),
      learnedProvenance: z
        .enum(['user-provided', 'ai-generated-and-user-approved', 'user-edited-ai-answer'])
        .optional()
    })
    .optional()
});
export async function approvedAnswers(): Promise<Record<string, Answer>> {
  const raw = (await chrome.storage.local.get('approvedAnswers')).approvedAnswers;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(([, value]) => storedAnswer.safeParse(value).success)
  ) as Record<string, Answer>;
}
export async function remember(...args: Parameters<typeof saveAnswer>): Promise<boolean> {
  // chrome.storage.local writes the entire map, including from expanded views.
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request('applyzen-approved-answers', () => saveAnswer(...args)) : saveAnswer(...args);
}
async function saveAnswer(
  field: DetectedField,
  value: string,
  url: string,
  replace = false,
  reuse?: {
    app: ApplicationContext;
    scope: ReuseScope;
    project?: string;
    expiresAt?: string;
    origin?: 'learned-approved';
    generatedAnswer?: string;
    userEdited?: boolean;
    evidenceIds?: string[];
    learnedProvenance?: 'user-provided' | 'ai-generated-and-user-approved' | 'user-edited-ai-answer';
    submittedAt?: string;
  }
): Promise<boolean> {
  if (field.status === 'ignored' || field.type === 'file')
    throw new LearningValidationError('This field cannot be remembered.');
  if (value.length > 50000) throw new LearningValidationError('Answer is too long.');
  if (questionMeaning(field.label) === 'resume-url') {
    try {
      const parsed = new URL(value);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw Error();
    } catch {
      throw new LearningValidationError('Enter a valid public HTTP or HTTPS resume link.');
    }
  }
  const state = await load();
  const k = state.knowledge!;
  const scalar: Record<string, string> = { firstName: 'firstName', middleName: 'middleName', lastName: 'lastName', fullName: 'name', email: 'email', phone: 'phone', whatsapp: 'whatsapp' };
  const location: Record<string, string> = {
    city: 'city',
    state: 'state',
    country: 'country',
    postalCode: 'postalCode',
    street: 'street'
  };
  const pref: Record<string, string> = {
    relocation: 'relocation',
    availability: 'startDate',
    noticePeriod: 'noticePeriod',
    expectedCompensation: 'compensation',
    workAuthorization: 'workAuthorization'
  };
  const linkTypes: Record<string, string> = {
    linkedin: 'LinkedIn',
    github: 'GitHub',
    portfolio: 'Portfolio / other',
    codingProfile: 'Coding profile'
  };
  const canonical = field.canonical || '';
  let old = '',
    set: (() => void) | undefined;
  if (scalar[canonical]) {
    const key = scalar[canonical] as 'name' | 'firstName' | 'middleName' | 'lastName' | 'email' | 'phone' | 'whatsapp';
    if (key === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      throw new LearningValidationError('Enter a valid email.');
    old = k[key] || '';
    set = () => {
      k[key] = value;
      if (key === 'name' || key === 'email' || key === 'phone') state.profile[key] = value;
      k.provenance[key] = { origin: 'user-provided' };
    };
  } else if (linkTypes[canonical]) {
    const wantType = linkTypes[canonical];
    const idx = k.links.findIndex(
      (l) =>
        (l.type || '').toLowerCase() === wantType.toLowerCase() ||
        (canonical === 'portfolio' && (l.type || '').toLowerCase().startsWith('portfolio'))
    );
    old = idx >= 0 ? k.links[idx].url || '' : '';
    set = () => {
      if (idx >= 0) {
        const same = k.links[idx].url === value;
        k.links[idx] = { type: k.links[idx].type || wantType, url: value };
        k.provenance[`links.${idx}`] = {
          ...k.provenance[`links.${idx}`],
          origin: same && k.provenance[`links.${idx}`]?.sourceId ? 'user-reviewed' : 'user-provided'
        };
      } else {
        k.links.push({ type: wantType, url: value });
        k.provenance[`links.${k.links.length - 1}`] = { origin: 'user-provided' };
      }
    };
  } else if (location[canonical]) {
    const key = location[canonical] as keyof typeof k.location;
    old = k.location[key];
    set = () => {
      k.location[key] = value;
      k.provenance['location.' + key] = { origin: 'user-provided' };
    };
  } else if (canonical === 'location' && !field.options?.length) {
    old =
      k.legacy.location || [k.location.city, k.location.state, k.location.country].filter(Boolean).join(', ');
    set = () => {
      k.legacy.location = value;
      k.provenance.location = { origin: 'user-provided' };
    };
  } else if (
    pref[canonical] &&
    canonical !== 'workAuthorization' &&
    canonical !== 'expectedCompensation' &&
    (canonical !== 'availability' || field.type === 'date')
  ) {
    const key = pref[canonical];
    const v =
      canonical === 'relocation' ? (value === 'true' ? 'Yes' : value === 'false' ? 'No' : value) : value;
    old = String(k.preferences[key] || '');
    if (old === v) return true;
    set = () => {
      k.preferences[key] = v;
      k.provenance.preferences = { origin: 'user-provided' };
    };
  }
  if (set && (!reuse || (replace && reuse.scope === 'global-factual' && !!old))) {
    if (
      old &&
      answersEquivalent(old, value, {
        canonical,
        label: field.label,
        country: k.location.country
      })
    )
      return true;
    if (old && old !== value && !replace) return false;
    set();
    await save({ ...state, knowledge: k });
    return true;
  }
  const stored = (await chrome.storage.local.get('approvedAnswers')).approvedAnswers;
  const answers = await approvedAnswers();
  const memory = reuse
    ? createMemory(field.label, state, reuse.app, reuse.scope, reuse.project, reuse.expiresAt)
    : undefined;
  if (memory && reuse?.origin) memory.origin = reuse.origin;
  if (memory && reuse) {
    if (reuse.generatedAnswer !== undefined) memory.generatedAnswer = reuse.generatedAnswer;
    if (reuse.userEdited !== undefined) memory.userEdited = reuse.userEdited;
    if (reuse.evidenceIds?.length) memory.evidenceIds = [...reuse.evidenceIds];
    if (reuse.learnedProvenance) memory.learnedProvenance = reuse.learnedProvenance;
    memory.applicationContext = {
      ...(reuse.app.company ? { company: reuse.app.company } : {}),
      ...(reuse.app.role ? { role: reuse.app.role } : {}),
      ...(url ? { url } : {}),
      ...(reuse.submittedAt ? { submittedAt: reuse.submittedAt } : {}),
      ...(reuse.app.session ? { sessionId: reuse.app.session } : {})
    };
  }
  const key = memory
    ? JSON.stringify([
        field.label,
        memory.reuseScope,
        memory.context,
        ...(memory.resumeHash ? [memory.resumeHash] : [])
      ])
    : answerKey(field.label, url);
  const equivalent = memory
    ? Object.entries(answers).find(
        ([, a]) =>
          a.memory?.reuseScope === memory.reuseScope &&
          a.memory.context === memory.context &&
          a.memory.resumeHash === memory.resumeHash &&
          questionMeaning(a.question) === questionMeaning(field.label)
      )
    : undefined;
  const target = equivalent?.[0] || key;
  old = answers[target]?.value || '';
  if (
    old &&
    !replace &&
    answersEquivalent(old, value, { canonical, label: field.label, country: k.location.country })
  )
    return true;
  if (old && old !== value && !replace) return false;
  if (target !== key && replace) delete answers[target];
  answers[key] = { question: field.label, scope: key, value, memory, savedAt: new Date().toISOString() };
  // Preserve legacy records outside the current schema. Verify the exact
  // write before removing the pending review row, including on retry.
  const next = { ...(stored as Record<string, unknown>), ...answers };
  if (target !== key && replace) delete next[target];
  await chrome.storage.local.set({ approvedAnswers: next });
  const verified = (await approvedAnswers())[key];
  if (!verified || verified.value !== value || verified.savedAt !== answers[key].savedAt ||
      verified.memory?.context !== memory?.context || verified.memory?.reuseScope !== memory?.reuseScope)
    throw Error('The saved answer could not be verified. Please retry.');
  return true;
}
