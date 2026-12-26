import type { AiRequest, AiResult } from './answer-assistance';
import type { FillPlanItem } from '../core/answers/answer-resolver';
import type { UniversalQuestion } from '../core/questions/question-model';
import { questionKind } from './question-policy';

export function canAutomaticallyFill(q: UniversalQuestion, item: FillPlanItem, request: AiRequest,
  result: AiResult, verifiedIds: string[]) {
  if ('validationError' in result || !result.proposedAnswer || result.clarificationRequired ||
      result.unsupportedClaims.length || result.uncertainClaims.length ||
      result.provenance === 'reasonable-inference' || result.confidence === 'low') return false;
  if (!q.controlKey || q.certainty !== 'clear' || q.answerState !== 'empty' ||
      q.autofillStatus !== 'supported' || q.isConsent || q.isRepeatedGroup || q.multiple ||
      !['textarea', 'text', 'select'].includes(q.questionType) || q.uncertainCandidates?.length) return false;
  const prompt = [q.originalText, q.instructions, q.sectionContext].join(' ');
  if (/\b(?:certify|attest\w*|agree|declar\w*|acknowledge|consent|legal|sponsor\w*|criminal|disability|citizen\w*|background check|signature|authorize|ethnicity|salary|religion|veteran|gender|sexual|race)\b/i.test(prompt) ||
      /conflict|competing|multiple (?:saved|matching|possible)|outdated|unreviewed|stale/i.test([item.note, item.decisionReason, ...(item.evidence || [])].join(' '))) return false;
  // Bibliography, preferences and mixed personal assertions deserve a human check.
  if (['reference', 'preference'].includes(questionKind(request.question.text))) return false;
  return request.question.general ? !result.supportingEvidenceIds.length
    : !!result.supportingEvidenceIds.length && result.supportingEvidenceIds.every(id => verifiedIds.includes(id));
}
