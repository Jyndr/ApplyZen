import type { AiRequest, AiResult } from './answer-assistance';
import type { FillPlanItem } from '../core/answers/answer-resolver';
import type { UniversalQuestion } from '../core/questions/question-model';
import { isFitQuestion } from './answer-context';
import { papers } from './general-knowledge';
import { questionKind } from './question-policy';

export function canAutomaticallyFill(q: UniversalQuestion, item: FillPlanItem, request: AiRequest,
  result: AiResult, verifiedIds: string[]) {
  if ('validationError' in result || !result.proposedAnswer || result.clarificationRequired ||
      result.unsupportedClaims.length || result.uncertainClaims.length ||
      result.provenance === 'reasonable-inference' || result.confidence === 'low') return false;
  if (q.widgetAdapter === 'generic-combobox' && (!q.options.length || !q.options.includes(result.proposedAnswer))) return false;
  if (!q.controlKey || q.certainty !== 'clear' || q.answerState !== 'empty' ||
      (q.autofillStatus !== 'supported' && !(q.autofillStatus === 'widget-adapter' &&
        ['generic-combobox', 'aria-radiogroup', 'aria-listbox', 'contenteditable'].includes(q.widgetAdapter || ''))) || q.isConsent || q.isRepeatedGroup || q.multiple ||
      q.subFields?.length || (!['textarea', 'text', 'select', 'radio', 'contenteditable'].includes(q.questionType) &&
        !['generic-combobox', 'aria-radiogroup', 'aria-listbox'].includes(q.widgetAdapter || '')) || q.uncertainCandidates?.length) return false;
  const prompt = [q.originalText, q.instructions, q.sectionContext].join(' ');
  if (/\b(?:certify|attest\w*|agree|declar\w*|acknowledge|consent|legal|sponsor\w*|criminal|disability|citizen\w*|background check|signature|authorize|ethnicity|salary|religion|veteran|gender|sexual|race)\b/i.test(prompt) ||
      /conflict|competing|multiple (?:saved|matching|possible)|outdated|unreviewed|stale/i.test([item.note, item.decisionReason, ...(item.evidence || [])].join(' '))) return false;
  const kind = questionKind(request.question.text);
  if (kind === 'preference' && !isFitQuestion(request.question.text)) return false;
  // The existing validator checks URLs against these curated title/link pairs.
  if (kind === 'reference' && (!request.question.general || ![...papers].some(([url, title]) =>
      result.proposedAnswer.includes(url) || result.proposedAnswer.toLowerCase().includes(title.toLowerCase())))) return false;
  return request.question.general ? !result.supportingEvidenceIds.length
    : !!result.supportingEvidenceIds.length && result.supportingEvidenceIds.every(id => verifiedIds.includes(id));
}
