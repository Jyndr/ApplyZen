import { evidenceValues } from '../../ai/answer-context';
import type { AiRequest, AiResult } from '../../ai/answer-assistance';
import type { FillPlanItem } from '../../core/answers/answer-resolver';
import type { DetectedField } from '../../core/questions/field-classifier';
import type { UniversalQuestion } from '../../core/questions/question-model';
import { makeInputControl } from './answer-controls';

interface ReviewEntry {
  q: UniversalQuestion;
  item: FillPlanItem;
}
interface SuggestionReview {
  batchPending: boolean;
  aiFailure: string;
  reviewEntries: ReviewEntry[];
  aiSuggestions: ReadonlyMap<string, { request: AiRequest; result: AiResult }>;
  aiReviewDrafts: Map<string, string>;
  omitted: Set<string>;
  drafts: ReadonlyMap<string, string>;
  validationErrors: ReadonlyMap<string, string>;
  allDetectedFields: DetectedField[];
  retry: () => void;
  onEdit: () => void;
  reject: (key: string) => void;
  approve: (
    entry: ReviewEntry,
    field: DetectedField,
    value: string,
    input: ReturnType<typeof makeInputControl>['input']
  ) => Promise<void>;
}
export function suggestionReview({
  batchPending,
  aiFailure,
  reviewEntries,
  aiSuggestions,
  aiReviewDrafts,
  omitted,
  drafts,
  validationErrors,
  allDetectedFields,
  retry: onRetry,
  onEdit,
  reject: onReject,
  approve: onApprove
}: SuggestionReview) {
  const section = document.createElement('section');
  section.className = 'card ai-review-section';
  section.id = 'ai-review-section';
  const heading = document.createElement('h2');
  heading.textContent = 'AI suggestions — review before filling';
  section.append(heading);
  if (batchPending) {
    const loading = document.createElement('p');
    loading.textContent = 'Preparing one set of suggestions for this page…';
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
  const approvals: Array<() => Promise<void>> = [];
  for (const entry of reviewEntries) {
    const suggestion = aiSuggestions.get(entry.item.key)!;
    if ('validationError' in suggestion.result) continue;
    const card = document.createElement('div');
    card.className = 'ui-q-card ai-review-item';
    const key = entry.item.key;
    card.dataset.fieldKey = key;
    const label = document.createElement('label');
    label.className = 'settings-toggle';
    const include = document.createElement('input');
    include.type = 'checkbox';
    include.checked = !omitted.has(key);
    include.onchange = () => {
      if (include.checked) omitted.delete(key);
      else omitted.add(key);
    };
    label.append(include, entry.q.originalText);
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
    const { input } = makeInputControl(entry.q, { ...entry.item, value }, field, drafts);
    const read = () =>
      input instanceof HTMLSelectElement && input.multiple
        ? [...input.selectedOptions].map((o) => o.value).join(', ')
        : input.value;
    input.oninput = () => {
      aiReviewDrafts.set(key, read());
      onEdit();
    };
    card.append(input);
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
    approve.textContent = 'Approve & fill';
    const apply = () => onApprove(entry, field, read(), input);
    approve.onclick = () => void apply();
    approvals.push(async () => {
      if (!omitted.has(key)) await apply();
    });
    const reject = document.createElement('button');
    reject.type = 'button';
    reject.className = 'btn-ghost btn-sm';
    reject.textContent = 'Reject';
    reject.onclick = () => onReject(key);
    controls.append(approve, reject);
    card.append(controls);
    section.append(card);
  }
  if (approvals.length > 1) {
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'btn-secondary btn-sm';
    all.textContent = 'Approve selected & fill';
    all.onclick = () => {
      void (async () => {
        for (const apply of approvals) await apply();
      })();
    };
    section.append(all);
  }
  return section;
}
