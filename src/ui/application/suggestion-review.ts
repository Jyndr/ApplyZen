import { evidenceValues } from '../../ai/answer-context';
import type { AiRequest, AiResult } from '../../ai/answer-assistance';
import type { FillPlanItem } from '../../core/answers/answer-resolver';
import type { DetectedField } from '../../core/questions/field-classifier';
import type { UniversalQuestion } from '../../core/questions/question-model';

interface ReviewEntry {
  q: UniversalQuestion;
  item: FillPlanItem;
}
interface SuggestionReview {
  batchPending: boolean;
  aiFailure: string;
  reviewEntries: ReviewEntry[];
  copyText: (text: string, button: HTMLButtonElement) => Promise<void>;
  aiSuggestions: ReadonlyMap<string, { request: AiRequest; result: AiResult }>;
  aiReviewDrafts: Map<string, string>;
  validationErrors: ReadonlyMap<string, string>;
  allDetectedFields: DetectedField[];
  retry: () => void;
  focus: (q: UniversalQuestion) => Promise<void>;
  reject: (key: string) => void;
  approve: (
    entry: ReviewEntry,
    field: DetectedField,
    value: string
  ) => Promise<void>;
}
export function suggestionReview({
  batchPending,
  aiFailure,
  reviewEntries,
  copyText,
  aiSuggestions,
  aiReviewDrafts,
  validationErrors,
  allDetectedFields,
  retry: onRetry,
  focus,
  reject: onReject,
  approve: onApprove
}: SuggestionReview) {
  const section = document.createElement('section');
  section.className = 'card ai-review-section';
  section.id = 'ai-review-section';
  const heading = document.createElement('h2');
  heading.textContent = 'AI suggestions';
  section.append(heading);
  if (batchPending) {
    const loading = document.createElement('p');
    loading.textContent = 'Preparing answers…';
    section.append(loading);
  }
  if (aiFailure) {
    const error = document.createElement('p');
    error.setAttribute('role', 'alert');
    error.textContent = aiFailure;
    section.append(error);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn-secondary btn-sm';
    retry.textContent = 'Retry AI for this page';
    retry.onclick = onRetry;
    section.append(retry);
  }
  for (const entry of reviewEntries) {
    const suggestion = aiSuggestions.get(entry.item.key)!;
    if ('validationError' in suggestion.result) continue;
    const card = document.createElement('div');
    card.className = 'ui-q-card ai-review-item';
    const key = entry.item.key;
    card.dataset.fieldKey = key;
    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'ui-q-label';
    label.textContent = entry.q.originalText;
    label.onclick = () => void focus(entry.q);
    card.append(label);
    const metaRow = document.createElement('div');
    metaRow.className = 'ai-meta-row';
    const badge = document.createElement('span');
    const prov = suggestion.request.question.general
      ? 'general-knowledge'
      : suggestion.result.provenance || 'evidence-backed';
    if (prov === 'reasonable-inference') {
      badge.className = 'pill-info ai-prov-badge badge-inference';
      badge.textContent = 'Reasonable inference';
    } else if (prov === 'approved-history') {
      badge.className = 'pill-ok ai-prov-badge badge-history';
      badge.textContent = 'Approved history';
    } else if (prov === 'general-knowledge') {
      badge.className = 'pill-muted ai-prov-badge badge-general';
      badge.textContent = 'General knowledge';
    } else {
      badge.className = 'pill-ok ai-prov-badge badge-evidence';
      badge.textContent = 'Evidence-backed';
    }
    metaRow.append(badge);
    if (suggestion.result.confidence) {
      const conf = document.createElement('span');
      conf.className = 'ai-conf-label';
      conf.textContent = `${suggestion.result.confidence} confidence`;
      metaRow.append(conf);
    }
    card.append(metaRow);
    if (suggestion.result.inferenceExplanation) {
      const infNote = document.createElement('p');
      infNote.className = 'helper-text ai-inference-note';
      infNote.textContent = `Inference basis: ${suggestion.result.inferenceExplanation}`;
      card.append(infNote);
    }
    const field = allDetectedFields.find((f) => f.key === key)!;
    const value = aiReviewDrafts.get(key) ?? suggestion.result.proposedAnswer;
    const preview = document.createElement('p');
    preview.className = 'ai-preview';
    preview.textContent = value;
    card.append(preview);
    if (suggestion.request.question.general) {
      const note = document.createElement('p');
      note.className = 'helper-text';
      note.textContent = 'General knowledge · Check the answer and any references before using it.';
      card.append(note);
    } else {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      const ids = suggestion.result.supportingEvidenceIds;
      summary.textContent = `Supporting evidence (${ids.length})`;
      details.append(summary);
      for (const id of ids) {
        const source = suggestion.request.evidence.find((e) => e.id === id);
        if (!source) continue;
        const evidence = document.createElement('p');
        evidence.className = 'helper-text';
        const excerpt = evidenceValues(source.text);
        const label = id.startsWith('resume-')
          ? 'Resume · AI-inferred'
          : id.startsWith('approved-answer:')
            ? 'Approved answer'
            : id.split(/[.:]/)[0];
        evidence.textContent = label + ' · ' + (excerpt.length > 220 ? excerpt.slice(0, 217) + '…' : excerpt);
        details.append(evidence);
      }
      card.append(details);
    }
    if (validationErrors.has(key)) {
      const error = document.createElement('p');
      error.className = 'af-error-text';
      error.textContent = validationErrors.get(key)!;
      card.append(error);
    }
    const controls = document.createElement('div');
    controls.className = 'actions-row';
    const approve = document.createElement('button');
    approve.type = 'button';
    approve.className = 'btn-secondary btn-sm';
    approve.textContent = 'Fill on website';
    approve.onclick = () => void onApprove(entry, field, value);
    const reject = document.createElement('button');
    reject.type = 'button';
    reject.className = 'btn-ghost btn-sm';
    reject.textContent = 'Reject';
    reject.onclick = () => onReject(key);
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn-secondary btn-sm';
    copy.textContent = 'Copy';
    copy.onclick = () => void copyText(value, copy);
    if (!['unsupported', 'manual-copy'].includes(entry.q.autofillStatus)) controls.append(approve);
    controls.append(copy, reject);
    card.append(controls);
    section.append(card);
  }
  return section;
}
