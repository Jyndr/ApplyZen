import { whatsAppIntent } from '../../core/questions/whatsapp';
import { HARD_SENSITIVE_RE } from '../../ai/security';
import { contactMeaning, findAnswers, type ApplicationContext } from '../../core/answers/answer-memory';
import {
  buildFillPlan,
  type FillPlanItem,
  type PostFillVerification,
  type UploadStage
} from '../../core/answers/answer-resolver';
import { answersEquivalent, splitInternationalPhone } from '../../core/answers/candidate-identity';
import type { DetectedField } from '../../core/questions/field-classifier';
import type { UniversalExtractionResult, UniversalQuestion } from '../../core/questions/question-model';
import { pending } from '../../features/profile/claim-review';
import type { Knowledge } from '../../features/profile/candidate-knowledge';
import type { Source } from '../../features/profile/candidate-model';
import { scopedKnowledge } from '../../features/resume/scoped-knowledge';
import { compatibleResumes } from '../../features/resume/resume-selection';
import { approvedAnswers } from '../../storage/answer-repository';
import { load } from '../../storage/candidate-repository';

export type FillOutcome = {
  missingOriginal?: boolean;
  value: string;
  ok: boolean;
  reason?: string;
  uploadStage?: UploadStage;
  byApplyZen: boolean;
  verification?: PostFillVerification;
};
interface PagePlanInput {
  savedState?: Awaited<ReturnType<typeof load>>;
  answers: Awaited<ReturnType<typeof approvedAnswers>>;
  context: ApplicationContext;
  primary?: UniversalExtractionResult;
  frameCount: number;
  fieldFrameMap: ReadonlyMap<string, number>;
  allQuestions: UniversalQuestion[];
  allDetectedFields: DetectedField[];
  latestDocument?: Source;
  knowledgeDraft: Knowledge;
  drafts: Map<string, string>;
  outcomes: Map<string, FillOutcome>;
  resumeOverrides?: ReadonlyMap<string, string>;
  explicitResumeId?: string;
}
export function buildPagePlan({
  savedState,
  answers,
  context,
  primary,
  frameCount,
  fieldFrameMap,
  allQuestions,
  allDetectedFields,
  latestDocument,
  knowledgeDraft,
  drafts,
  outcomes,
  resumeOverrides,
  explicitResumeId
}: PagePlanInput): FillPlanItem[] {
  const active = context.resumeHash
    ? savedState?.documents.find((d) => !d.pendingReview && d.hash === context.resumeHash)
    : undefined;
  const doc = active || savedState?.documents.filter(d => !d.pendingReview).at(-1) || (latestDocument?.pendingReview ? undefined : latestDocument);

  const primaryFrameId = primary?.diagnostics.frameId;
  const scopeFields =
    frameCount > 1 && primaryFrameId !== undefined
      ? allDetectedFields.filter((f) => fieldFrameMap.get(f.key) === primaryFrameId)
      : allDetectedFields;
  const hasCountryCodeField = scopeFields.some(
    (f) => f.status !== 'ignored' && f.canonical === 'phoneCountryCode'
  );

  let knowledge = scopedKnowledge(savedState?.knowledge || knowledgeDraft, active?.id);
  // A phone or full name learned on a previous application can also back
  // a split widget or name derivation. Never mutate the profile or infer
  // contact facts from company-specific or stale answers.
  for (const [key, label] of [['phone', 'Phone number'], ['name', 'Full name']] as const) {
    if (!savedState || (knowledge[key] && !pending(knowledge.provenance[key]))) continue;
    const values = findAnswers(label, context, answers, savedState)
      .filter(m => !m.stale && m.answer.memory?.reuseScope === 'global-factual').map(m => m.answer.value);
    if (!values[0] || !values.every(v => answersEquivalent(v, values[0], {
        canonical: key, country: knowledge.location.country }))) continue;
    knowledge = { ...knowledge, [key]: values[0], provenance: {
      ...knowledge.provenance, [key]: { origin: 'user-provided' }
    }};
  }
  const fresh = buildFillPlan(allDetectedFields, knowledge, {
    resumeDocId: doc?.id,
    resumeName: doc?.name,
    jobTitle: primary?.optionalContext?.jobTitle,
    hasCountryCodeField
  });

  return fresh.map((item) => {
    const field = allDetectedFields.find((f) => f.key === item.key)!;
    const question = allQuestions.find((q) => q.controlKey === item.key);
    if (
      field.canonical === 'resume' &&
      field.type === 'file' &&
      !field.existingValue &&
      savedState?.documents.length
    ) {
      const compatible = compatibleResumes(
        savedState.documents,
        {
          ...field,
          instructions: field.label + ' ' + (question?.instructions || '')
        },
        {
          jobTitle: primary?.optionalContext?.jobTitle,
          jobDescription: primary?.optionalContext?.descriptionPreview
        }
      );
      const overrideId = resumeOverrides?.get(field.key) || explicitResumeId;
      const selected = overrideId ? compatible.find(d => d.id === overrideId) : compatible[0];
      if (selected) {
        if (question?.autofillStatus === 'file-manual' && question.certainty === 'clear') {
          item.status = 'ready';
          item.isFile = item.autoFillEligible = item.selected = true;
        }
        item.fileDocId = selected.id;
        item.fileName = item.value = item.displayValue = selected.name;
      } else {
        item.status = 'manual';
        item.autoFillEligible = false;
        item.decision = 'abstain';
        item.selected = false;
        item.note = 'No compatible saved resume. Choose an accepted file on the website.';
      }
    }
    if (question?.certainty === 'unresolved' || question?.uncertainCandidates?.length) {
      item.status = 'manual';
      item.selected = false;
      item.autoFillEligible = false;
      item.decision = 'abstain';
      item.decisionReason = 'Question text is unclear — review on the website';
      item.note = 'Question text is unclear — review on the website';
      return item;
    }
    const itemFrameId = fieldFrameMap.get(item.key);
    const isOtherFrame = frameCount > 1 && primaryFrameId !== undefined && itemFrameId !== primaryFrameId;

    if (isOtherFrame) {
      item.selected = false;
      item.autoFillEligible = false;
    }

    const whatsApp = whatsAppIntent(field);
    if (whatsApp === 'manual') {
      if (field.existingValue) return item;
      return { ...item, status: 'manual', decision: 'abstain', autoFillEligible: false, selected: false,
        value: '', displayValue: '', note: 'Review this WhatsApp question on the website.' };
    }
    const candidates = savedState && !HARD_SENSITIVE_RE.test(field.label) && !question?.isConsent
      ? findAnswers(field.canonical === 'whatsapp' ? 'WhatsApp number' : field.label, context, answers, savedState) : [];
    const applicable = candidates.filter(a => !a.stale);
    const remembered = applicable[0]?.answer;
    const competing = remembered && applicable.some(a => !answersEquivalent(a.answer.value, remembered.value, {
      canonical: field.canonical, label: field.label, country: knowledge.location.country
    }));
    if (field.canonical === 'whatsapp' && !field.existingValue) {
      // A separately saved number overrides confirmed memory, then the mobile fallback.
      // Use the same formatting and constraints for every source.
      if (remembered && (!knowledge.whatsapp?.trim() || pending(knowledge.provenance.whatsapp))) {
        if (competing) return { ...item, status: 'manual', decision: 'abstain', autoFillEligible: false,
          selected: false, value: '', displayValue: '', note: 'Conflicting saved WhatsApp numbers.' };
        const [resolved] = buildFillPlan([field], {
          ...knowledge, whatsapp: remembered.value,
          provenance: { ...knowledge.provenance, whatsapp: { origin: 'user-provided' } }
        }, { hasCountryCodeField });
        Object.assign(item, resolved, { evidence: ['answer-memory:whatsapp'] });
        if (isOtherFrame) item.selected = item.autoFillEligible = false;
      }
    }
    const derivedName = (field.canonical === 'firstName' || field.canonical === 'lastName') &&
      item.evidence?.includes('profile:name');
    if (competing && !field.existingValue && (!item.autoFillEligible || derivedName)) {
      return { ...item, status: 'manual', selected: false, autoFillEligible: false, decision: 'abstain',
        note: 'Conflicting saved answers. Review the value before filling.' };
    }
    const outdated = candidates.find((a) => a.stale);

    if (field.canonical !== 'whatsapp' && !remembered && outdated && !field.existingValue && !item.autoFillEligible && !item.isFile) {
      item.status = 'manual';
      item.selected = false;
      item.autoFillEligible = false;
      item.decision = 'suggest';
      item.decisionReason = 'Saved answer is outdated or needs review';
      item.evidence = [...(item.evidence || []), 'answer-memory:stale'];
      item.value = outdated.answer.value;
      item.displayValue = outdated.answer.value;
      item.note = 'Review saved answer before filling';
    }

    if (
      remembered && field.canonical !== 'whatsapp' &&
      (!item.autoFillEligible || derivedName) &&
      !question?.isConsent &&
      !question?.isRepeatedGroup &&
      field.type !== 'file' &&
      !field.existingValue &&
      field.status !== 'ignored' &&
      field.canonical !== 'consent'
    ) {
      item.value = remembered.value;
      if (contactMeaning(field.label) === 'phone-number' && hasCountryCodeField) {
        const phone = splitInternationalPhone(item.value);
        if (phone.callingCode) item.value = phone.national.replace(/\D/g, '');
      }
      item.displayValue = item.value;
      item.note = undefined;
      item.matchedOption = undefined;
      item.status =
        field.status === 'unsupported'
          ? 'manual'
          : field.options?.length && !field.multiple && !field.options.includes(item.value)
            ? 'manual'
            : 'ready';
      item.selected = item.status === 'ready' && !isOtherFrame;
      item.autoFillEligible = item.status === 'ready' && !isOtherFrame;
      item.decision = item.autoFillEligible ? 'autofill' : 'suggest';
      item.decisionReason = item.autoFillEligible
        ? `Approved saved answer (${remembered.scope || 'application'})`
        : 'Saved answer requires manual selection';
      item.evidence = [...(item.evidence || []), `answer-memory:${remembered.scope || 'approved'}`];
      if (field.options?.includes(item.value)) item.matchedOption = item.value;
    }

    if (item.autoFillEligible && item.value && question && !item.isFile) {
      const { charLimit, maxLength, minLength, wordLimit, minWords } = question.limits;
      const words = item.value.trim().split(/\s+/).length;
      if (item.value.length > Math.min(charLimit ?? Infinity, maxLength ?? Infinity) ||
          item.value.length < (minLength ?? 0) || words > (wordLimit ?? Infinity) || words < (minWords ?? 0)) {
        item.status = 'manual';
        item.selected = item.autoFillEligible = false;
        item.decision = 'suggest';
        item.note = 'Review the saved answer against the website limits.';
      }
    }
    const outcome = outcomes.get(item.key);
    if (field.type === 'file' && outcome && !outcome.ok && field.existingValue) {
      item.fileDocId = resumeOverrides?.get(field.key) || doc?.id;
      item.fileName = doc?.name;
    }
    if (outcome) {
      if (outcome.missingOriginal) item.fileDocId = undefined;
      // Website is the single source of truth:
      // If user cleared the field on the website, remove stale outcome so it returns to unresolved.
      if (outcome.ok && !field.existingValue) {
        outcomes.delete(item.key);
        return item;
      }
      // If user changed the field on the website to a different value, drop stale ApplyZen attribution.
      if (
        outcome.ok &&
        field.existingValue &&
        field.currentValue !== undefined &&
        field.currentValue.trim() !== outcome.value.trim()
      ) {
        outcomes.delete(item.key);
        return item;
      }
      const v = outcome.verification;
      const verifiedOk =
        !v ||
        (v.targetMatched &&
          v.valueApplied &&
          v.constraintsSatisfied &&
          v.acceptedByPage &&
          v.unrelatedUnchanged);
      if (
        outcome.ok &&
        verifiedOk &&
        (field.currentValue === outcome.value ||
          (field.existingValue &&
            !(field.multiple && field.canonical === 'skills' && item.status === 'ready')))
      ) {
        drafts.delete(item.key);
        return {
          ...item,
          value: outcome.value,
          displayValue: field.currentValue || outcome.value,
          status: 'filled',
          decision: 'autofill',
          decisionReason: 'Post-fill verification passed',
          selected: false,
          autoFillEligible: false
        };
      }
      if ((!outcome.ok || !verifiedOk) && field.existingValue && field.type !== 'file' &&
          field.currentValue?.trim() !== outcome.value.trim()) {
        outcomes.delete(item.key);
        return item;
      }
      if (!outcome.ok || !verifiedOk) {
        const failReason =
          item.isFile && outcome.reason
            ? outcome.reason
            : !verifiedOk && v
              ? `Verification failed (${[
                  !v.targetMatched && 'target',
                  !v.valueApplied && 'value',
                  !v.constraintsSatisfied && 'constraints',
                  !v.acceptedByPage && 'rejected by page',
                  !v.unrelatedUnchanged && 'unrelated field changed'
                ]
                  .filter(Boolean)
                  .join(', ')})`
              : outcome.reason;
        return {
          ...item,
          value: outcome.value,
          displayValue: outcome.value,
          status: 'failed',
          decision: 'abstain',
          decisionReason: failReason || 'Fill failed',
          note: failReason,
          selected: false,
          autoFillEligible: false
        };
      }
    }

    const draft = drafts.get(item.key);
    if (draft !== undefined && (draft === field.currentValue || draft === item.value)) {
      drafts.delete(item.key);
    }
    return item;
  });
}
