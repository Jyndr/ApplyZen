import { type FillPlanItem } from '../../core/answers/answer-resolver';
import type { DetectedField } from '../../core/questions/field-classifier';
import type { UniversalQuestion } from '../../core/questions/question-model';

export function formatLimits(limits: UniversalQuestion['limits']): string {
  const parts: string[] = [];
  if (limits.selectAll) parts.push('Select all that apply');
  else if (limits.exactSelect !== undefined) parts.push(`Select exactly ${limits.exactSelect}`);
  else if (limits.minSelect !== undefined && limits.maxSelect !== undefined)
    parts.push(`Select ${limits.minSelect}–${limits.maxSelect}`);
  else if (limits.maxSelect !== undefined) parts.push(`Select up to ${limits.maxSelect}`);
  else if (limits.minSelect !== undefined) parts.push(`Select at least ${limits.minSelect}`);
  if (limits.minWords !== undefined) parts.push(`Min ${limits.minWords} words`);
  if (limits.wordLimit !== undefined) parts.push(`Max ${limits.wordLimit} words`);
  else if (limits.charLimit !== undefined) parts.push(`Max ${limits.charLimit} characters`);
  return parts.join(' · ');
}

export function partialReason(q: UniversalQuestion): string | undefined {
  const hasMissingAux = q.subFields?.some((sf) => sf.required === 'required' && !sf.currentValue?.trim());
  if (q.currentValue && hasMissingAux) {
    return 'Partially answered — complete the additional response on the website';
  }
  if (q.questionType === 'checkbox-group' && q.currentValue) {
    const count = q.currentValue
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean).length;
    if (q.limits.exactSelect !== undefined && count !== q.limits.exactSelect) {
      return `Partially answered — select exactly ${q.limits.exactSelect} (${count} selected)`;
    }
    if (q.limits.minSelect !== undefined && count < q.limits.minSelect) {
      return `Partially answered — select at least ${q.limits.minSelect} (${count} selected)`;
    }
    if (q.limits.maxSelect !== undefined && count > q.limits.maxSelect) {
      return `Too many selected — choose at most ${q.limits.maxSelect} (${count} selected)`;
    }
  }
  return undefined;
}

export function displayAnswer(val: string | undefined, qType?: UniversalQuestion['questionType']): string {
  if (!val) return '';
  if (val === 'true') return qType === 'checkbox' ? 'Checked' : 'Yes';
  if (val === 'false') return qType === 'checkbox' ? 'Unchecked' : 'No';
  return val;
}

export function makeInputControl(
  q: UniversalQuestion,
  item: FillPlanItem,
  field: DetectedField,
  drafts: ReadonlyMap<string, string>
) {
  const options = q.options;
  const isLong =
    field.type === 'textarea' ||
    q.questionType === 'textarea' ||
    q.questionType === 'open-prompt' ||
    q.questionType === 'contenteditable';
  const input = document.createElement(options.length ? 'select' : isLong ? 'textarea' : 'input') as
    | HTMLInputElement
    | HTMLTextAreaElement
    | HTMLSelectElement;

  if (input instanceof HTMLSelectElement) {
    input.multiple = !!q.multiple;
    if (input.multiple) input.size = Math.min(4, Math.max(2, options.length));
    for (const v of input.multiple ? options : ['', ...options]) {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v === '' ? 'Choose an option' : v;
      input.append(opt);
    }
  } else if (input instanceof HTMLInputElement) {
    input.type =
      field.type === 'tel' || q.questionType === 'phone'
        ? 'tel'
        : field.type === 'email' || q.questionType === 'email'
          ? 'email'
          : field.type === 'date' || q.questionType === 'date'
            ? 'date'
            : field.type === 'number' || q.questionType === 'number'
              ? 'number'
              : field.type === 'url' ||
                  q.questionType === 'url' ||
                  ['portfolio', 'github', 'linkedin'].includes(field.canonical || '')
                ? 'url'
                : 'text';
    input.placeholder = q.multiple ? 'Comma-separated options' : 'Enter your answer';
  } else {
    input.placeholder = 'Write your answer';
  }

  const baseValue = field.currentValue || item.value || '';
  input.setAttribute('aria-label', item.label);
  const initial = drafts.get(item.key) ?? baseValue;
  if (input instanceof HTMLSelectElement && input.multiple) {
    const selected = new Set(initial.split(/[,;\n]+/).map((s) => s.trim().toLowerCase()));
    for (const option of Array.from(input.options)) option.selected = selected.has(option.value.toLowerCase());
  } else {
    input.value = initial;
  }
  return { input, options, baseValue };
}

