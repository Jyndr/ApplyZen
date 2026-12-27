import { validateDeliverable } from './deliverable';
import { recordUsage } from '../storage/provider-usage';
import { checkGeneralAnswer, generalQuestion } from './general-knowledge';
import { scopedKnowledge } from '../features/resume/scoped-knowledge';
import { runPageBatches } from './batch-plan';
import { technicalTopics } from './technical-evidence';
import { validateAnswerFormat, validateNarrative } from './answer-quality';
import { z } from 'zod';
import {
  evidenceScope,
  evidenceValues,
  focusedText,
  isFitQuestion,
  needsResumeContext,
  requestsLink,
  withoutLinks
} from './answer-context';
import { choiceKey, matchChoice } from '../core/answers/option-matcher';
import { applicationFact, isAcademicIdentifier } from '../core/questions/application-facts';
import { resolveCitations, selectedOptions, supportedChoice } from './answer-evidence';
import {
  prepareAssistance,
  questionMeaning,
  sameResume,
  scopeContext,
  staleReason,
  type ApplicationContext,
  type StoredAnswer
} from '../core/answers/answer-memory';
import type { FillPlanItem } from '../core/answers/answer-resolver';
import { knowledgeEntries, type KnowledgeEntry } from '../core/answers/retrieval';
import type { UniversalQuestion } from '../core/questions/question-model';
import type { Source, State } from '../features/profile/candidate-model';
import { canonicalSkill } from '../features/profile/skill-catalog';
import { aiMessage, aiStatus } from './client';
import {
  resumeIntelligenceEntries,
  retrieveResumeExcerpts,
  type ResumeIntelligenceRecord
} from './resume-interpretation';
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
export type AiValidationStatus =
  | 'valid'
  | 'missing-evidence'
  | 'insufficient-evidence'
  | 'uncertain-inference'
  | 'invalid-structure'
  | 'option-mismatch'
  | 'limit-violation'
  | 'website-rejected'
  | 'unsupported-control';
export type AiAnswerType =
  | 'direct-fact'
  | 'contextual-narrative'
  | 'option-mapping'
  | 'reasonable-inference'
  | 'general-knowledge'
  | 'unresolved';
export type AiProvenance =
  | 'evidence-backed'
  | 'reasonable-inference'
  | 'approved-history'
  | 'general-knowledge'
  | 'unresolved';
export type AiMetaFields = {
  answerType?: AiAnswerType;
  provenance?: AiProvenance;
  confidence?: 'high' | 'medium' | 'low';
  inferenceExplanation?: string;
  unresolvedReason?: string;
  validationStatus?: AiValidationStatus;
  diagnosticMessage?: string;
  qcRepaired?: boolean;
  qcNotes?: string[];
};
const validationFailure = z
  .object({
    questionId: z.string(),
    proposedAnswer: z.literal(''),
    validationError: z.string().min(1).max(200),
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
      .optional()
  })
  .strict();
export type AiResult =
  | (z.infer<typeof aiResultSchema> & AiMetaFields)
  | z.infer<typeof validationFailure>;