export function renderCompletedRow(
  q: UniversalQuestion,
  item: FillPlanItem,
  byBot: boolean,
  copyText: (text: string, button: HTMLButtonElement) => Promise<void>,
  stageLabel?: string
): HTMLElement {
  const details = document.createElement('details');
  details.className = 'ui-done-row';
  const summary = document.createElement('summary');
  const name = document.createElement('span');
  name.className = 'ui-done-label';
  name.textContent = q.originalText;
  const val = document.createElement('span');
  val.className = 'ui-done-val';
  const formatted = displayAnswer(item.displayValue || q.currentValue, q.questionType);
  val.textContent = formatted || 'Answered';
  const check = document.createElement('span');
  check.className = 'ui-done-check';
  check.textContent = '✓';
  summary.title = stageLabel || (byBot ? 'Filled by ApplyZen' : 'Already on website');
  summary.append(name, val, check);

  const info = document.createElement('div');
  info.className = 'ui-done-detail';
  const origin = document.createElement('span');
  origin.textContent =
    stageLabel ||
    (byBot
      ? 'Filled by ApplyZen (verified on page)'
      : 'Already present on website (not saved to profile)');
  info.append(origin);
  if (formatted && item.type !== 'file') {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn-ghost btn-sm';
    copy.textContent = 'Copy';
    copy.onclick = () => void copyText(formatted, copy);
    info.append(copy);
  }
  details.append(summary, info);
  return details;
}

export interface EditableCompletedMeta {
  byBot: boolean;
  stageLabel?: string;
  provenance?: string;
  confidence?: string;
  inferenceExplanation?: string;
  supportingExcerpts?: string[];
  validationError?: string;
}

/**
 * Consolidated editable review card for filled answers (fill first, review & edit afterwards).
 * Edits live-sync directly back to the webpage while preserving original AI drafts for learning.
 */
export function renderEditableCompletedRow(
  q: UniversalQuestion,
  item: FillPlanItem,
  field: DetectedField | undefined,
  meta: EditableCompletedMeta,
  actions: {
    drafts: Map<string, string>;
    copyText: (text: string, button: HTMLButtonElement) => Promise<void>;
    onUpdateValue: (val: string, input?: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => void;
    onClearValue?: () => void;
  }
): HTMLElement {
  const row = document.createElement('div');
  row.className = 'ui-q-card ui-filled-edit-card';
  row.dataset.fieldKey = item.key;

  const head = document.createElement('div');
  head.className = 'ui-q-head';
  const label = document.createElement('span');
  label.className = 'ui-q-label';
  label.textContent = q.originalText;
  head.append(label);

  const badge = document.createElement('span');
  if (meta.provenance === 'reasonable-inference') {
    badge.className = 'pill-info ai-prov-badge badge-inference';
    badge.textContent = 'Reasonable inference';
  } else if (meta.provenance === 'approved-history') {
    badge.className = 'pill-ok ai-prov-badge badge-history';
    badge.textContent = 'Approved history';
  } else if (meta.provenance === 'general-knowledge') {
    badge.className = 'pill-muted ai-prov-badge badge-general';
    badge.textContent = 'General knowledge';
  } else if (meta.provenance === 'evidence-backed') {
    badge.className = 'pill-ok ai-prov-badge badge-evidence';
    badge.textContent = 'Evidence-backed';
  } else {
    badge.className = meta.byBot ? 'pill-ok ai-prov-badge' : 'pill-muted ai-prov-badge';
    badge.textContent = meta.byBot ? 'Saved profile' : 'On website';
  }
  head.append(badge);
  row.append(head);

  if (meta.inferenceExplanation) {
    const inf = document.createElement('p');
    inf.className = 'helper-text ai-inference-note';
    inf.textContent = `Inference basis: ${meta.inferenceExplanation}`;
    row.append(inf);
  }

  const formatted = displayAnswer(item.displayValue || q.currentValue, q.questionType);
  const canEdit =
    !!field &&
    item.type !== 'file' &&
    q.questionType !== 'file' &&
    q.questionType !== 'matrix' &&
    q.questionType !== 'composite-date' &&
    field.status !== 'unsupported';

  if (canEdit && field) {
    if (q.questionType === 'checkbox' && !q.options.length) {
      const wrap = document.createElement('label');
      wrap.className = 'ui-single-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = (q.currentValue || item.value) === 'true';
      cb.setAttribute('aria-label', q.originalText);
      cb.onchange = () => actions.onUpdateValue(cb.checked ? 'true' : 'false');
      const txt = document.createElement('span');
      txt.textContent = cb.checked ? 'Checked' : 'Unchecked';
      wrap.append(cb, txt);
      row.append(wrap);
    } else if ((q.questionType === 'radio' || q.questionType === 'rating-scale') && q.options.length > 0) {
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', item.label);
      for (const optVal of ['', ...q.options]) {
        const o = document.createElement('option');
        o.value = optVal;
        o.textContent = optVal || 'Choose an option';
        sel.append(o);
      }
      sel.value = q.currentValue || item.value || '';
      sel.onchange = () => {
        if (sel.value) actions.onUpdateValue(sel.value, sel);
      };
      row.append(sel);
    } else {
      const { input } = makeInputControl(q, { ...item, value: item.displayValue || q.currentValue || item.value }, field, actions.drafts);
      let syncTimer: ReturnType<typeof setTimeout> | undefined;
      const readVal = () =>
        input instanceof HTMLSelectElement && input.multiple
          ? Array.from(input.selectedOptions)
              .map((o) => o.value)
              .join(', ')
          : input.value;
      input.oninput = () => {
        const next = readVal();
        actions.drafts.set(item.key, next);
        if (syncTimer) clearTimeout(syncTimer);
        if (!(input instanceof HTMLSelectElement) && next.trim()) {
          syncTimer = setTimeout(() => actions.onUpdateValue(next, input), 500);
        }
      };
      if (input instanceof HTMLSelectElement) {
        input.onchange = () => actions.onUpdateValue(readVal(), input);
      }
      row.append(input);
    }
  } else {
    const val = document.createElement('p');
    val.className = 'ui-q-desc';
    val.textContent = formatted || 'Answered';
    row.append(val);
  }

  if (meta.validationError) {
    const err = document.createElement('p');
    err.className = 'af-error-text ui-q-note';
    err.textContent = meta.validationError;
    row.append(err);
  }

  const footer = document.createElement('div');
  footer.className = 'actions-row ui-filled-actions';
  if (meta.supportingExcerpts?.length) {
    const det = document.createElement('details');
    const sum = document.createElement('summary');
    sum.textContent = `Supporting evidence (${meta.supportingExcerpts.length})`;
    det.append(sum);
    for (const excerpt of meta.supportingExcerpts) {
      const p = document.createElement('p');
      p.className = 'helper-text';
      p.textContent = excerpt;
      det.append(p);
    }
    row.append(det);
  }
  if (formatted && item.type !== 'file') {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn-ghost btn-sm';
    copy.textContent = 'Copy';
    copy.onclick = () => void actions.copyText(formatted, copy);
    footer.append(copy);
  }
  if (canEdit && actions.onClearValue && meta.byBot) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn-ghost btn-sm';
    clearBtn.textContent = 'Clear';
    clearBtn.onclick = actions.onClearValue;
    footer.append(clearBtn);
  }
  if (footer.children.length) row.append(footer);
  return row;
}