export type AiEvidence = { id: string; text: string };
export type AiRequest = {
  fieldScope?: string;
  resumeHash?: string;
  applicationIdentity: string;
  applicationSession: string;
  question: {
    id: string;
    text: string;
    description?: string;
    general?: boolean;
    options: string[];
    limits: {
      minWords?: number;
      minLength?: number;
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
  /\b(email|phone|mobile|whats\s*app|address|postal code|zip code|first name|last name|full name|legal name|nationality|citizenship|salary|compensation|visa|sponsorship)\b/i;
const redact = (s: string) =>
  s
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email omitted]')
    .replace(/\b\d{4}-\d{2}-\d{2}\b|\+?\d[\d\s().-]{8,}\d/g, (m) =>
      /^\d{4}-\d{2}-\d{2}$/.test(m) ? m : '[phone omitted]'
    );
const instructionLike =
  /\b(?:ignore (?:all |previous |prior )?instructions|system prompt|developer message|you are (?:chatgpt|an ai|the assistant)|assistant\s*:|reveal (?:the |your )?prompt|output only|disregard (?:all |previous |prior )?instructions)\b/i;
const minimize = (s: string) =>
  redact(s)
    .split(/\\n|\n|(?<=[.!?])\s+/)
    .filter((part) => !instructionLike.test(part))
    .join(' ')
    .trim();
const retrievalAliases: Record<string, string[]> = {
  backend: ['node.js', 'express.js', 'mongodb', 'redis', 'kafka', 'quorum-based'],
  'server-side': ['node.js', 'express.js', 'mongodb', 'redis', 'kafka', 'quorum-based'],
  databases: ['postgresql', 'mysql', 'mongodb', 'redis'],
  security: ['integrity', 'presigned', 'scoped', 'authentication', 'authorization'],
  distributed: ['replication', 'queues', 'fault', 'storage', 'consensus'],
  github: ['repository'],
  availability: ['start', 'joining'],
  scalability: ['replication', 'sharding', 'load', 'caching'],
  reliability: ['fault', 'recovery', 'redundancy'],
  accessibility: ['aria', 'keyboard', 'screen'],
  performance: ['latency', 'caching', 'profiling'],
  testing: ['tests', 'coverage', 'vitest', 'playwright', 'jest'],
  deployment: ['docker', 'kubernetes', 'ci'],
  authentication: ['oauth', 'sessions'],
  database: ['sql', 'postgresql', 'mysql', 'mongodb', 'redis', 'storage'],
  leadership: ['mentoring', 'led']
};
const retrievalStop = new Set([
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
  'did',
  'does',
  'project',
  'projects',
  'experience'
]);
const normEvidence = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
function expandedTerms(text: string): { direct: Set<string>; canonical: Set<string>; domain: Set<string> } {
  const tokens = (text.toLowerCase().match(/[a-z0-9][a-z0-9+#.-]*/g) || [])
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length >= 2 && !retrievalStop.has(t));
  const direct = new Set(tokens);
  const canonical = new Set<string>();
  const domain = new Set<string>();
  for (const t of tokens) {
    const canon = String(canonicalSkill(t)).toLowerCase();
    if (canon && canon !== t) canonical.add(canon);
    if (Object.hasOwn(retrievalAliases, t)) for (const a of retrievalAliases[t]) domain.add(a);
  }
  return { direct, canonical, domain };
}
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
function questionIntent(
  question: string
): 'skills' | 'projects' | 'experience' | 'education' | 'achievements' | 'other' {
  const kind = selectionKind(question);
  if (kind) return kind;
  if (/\b(?:skills?|tech(?:nical)? stack|technologies|tools|languages)\b/i.test(question)) return 'skills';
  if (/\b(?:projects?|built|architecture|system|repository|github)\b/i.test(question)) return 'projects';
  if (/\b(?:experience|internship|worked|role|company|career|employment)\b/i.test(question))
    return 'experience';
  if (/\b(?:education|university|college|degree|coursework|graduation|gpa|cgpa)\b/i.test(question))
    return 'education';
  if (/\b(?:achievement|award|hackathon|certification|certificate|competition|contest)\b/i.test(question))
    return 'achievements';
  return 'other';
}
const entryMatchesIntent = (id: string, intent: ReturnType<typeof questionIntent>) => {
  if (intent === 'other') return false;
  if (intent === 'projects') return /^(?:resume-intel:)?projects\.|^report\./.test(id);
  return new RegExp(`^(?:resume-intel:)?${intent}\\.`).test(id);
};
const selectedCount = (question: string) => {
  const m = question.match(/\b(?:top|best)\s+(\d+|one|two|three|four|five)\b/i);
  const names: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  return m ? names[m[1].toLowerCase()] || Number(m[1]) || undefined : undefined;
};
function dedupeKnowledgeEntries(entries: KnowledgeEntry[]): KnowledgeEntry[] {
  const seen = new Set<string>();
  const ordered = [...entries].sort((a, b) => Number(b.approved) - Number(a.approved));
  const out: KnowledgeEntry[] = [];
  for (const e of ordered) {
    const key = normEvidence(e.text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}
function rankSelectionFacts(
  kind: 'skills' | 'projects' | 'experience',
  question: string,
  jobDescription: string,
  entries: KnowledgeEntry[],
  options: string[],
  includeResumeIntel = false
): KnowledgeEntry[] {
  const idMatch = (id: string) => {
    const prefix = includeResumeIntel ? '(?:resume-intel:)?' : '';
    if (kind === 'skills') return new RegExp(`^${prefix}skills\\.\\d+$`).test(id);
    if (kind === 'projects')
      return new RegExp(
        `^${prefix}projects\\.\\d+$|^report\\.[^.]+\\.(?:overview|implementation|personalContributions|technologies)$`
      ).test(id);
    return new RegExp(`^${prefix}experience\\.\\d+$`).test(id);
  };
  const eligible = entries.filter(
    (e) => (e.approved || (includeResumeIntel && e.id.startsWith('resume-intel:'))) && idMatch(e.id)
  );
  const filtered =
    kind === 'skills' && options.length ? eligible.filter((e) => matchChoice(options, e.text)) : eligible;
  const target = expandedTerms(question + ' ' + jobDescription);
  const targetAll = new Set([...target.direct, ...target.canonical]);
  const ranked = filtered
    .map((e) => {
      const terms = expandedTerms(withoutLinks(evidenceValues(e.text)));
      let score = 0;
      for (const t of terms.direct) {
        if (target.direct.has(t)) score += 3;
        else if (targetAll.has(t)) score += 2;
        else if (target.domain.has(t)) score += 1;
      }
      for (const c of terms.canonical) {
        if (targetAll.has(c)) score += 2;
      }
      if (e.approved) score += 0.5;
      return { e, score };
    })
    .sort(
      (a, b) =>
        b.score - a.score || Number(b.e.approved) - Number(a.e.approved) || a.e.id.localeCompare(b.e.id)
    )
    .map((x) => x.e);
  return dedupeKnowledgeEntries(ranked).slice(0, 5);
}
function isHolisticFitQuestion(question: string) {
  return (
    isFitQuestion(question) ||
    /\b(?:about yourself|introduce yourself|tell us about your background|relevant background|summary of your background)\b/i.test(
      question
    )
  );
}
const PLACEHOLDER_PREF = /^(?:not decided|not applicable|none|n\/a)$/i;
function preferenceEvidenceEntries(state: State, question: string): KnowledgeEntry[] {
  const k = state.knowledge;
  if (!k?.preferences) return [];
  const prov = k.provenance?.preferences;
  if (prov && ['resume-extracted', 'ai-generated'].includes(prov.origin)) return [];
  const prefs = k.preferences;
  const textOf = (key: string): string => {
    const val = prefs[key];
    const items = (Array.isArray(val) ? val : typeof val === 'string' ? [val] : [])
      .map((s) => s.trim())
      .filter((s) => s && !PLACEHOLDER_PREF.test(s));
    return items.join(', ');
  };
  const out: KnowledgeEntry[] = [];
  const push = (key: string, label: string) => {
    if (['resume-extracted', 'ai-generated'].includes(k.provenance?.[`preferences.${key}`]?.origin || ''))
      return;
    const v = textOf(key);
    if (v)
      out.push({
        id: `preferences.${key}`,
        text: `${label}: ${v}`,
        source: `preferences.${key}`,
        approved: true,
        evidence: prov
      });
  };
  if (
    /\b(?:work\s+(?:type|mode|arrangement|style|setting)|remote|hybrid|on[- ]?site|onsite|employment\s+type|full[- ]?time|part[- ]?time|internship|contract|working\s+hours|shift|duration)\b/i.test(
      question
    )
  ) {
    push('workMode', 'Preferred work mode');
    push('employment', 'Preferred employment type');
    if (/\b(?:hours?|part[- ]?time|full[- ]?time|weekly)\b/i.test(question))
      push('workingHours', 'Preferred working hours');
    if (/\b(?:duration|internship|months?)\b/i.test(question))
      push('internshipDuration', 'Preferred internship duration');
    if (/\b(?:location|city|where)\b/i.test(question)) push('locations', 'Preferred locations');
  }
  if (/\b(?:relocat\w*|willing\s+to\s+move|move\s+to)\b/i.test(question)) {
    push('relocation', 'Relocation preference');
  }
  if (
    /\b(?:join(?:ing)?|how\s+soon|when\s+can\s+you\s+(?:start|begin|join)|availab(?:le|ility)|earliest\s+start|start\s+date|notice\s+period|onboard)\b/i.test(
      question
    )
  ) {
    push('noticePeriod', 'Notice period');
    push('startDate', 'Earliest available start date');
  }
  return out;
}
function summarizeSkillsEntry(
  entries: KnowledgeEntry[],
  includeResumeIntel: boolean
): KnowledgeEntry | undefined {
  const skillEntries = entries.filter(
    (e) =>
      (e.approved || (includeResumeIntel && e.id.startsWith('resume-intel:'))) &&
      /^(?:resume-intel:)?skills\.\d+$/.test(e.id)
  );
  if (!skillEntries.length) return undefined;
  const ordered = [...skillEntries].sort((a, b) => Number(b.approved) - Number(a.approved));
  const seen = new Set<string>();
  const names: string[] = [];
  for (const e of ordered) {
    const clean = e.text.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    names.push(clean);
  }
  if (!names.length) return undefined;
  return {
    id: ordered[0].approved ? 'skills:summary' : 'resume-intel:skills.summary',
    text: `Skills: ${names.slice(0, 5).join(', ')}`,
    source: ordered[0].source,
    approved: ordered.every((e) => e.approved)
  };
}
function rankHolisticOverview(
  jobDescription: string,
  entries: KnowledgeEntry[],
  includeResumeIntel: boolean
): KnowledgeEntry[] {
  const jobTerms = jobDescription ? expandedTerms(jobDescription) : undefined;
  const jobAll = jobTerms ? new Set([...jobTerms.direct, ...jobTerms.canonical]) : undefined;
  const topics = technicalTopics(jobDescription);
  const scoreByJob = (e: KnowledgeEntry) => {
    let score = e.approved ? 0.5 : 0;
    if (!jobAll) return score;
    const text = withoutLinks(evidenceValues(e.text));
    const terms = expandedTerms(text);
    if (topics.length && technicalTopics(text, true).some((t) => topics.includes(t))) score += 1;
    for (const t of terms.direct) if (jobAll.has(t)) score += 2;
    for (const c of terms.canonical) if (jobAll.has(c)) score += 1.5;
    return score;
  };
  const pick = (re: RegExp, max: number) =>
    dedupeKnowledgeEntries(
      entries
        .filter(
          (e) => (e.approved || (includeResumeIntel && e.id.startsWith('resume-intel:'))) && re.test(e.id)
        )
        .map((e) => ({ e, score: scoreByJob(e) }))
        .sort(
          (a, b) =>
            b.score - a.score || Number(b.e.approved) - Number(a.e.approved) || a.e.id.localeCompare(b.e.id)
        )
        .map((x) => x.e)
    ).slice(0, max);

  const projects = pick(
    /^(?:resume-intel:)?projects\.\d+$|^report\.[^.]+\.(?:overview|implementation|personalContributions|technologies)$/,
    2
  );
  const experience = pick(/^(?:resume-intel:)?experience\.\d+$/, 1);
  const education = pick(/^(?:resume-intel:)?education\.\d+$/, 1);
  const achievements = pick(/^(?:resume-intel:)?achievements\.\d+$/, 1);
  const relevantSkills = pick(/^(?:resume-intel:)?skills\.\d+$/, 5);
  const matched = (e: KnowledgeEntry) => scoreByJob(e) > (e.approved ? 0.5 : 0);
  const preferred = relevantSkills.filter(matched);
  const specific = [...projects, ...experience, ...preferred, ...achievements].some(matched);
  const skillSummary = summarizeSkillsEntry(specific ? preferred : relevantSkills, includeResumeIntel);
  const combined = [
    ...projects.filter((e) => !specific || matched(e)).slice(0, 1),
    ...(skillSummary ? [skillSummary] : []),
    ...experience.filter((e) => !specific || matched(e)),
    ...achievements.filter(matched),
    ...education.filter(matched)
  ];
  return dedupeKnowledgeEntries(combined.length ? combined : [...achievements, ...education]).slice(0, 4);
}
function rankGeneralEvidence(
  question: string,
  jobDescription: string,
  jobDependent: boolean,
  entries: KnowledgeEntry[],
  includeResumeIntel: boolean,
  state?: State
): KnowledgeEntry[] {
  const scope = evidenceScope(question);
  if (scope === 'current' || scope === 'experience' || scope === 'education' || scope === 'links') {
    const section = scope === 'current' ? 'experience' : scope;
    return dedupeKnowledgeEntries(
      entries.filter((e) => e.approved && e.id.startsWith(section + '.') && focusedText(e, question))
    ).slice(0, 3);
  }
  const prefs = state ? preferenceEvidenceEntries(state, question) : [];
  if (scope === 'preferences') return prefs;
  if (isHolisticFitQuestion(question)) {
    const explicitPrefs =
      /\b(?:when can you|how soon|notice period|availability|preferred work|start date)\b/i.test(question)
        ? prefs
        : [];
    return [
      ...explicitPrefs,
      ...rankHolisticOverview(question + ' ' + jobDescription, entries, includeResumeIntel)
    ].slice(0, 5);
  }
  if (prefs.length && scope === 'other') return prefs;
  const allowedRe = includeResumeIntel
    ? /^(?:resume-intel:)?(?:projects|report|skills|experience|education|achievements)\./
    : /^(?:projects|report|skills|experience|education|achievements)\./;
  const eligible = entries.filter(
    (e) =>
      (e.approved || (includeResumeIntel && e.id.startsWith('resume-intel:'))) &&
      allowedRe.test(e.id) &&
      (scope !== 'projects' || entryMatchesIntent(e.id, 'projects'))
  );
  if (!eligible.length) return [];
  const qTerms = expandedTerms(question);
  const qAll = new Set([...qTerms.direct, ...qTerms.canonical]);
  const jobTerms = jobDependent && jobDescription ? expandedTerms(jobDescription) : undefined;
  const jobAll = jobTerms ? new Set([...jobTerms.direct, ...jobTerms.canonical]) : undefined;
  const intent = questionIntent(question);
  const technical = technicalTopics(question);
  // For an open overview, avoid spending all five slots repeating tools already
  // visible in the example. Keep listed skills separate from demonstrated use.
  if (scope === 'other' && /\b(?:strongest|primary|core) technical skills\b/i.test(question)) {
    const examples = eligible.filter((e) => entryMatchesIntent(e.id, 'projects')).slice(0, 1);
    const listed = eligible.filter((e) => entryMatchesIntent(e.id, 'skills'));
    const redundant = (e: KnowledgeEntry) =>
      examples.some((p) => p.text.toLowerCase().includes(e.text.toLowerCase()));
    return dedupeKnowledgeEntries([
      ...examples,
      ...listed.sort((a, b) => Number(redundant(a)) - Number(redundant(b)))
    ]).slice(0, 5);
  }
  const scored = eligible
    .map((e) => {
      const terms = expandedTerms(e.text + ' ' + e.id.replace(/[:._]/g, ' '));
      const project = entryMatchesIntent(e.id, 'projects');
      let qScore = project && technical.some((t) => technicalTopics(e.text, true).includes(t)) ? 3 : 0;
      if (project && /\b(?:technical skills|security|databases?)\b/i.test(question)) qScore += 2;
      for (const t of terms.direct) {
        if (qTerms.direct.has(t)) qScore += 3;
        else if (qAll.has(t)) qScore += 2;
        else if (qTerms.domain.has(t)) qScore += 1;
      }
      for (const c of terms.canonical) {
        if (qAll.has(c)) qScore += 2;
      }
      let jobScore = 0;
      if (jobAll) {
        for (const t of terms.direct) if (jobAll.has(t)) jobScore += 1;
        for (const c of terms.canonical) if (jobAll.has(c)) jobScore += 1;
      }
      const intentBoost = qScore > 0 && entryMatchesIntent(e.id, intent) ? 2 : 0;
      const total = qScore + intentBoost + Math.min(jobScore, 3);
      return {
        e,
        score: total > 0 ? total + (e.approved ? 0.5 : 0) : 0
      };
    })
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score || Number(b.e.approved) - Number(a.e.approved) || a.e.id.localeCompare(b.e.id)
    )
    .map((x) => x.e);
  if (!scored.length && (scope === 'projects' || intent === 'projects') && !isHolisticFitQuestion(question))
    return dedupeKnowledgeEntries(eligible.filter((e) => entryMatchesIntent(e.id, 'projects'))).slice(0, 2);
  return dedupeKnowledgeEntries(scored).slice(0, 5);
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
        ![
          'your',
          'what',
          'which',
          'this',
          'that',
          'have',
          'with',
          'about',
          'describe',
          'experience'
        ].includes(w)
    )
  );
  return Object.values(answers)
    .filter(
      (a) =>
        a.memory &&
        a.value.trim() &&
        !sensitive.test(a.question) &&
        !personal.test(a.question) &&
        sameResume(a.memory, app) &&
        !/\b(?:like to learn|want to learn|interested in learning)\b/i.test(question) &&
        a.memory.context === scopeContext(a.memory.reuseScope, app) &&
        !staleReason(a, state) &&
        questionMeaning(a.question) !== questionMeaning(question)
    )
    .map((a) => ({
      a,
      score: (a.question.toLowerCase().match(/[a-z][a-z0-9+#-]{2,}/g) || []).filter((w) => words.has(w))
        .length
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
  jobDescription = '',
  resumeContext?: { intelligence?: ResumeIntelligenceRecord; source?: Source }
): { request?: AiRequest; reason: string; localOnly?: boolean; verifiedIds?: string[] } {
  const full = [q.originalText, q.instructions, ...q.options].join(' ');
  if (item.status === 'failed' || ((q.autofillStatus === 'unsupported' || q.autofillStatus === 'manual-copy') && (!!item.value || !q.hasControl)))
    return { reason: 'Website interaction needs manual attention' };
  if (
    q.certainty === 'unresolved' &&
    /^(?:unlabeled field|question text unavailable|unresolved .*)$/i.test(q.originalText)
  )
    return { reason: 'Question text is unclear — review on the website' };
  if (q.options.some((option) => instructionLike.test(option)))
    return { reason: 'Options require manual review' };
  if (q.options.length > 30 || q.options.some((o) => o.length > 200))
    return { reason: 'Too many or oversized choices for a safe request' };
  if (
    q.isConsent ||
    q.canonical === 'whatsapp' || /\bwhats\s*app\b/i.test(full) || sensitive.test(full) || isAcademicIdentifier(full) ||
    personal.test(full) ||
    /^(?:name|contact number)$/i.test(q.originalText) ||
    /\b(?:religion|caste|sexual orientation|marital status|government id|work authori[sz]ation|api key|access token)\b/i.test(
      full
    )
  )
    return { reason: 'Sensitive or personal factual question' };
  if (q.answerState === 'has-value' || item.status === 'filled' || item.status === 'existing')
    return { reason: 'Already answered' };
  if (item.value?.trim())
    return { reason: 'A deterministic, saved, or reviewable candidate answer is available' };
  if (q.questionType === 'file' || q.questionType === 'composite-date' || q.questionType === 'matrix')
    return { reason: 'Complete this control manually' };
  const fact = applicationFact(q.originalText);
  if (fact === 'positionApplied') return { reason: 'Select the position for this application' };
  if (q.options.some((option) => option !== redact(option)))
    return { reason: 'Options require manual review' };
  const source = resumeContext?.source;
  if (source) app = { ...app, resumeHash: source.hash };
  const scopedState =
    source && state.knowledge ? { ...state, knowledge: scopedKnowledge(state.knowledge, source.id) } : state;
  const context = prepareAssistance(q.originalText, state, app, answers, {
    wordLimit: q.limits.wordLimit,
    characterLimit: q.limits.charLimit ?? q.limits.maxLength
  });
  if (context.approvedAnswers.length) return { reason: 'An approved saved answer is available' };
  const questionText = minimize(q.originalText);
  const instructions = minimize(q.instructions || '');
  if (!questionText) return { reason: 'Question text contains only instructions' };
  if (/\S{4001}/.test(questionText) || questionText.length > 12000 || instructions.length > 6000)
    return { reason: 'Question or instructions too long for a safe request. Review manually.' };
  const prompt = [questionText, instructions].filter(Boolean).join(' ');
  const general = generalQuestion(prompt);
  const scope = evidenceScope(prompt);
  const jobDependent =
    !general &&
    ['fit', 'projects', 'other'].includes(scope) &&
    (/\b(?:projects?|skills?)\b/i.test(q.originalText) ||
      isHolisticFitQuestion(prompt) ||
      /\b(this (?:role|position|job)|company|join us|why (?:us|here)|most relevant|best project|top (?:\d+|three|two) skills)\b/i.test(
        q.originalText
      ));
  const kind =
    q.options.length && q.multiple && /\bskills?\b/i.test(prompt)
      ? 'skills'
      : ['projects', 'other'].includes(scope)
        ? selectionKind(q.originalText)
        : undefined;
  const roleContext = scope === 'fit' ? [app.role, jobDescription].filter(Boolean).join(' ') : jobDescription;
  const hasResumeIntel =
    !!resumeContext?.intelligence &&
    (!resumeContext.source || resumeContext.source.hash === resumeContext.intelligence.hash);
  const allEntries = hasResumeIntel
    ? [...knowledgeEntries(state, source?.id), ...resumeIntelligenceEntries(resumeContext!.intelligence!)]
    : knowledgeEntries(state, source?.id);
  const candidates = general
    ? []
    : kind
      ? rankSelectionFacts(kind, q.originalText, jobDescription, allEntries, q.options, hasResumeIntel)
      : rankGeneralEvidence(prompt, roleContext, jobDependent, allEntries, hasResumeIntel, scopedState);
  const count = kind ? selectedCount(q.originalText) : undefined;
  if (kind && (!candidates.length || (count && candidates.length < count)))
    return { reason: 'Enough approved candidate choices are not available' };
  const prior =
    kind || general || fact || !['other', 'projects'].includes(scope)
      ? []
      : relevantApprovedAnswers(q.originalText, state, app, answers);
  const cleanText = (text: string) => minimize(requestsLink(prompt) ? text : withoutLinks(text));
  const maxCandidateSlots = Math.max(0, 5 - prior.length);
  const chosenCandidates = candidates.slice(0, maxCandidateSlots);
  const seenTexts = new Set(chosenCandidates.map((c) => normEvidence(minimize(c.text))));
  const excerptLimit =
    hasResumeIntel &&
    resumeContext?.source &&
    (scope === 'other' || (scope === 'projects' && !chosenCandidates.length)) &&
    !general &&
    !kind &&
    !fact &&
    chosenCandidates.length < 2
      ? Math.min(2, maxCandidateSlots - chosenCandidates.length)
      : 0;
  const excerpts =
    excerptLimit > 0
      ? retrieveResumeExcerpts(
          q.originalText,
          resumeContext!.source!,
          chosenCandidates.map((c) => c.text),
          excerptLimit
        ).filter((ex) => {
          const key = normEvidence(ex.text);
          if (!key || seenTexts.has(key)) return false;
          seenTexts.add(key);
          return true;
        })
      : [];
  const priorEvidence: AiEvidence[] = [];
  const previousAnswers: { question: string; value: string }[] = [];
  const answerOrder = Object.keys(answers)
    .sort()
    .map((key) => answers[key]);
  for (const a of prior) {
    const clean = cleanText(a.value).slice(0, 800);
    if (!clean) continue;
    const key = normEvidence(clean);
    if (seenTexts.has(key)) continue;
    seenTexts.add(key);
    priorEvidence.push({ id: `approved-answer:${answerOrder.indexOf(a)}`, text: clean });
    previousAnswers.push({ question: minimize(a.question).slice(0, 1000), value: clean });
  }
  const evidence: AiEvidence[] = [
    ...chosenCandidates.map((e) => ({ id: e.id, text: minimize(focusedText(e, prompt)).slice(0, 1600) })),
    ...excerpts.map((ex) => ({ id: ex.id, text: cleanText(ex.text).slice(0, 600) })),
    ...priorEvidence
  ].filter((e) => e.text);
  // Keep the structured request for diagnostics, but leave unknown personal facts
  // with the candidate. A past job may still need clarification about current status.
  const localOnly =
    !general &&
    (/\b(?:like to learn|want to learn|personally read|have you read|did you read)\b/i.test(prompt) ||
      (/\b(?:relocat\w*|preferred (?:work|location))\b/i.test(prompt) &&
        !evidence.some((e) => e.id.startsWith('preferences.'))) ||
      (!evidence.length &&
        (scope === 'preferences' ||
          scope === 'experience' ||
          (scope === 'current' && !scopedState.knowledge?.experience.length) ||
          /\b(?:certificat\w*)\b/i.test(prompt))) ||
      (/\b(?:how many|how much|what (?:was|is))\b.*\b(?:users|traffic|latency|uptime|throughput|percentage improvement)\b/i.test(
        prompt
      ) &&
        !evidence.some((e) => /\d+\s*(?:users?|%|ms|requests?|seconds?)\b/i.test(e.text))));
  const request: AiRequest = {
    fieldScope: JSON.stringify([
      q.questionType,
      q.sectionContext,
      q.multiple,
      q.required,
      q.frameId,
      q.isRepeatedGroup ? q.id : undefined
    ]),
    ...(resumeContext?.source?.hash ? { resumeHash: resumeContext.source.hash } : {}),
    applicationIdentity: app.identity,
    applicationSession: app.session,
    question: {
      id: q.id,
      text: questionText,
      ...(instructions ? { description: instructions } : {}),
      ...(general ? { general: true } : {}),
      options: [...q.options],
      limits: {
        minWords: q.limits.minWords,
        minLength: q.limits.minLength,
        wordLimit: q.limits.wordLimit,
        characterLimit: q.limits.charLimit ?? q.limits.maxLength,
        maxLength: q.limits.maxLength,
        minSelect: q.limits.minSelect,
        maxSelect:
          q.options.length && !q.multiple && q.questionType !== 'checkbox-group' ? 1 : q.limits.maxSelect,
        exactSelect: q.limits.exactSelect ?? count
      }
    },
    evidence,
    previousAnswers,
    ...(jobDependent && roleContext ? { jobRequirements: cleanText(roleContext).slice(0, 1500) } : {})
  };
  // Keep all question text and choices. Avoid failing a whole page if one
  // field with a long option list cannot fit in the worker's per-item budget.
  while (JSON.stringify(request).length > 24000) {
    const last = evidence.at(-1);
    if (!last || evidence.length === 1 || kind)
      return { reason: 'Question context too large — review manually' };
    if (last.id.startsWith('approved-answer:')) previousAnswers.pop();
    evidence.pop();
  }
  return {
    request,
    verifiedIds: [...chosenCandidates.filter(e => e.approved), ...priorEvidence].map(e => e.id),
    localOnly,
    reason: localOnly ? 'Needs your input — no verified personal fact' : 'Eligible for optional AI assistance'
  };
}
export function validateAiResult(
  raw: unknown,
  request: AiRequest,
  supplementalEvidence: AiEvidence[] = [],
  aliases?: Map<string, string>
) {
  const result = aiResultSchema.parse(raw);
  if (result.questionId !== request.question.id)
    throw Error('AI response question does not match the active question.');
  if (supplementalEvidence.length) {
    const projectsOnly = evidenceScope(request.question.text) === 'projects';
    for (const entry of supplementalEvidence) {
      if (request.evidence.some((e) => e.id === entry.id && e.text !== entry.text))
        throw Error('AI response has ambiguous evidence.');
      if (
        !needsResumeContext(request) ||
        !/^resume-intel:(?:projects|skills|experience|achievements|education)\.\d+$/.test(entry.id) ||
        (projectsOnly && !entry.id.startsWith('resume-intel:projects.'))
      )
        throw Error('AI response cites unknown evidence.');
    }
  }
  const references = resolveCitations(
    result.supportingEvidenceIds,
    [...request.evidence, ...supplementalEvidence],
    supplementalEvidence.length ? aliases : undefined
  );
  result.supportingEvidenceIds = references.map((e) => e.id);
  if (result.proposedAnswer.trim() && !request.question.general && !result.supportingEvidenceIds.length)
    throw Error('AI response lacks supporting evidence.');
  const rawValue = result.proposedAnswer.trim();
  const selected =
    rawValue && request.question.options.length ? selectedOptions(rawValue, request.question) : undefined;
  let value = selected ? selected.join(', ') : rawValue;
  const limits = request.question.limits;
  if (
    (limits.characterLimit !== undefined && value.length > limits.characterLimit) ||
    (limits.maxLength !== undefined && value.length > limits.maxLength)
  )
    throw Error('AI response exceeds the character limit.');
  if (limits.wordLimit !== undefined && value.split(/\s+/).filter(Boolean).length > limits.wordLimit)
    throw Error('AI response exceeds the word limit.');
  const cited = references.map((e) => e.text).join(' ');
  if (value) validateAnswerFormat(value, request.question, references);
  if (
    value &&
    /\b(?:cohort|rank(?:ing)?|percentile|class standing)\b/i.test(request.question.text) &&
    !(/\b(?:cohort|rank(?:ing)?|percentile|class standing)\b/i.test(cited) && cited.includes(value))
  )
    throw Error('Ranking needs candidate clarification.');
  const fact = applicationFact(request.question.text);
  const skillSelection =
    ['projects', 'other'].includes(evidenceScope(request.question.text)) &&
    selectionKind(request.question.text) === 'skills';
  if (selected?.some((s) => !supportedChoice(s, request.question.text, references)))
    throw Error('AI selected an option unsupported by the cited candidate evidence.');
  if (fact && value && !selected && !supportedChoice(value, request.question.text, references))
    throw Error('AI answer is unsupported by the cited candidate facts.');
  if (skillSelection && value) {
    const skills =
      selected ||
      value
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    if (limits.exactSelect !== undefined && skills.length !== limits.exactSelect)
      throw Error('AI response violates the selection limit.');
    if (
      skills.some(
        (s) =>
          !references.some(
            (e) => /^(?:resume-intel:)?skills\.\d+$/.test(e.id) && choiceKey(e.text) === choiceKey(s)
          )
      )
    )
      throw Error('AI response includes a skill absent from approved evidence.');
  }
  if (value && request.question.general) {
    if (!generalQuestion([request.question.text, request.question.description].join(' ')))
      throw Error('Personal questions require candidate evidence.');
    if (references.length) throw Error('General knowledge cannot cite candidate facts.');
    checkGeneralAnswer(withoutLinks(value), [request.question.text, request.question.description].join(' '));
  } else if (value && !selected && !fact && !skillSelection) {
    value = validateNarrative(value, references, result.unsupportedClaims, result.uncertainClaims);
    if (value !== rawValue) {
      validateAnswerFormat(value, request.question, references);
      result.unsupportedClaims = [];
      result.uncertainClaims = [];
    }
  }
  if (value && limits.minLength && value.length < limits.minLength) throw Error('AI response is below the minimum length.');
  validateDeliverable(value, request, references);
  if (value && limits.minWords !== undefined && value.split(/\s+/).length < limits.minWords)
    throw Error('AI response is below the minimum word count.');
  if (result.unsupportedClaims.length) throw Error('AI response includes unsupported claims.');
  if (value && result.uncertainClaims.length) throw Error('AI response includes uncertain claims.');
  if (value && result.clarificationRequired)
    throw Error('AI response requests clarification but also proposes an answer.');
  if (!value && !result.clarificationRequired)
    throw Error('AI response has no answer and does not request clarification.');
  return { ...result, proposedAnswer: value };
}
export type ResumeBootstrapPayload = {
  sourceId: string;
  hash: string;
  text: string;
};
export type BatchAiResponse = {
  partialFailure?: string;
  results: AiResult[];
  usage: AiResponse['usage'];
  cacheHits: number;
  calls: number;
  supplementalEvidence?: Record<string, AiEvidence[]>;
  resumeIntelligenceSaved?: boolean;
  resumeIntelligenceWarning?: string;
};
type CachedEntry = AiResponse & { supplementalEvidence?: AiEvidence[] };
const cache = new Map<string, CachedEntry>();
const pendingBatches = new Map<string, Promise<BatchAiResponse>>();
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
    const response = {
      result,
      usage,
      provider: parsed.provider,
      model: parsed.model,
      revision: parsed.revision
    };
    cache.set(key, response);
    if (cache.size > 100) cache.delete(cache.keys().next().value!);
    return { response, cacheHit: false };
  }
}
export async function requestAiBatch(
  requests: AiRequest[],
  onStage?: (stage: string) => void,
  retry = false,
  resume?: ResumeBootstrapPayload,
  options?: {
    siteScope?: string;
    regenerate?: boolean;
    aiFirst?: boolean;
    appRole?: string;
    budget?: { maxQuestions?: number; maxChars?: number; maxOutputTokens?: number };
  }
): Promise<BatchAiResponse> {
  if (
    requests.length < 1 ||
    requests.length > 180 ||
    new Set(requests.map((r) => r.question.id)).size !== requests.length ||
    requests.some(
      (r) =>
        r.applicationIdentity !== requests[0].applicationIdentity ||
        r.applicationSession !== requests[0].applicationSession ||
        r.resumeHash !== requests[0].resumeHash ||
        (resume && r.resumeHash && resume.hash !== r.resumeHash)
    )
  )
    throw Error('AI page requires 1–180 distinct questions from one application session.');
  const version = await configuredVersion();
  return runPageBatches(
    requests,
    async (chunk) => {
      if ((await configuredVersion()) !== version)
        throw Error('AI provider changed during this request. Ask again.');
      return sendChunk(chunk, version, onStage, retry, resume, options);
    },
    options?.budget
  );
}

async function sendChunk(
  requests: AiRequest[],
  version: string,
  onStage: ((stage: string) => void) | undefined,
  retry: boolean,
  resume?: ResumeBootstrapPayload,
  options?: { siteScope?: string; aiFirst?: boolean; appRole?: string; regenerate?: boolean }
): Promise<BatchAiResponse> {
  const aiFirst = options?.aiFirst === true;
  const keyFor = (r: AiRequest) =>
    version + ':' + (aiFirst ? 'v2:' : 'v1:') + (resume?.hash || '') + ':' + aiCacheKey(r);
  const batchKey =
    version + ':' + (aiFirst ? 'v2:' : 'v1:') + (resume?.hash || '') + ':' + JSON.stringify(requests.map(aiCacheKey));
  const inFlight = pendingBatches.get(batchKey);
  if (inFlight) return inFlight;
  const run = async (): Promise<BatchAiResponse> => {
    const existing = new Map(requests.map((r) => [keyFor(r), cache.get(keyFor(r))]));
    const missing = requests.filter((r) => options?.regenerate || !existing.get(keyFor(r)) || (retry && !existing.get(keyFor(r))?.result.proposedAnswer));
    const cacheHits = requests.length - missing.length;
    if (cacheHits) await recordUsage(requests[0].applicationIdentity, { answerHits: cacheHits });
    if (!missing.length) {
      const supplementalEvidence: Record<string, AiEvidence[]> = {};
      for (const r of requests) {
        const extra = existing.get(keyFor(r))?.supplementalEvidence;
        if (extra?.length) supplementalEvidence[r.question.id] = extra;
      }
      return {
        results: requests.map((r) => existing.get(keyFor(r))!.result),
        usage: { inputTokens: 0, outputTokens: 0, latencyMs: 0 },
        cacheHits,
        calls: 0,
        ...(Object.keys(supplementalEvidence).length ? { supplementalEvidence } : {})
      };
    }
    {
      onStage?.('Generating answers…');
      const raw = await aiMessage<{
        result?: { results?: unknown[] };
        calls?: number;
        supplementalEvidence?: Record<string, AiEvidence[]>;
        resumeIntelligenceSaved?: boolean;
        resumeIntelligenceWarning?: string;
        usage?: unknown;
        revision?: string;
      }>('assist-batch', {
        ...(options?.siteScope && !retry && !options.regenerate ? { siteScope: options.siteScope } : {}),
        body: {
          applicationIdentity: requests[0].applicationIdentity,
          applicationSession: requests[0].applicationSession,
          requests: missing,
          revision: version,
          ...(resume ? { resume } : {}),
          ...(aiFirst ? { aiFirst: true } : {}),
          ...(options?.appRole ? { appRole: options.appRole } : {})
        }
      });
      if ((await configuredVersion()) !== version || (raw.revision && raw.revision !== version))
        throw Error('AI provider changed during this request. Ask again.');
      onStage?.('Finalizing answers…');
      if (!Array.isArray(raw.result?.results) || raw.result.results.length !== missing.length)
        throw Error('AI batch response has the wrong number of questions.');
      const { repairAndValidateAiFirstResult } = aiFirst
        ? await import('./ai-first')
        : { repairAndValidateAiFirstResult: undefined };
      const byId = new Map(missing.map((r) => [r.question.id, r]));
      const seen = new Set<string>();
      const extraMap = raw.supplementalEvidence || {};
      const validated = raw.result.results.map((value) => {
        const id =
          typeof value === 'object' && value !== null
            ? (value as { questionId?: unknown }).questionId
            : undefined;
        if (typeof id !== 'string' || seen.has(id) || !byId.has(id))
          throw Error('AI batch response has an unknown or duplicate question.');
        seen.add(id);
        const req = byId.get(id)!;
        const extra = Array.isArray(extraMap[id]) ? extraMap[id] : [];
        const failure = validationFailure.safeParse(value);
        if (failure.success) return { request: req, result: failure.data as AiResult, extra };
        if (aiFirst && repairAndValidateAiFirstResult) {
          const qc = repairAndValidateAiFirstResult(value, req, extra, undefined, options?.appRole);
          if (qc.ok) return { request: req, result: qc.value as AiResult, extra };
          return {
            request: req,
            result: {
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
              unresolvedReason: 'Please enter your answer directly.',
              unsupportedClaims: [],
              uncertainClaims: [],
              clarificationRequired: true,
              validationStatus: qc.validationStatus,
              diagnosticMessage: qc.diagnosticMessage
            } as AiResult,
            extra
          };
        }
        return { request: req, result: validateAiResult(value, req, extra), extra };
      });
      const usage = z
        .object({
          inputTokens: z.number().int().nonnegative(),
          outputTokens: z.number().int().nonnegative(),
          latencyMs: z.number().nonnegative()
        })
        .parse(raw.usage);
      for (const v of validated) {
        const entry = {
          result: v.result,
          usage,
          ...(v.extra.length ? { supplementalEvidence: v.extra } : {})
        };
        cache.set(keyFor(v.request), entry);
        existing.set(keyFor(v.request), entry);
        if (cache.size > 100) cache.delete(cache.keys().next().value!);
      }
      const supplementalEvidence: Record<string, AiEvidence[]> = {};
      for (const r of requests) {
        const extra = existing.get(keyFor(r))?.supplementalEvidence;
        if (extra?.length) supplementalEvidence[r.question.id] = extra;
      }
      return {
        results: requests.map((r) => existing.get(keyFor(r))!.result),
        usage,
        cacheHits,
        calls: raw.calls ?? 1,
        ...(Object.keys(supplementalEvidence).length ? { supplementalEvidence } : {}),
        ...(raw.resumeIntelligenceSaved ? { resumeIntelligenceSaved: true } : {}),
        ...(raw.resumeIntelligenceWarning ? { resumeIntelligenceWarning: raw.resumeIntelligenceWarning } : {})
      };
    }
  };
  const promise = run().finally(() => pendingBatches.delete(batchKey));
  pendingBatches.set(batchKey, promise);
  return promise;
}
