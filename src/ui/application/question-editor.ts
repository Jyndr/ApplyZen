import { type AiResult } from '../../ai/answer-assistance';
import { type FillPlanItem } from '../../core/answers/answer-resolver';
import type { DetectedField } from '../../core/questions/field-classifier';
import type { UniversalQuestion } from '../../core/questions/question-model';
import { formatLimits, makeInputControl } from './answer-controls';

interface EditorActions {
  validationErrors: Map<string, string>;
  drafts: Map<string, string>;
  aiSuggestions: ReadonlyMap<string, { result: AiResult }>;
  fillValueDirect: (
    q: UniversalQuestion,
    item: FillPlanItem,
    field: DetectedField,
    value: string,
    options: string[],
    overwrite: boolean
  ) => Promise<void>;
  fillSingleItem: (
    q: UniversalQuestion,
    item: FillPlanItem,
    field: DetectedField,
    value: string,
    input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
    options: string[],
    overwrite: boolean
  ) => Promise<void>;
  copyText: (value: string, button: HTMLButtonElement) => Promise<void>;
  onEdit: () => void;
}
export function questionEditor({
  validationErrors,
  drafts,
  aiSuggestions,
  fillValueDirect,
  fillSingleItem,
  copyText,
  onEdit
}: EditorActions) {
  return function renderUnansweredCard(
    q: UniversalQuestion,
    item: FillPlanItem,
    field: DetectedField,
    serverError?: string,
    partialNote?: string
  ): HTMLElement {
    const card = document.createElement('div');
    card.className =
      serverError || validationErrors.has(item.key)
        ? 'ui-q-card is-invalid'
        : partialNote
          ? 'ui-q-card is-partial'
          : 'ui-q-card';
    card.dataset.fieldKey = item.key;

    const head = document.createElement('div');
    head.className = 'ui-q-head';
    const label = document.createElement('span');
    label.className = 'ui-q-label';
    label.textContent = q.originalText;
    head.append(label);
    if (q.required === 'required') {
      const req = document.createElement('span');
      req.className = 'ui-req-mark';
      req.textContent = '*';
      req.title = 'Required';
      head.append(req);
    }
    card.append(head);

    if (q.instructions) {
      const desc = document.createElement('p');
      desc.className = 'ui-q-desc';
      desc.textContent = q.instructions;
      card.append(desc);
    }

    const limitText = formatLimits(q.limits);
    if (limitText && !q.instructions.toLowerCase().includes(limitText.toLowerCase())) {
      const lim = document.createElement('p');
      lim.className = 'ui-q-limit';
      lim.textContent = limitText;
      card.append(lim);
    }

    const clarification = aiSuggestions.get(item.key)?.result;
    if (clarification && 'validationError' in clarification) {
      // Keep internal technical validation messages strictly in Developer diagnostics.
      const hint = document.createElement('p');
      hint.className = 'helper-text';
      hint.textContent = 'Needs your input · Please enter your answer directly.';
      card.append(hint);
    } else if (clarification?.clarificationRequired) {
      const hint = document.createElement('p');
      hint.className = 'helper-text';
      hint.textContent =
        'Needs your input · ' +
        (clarification.unresolvedReason ||
          clarification.interpretation.requiredInformation.join(', ') ||
          'Please enter your answer directly.');
      card.append(hint);
    } else if (item.decisionReason && /postal code|legal declarations|no relevant verified/i.test(item.decisionReason)) {
      const hint = document.createElement('p');
      hint.className = 'helper-text';
      hint.textContent = `Needs your input · ${item.decisionReason}`;
      card.append(hint);
    }
    const errText = validationErrors.get(item.key) || serverError;
    if (
      errText ||
      partialNote ||
      item.status === 'failed' ||
      (item.status === 'manual' && item.note && /review|check your name/i.test(item.note))
    ) {
      const note = document.createElement('p');
      note.className = errText ? 'af-error-text ui-q-note' : 'ui-q-note';
      note.textContent =
        errText ||
        partialNote ||
        (item.status === 'failed'
          ? `Website rejected value · ${item.note || 'Review on the webpage.'}`
          : item.note || '');
      card.append(note);
    }

    const isUnsupported =
      field.status === 'unsupported' || q.autofillStatus === 'manual-copy' || q.autofillStatus === 'unsupported';

    // Single native checkbox (never convert into a Yes/No dropdown)
    if (q.questionType === 'checkbox' && !q.options.length && !isUnsupported) {
      const row = document.createElement('label');
      row.className = 'ui-single-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = q.currentValue === 'true';
      cb.setAttribute('aria-label', q.originalText);
      cb.onchange = () => void fillValueDirect(q, item, field, cb.checked ? 'true' : 'false', [], true);
      const txt = document.createElement('span');
      txt.textContent = q.currentValue === 'true' ? 'Checked' : 'Check to select';
      row.append(cb, txt);
      card.append(row);
      return card;
    }

    // Grouped native radio / rating-scale question
    if (
      (q.questionType === 'radio' || q.questionType === 'rating-scale') &&
      q.options.length > 0 &&
      !isUnsupported
    ) {
      const grp = document.createElement('div');
      grp.className = 'ui-choice-group';
      grp.setAttribute('role', 'radiogroup');
      grp.setAttribute('aria-label', q.originalText);
      const currentNorm = (q.currentValue || '').split(':')[0].trim().toLowerCase();
      for (const opt of q.options) {
        const lbl = document.createElement('label');
        lbl.className = 'ui-choice-opt';
        const r = document.createElement('input');
        r.type = 'radio';
        r.name = `ap-${q.controlKey || q.id}`;
        r.value = opt;
        r.checked = currentNorm === opt.trim().toLowerCase();
        r.onchange = () => {
          if (r.checked) void fillValueDirect(q, item, field, opt, q.options, true);
        };
        const span = document.createElement('span');
        span.textContent = opt;
        lbl.append(r, span);
        grp.append(lbl);
      }
      card.append(grp);
      return card;
    }

    // Grouped native checkbox-group question (one logical question with limit enforcement)
    if (q.questionType === 'checkbox-group' && q.options.length > 0 && !isUnsupported) {
      const grp = document.createElement('div');
      grp.className = 'ui-choice-group';
      grp.setAttribute('role', 'group');
      grp.setAttribute('aria-label', q.originalText);
      const selectedList = (q.currentValue || '')
        .split(/[,;\n]+/)
        .map((s) => s.split(':')[0].trim().toLowerCase())
        .filter(Boolean);
      const selectedSet = new Set(selectedList);
      const maxAllowed = q.limits.exactSelect ?? q.limits.maxSelect;
      const boxes: HTMLInputElement[] = [];
      for (const opt of q.options) {
        const lbl = document.createElement('label');
        lbl.className = 'ui-choice-opt';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = opt;
        cb.checked = selectedSet.has(opt.trim().toLowerCase());
        if (maxAllowed !== undefined && !cb.checked && selectedSet.size >= maxAllowed) {
          cb.disabled = true;
        }
        boxes.push(cb);
        cb.onchange = () => {
          const picked = boxes.filter((b) => b.checked).map((b) => b.value);
          void fillValueDirect(q, item, field, picked.join(', '), q.options, true);
        };
        const span = document.createElement('span');
        span.textContent = opt;
        lbl.append(cb, span);
        grp.append(lbl);
      }
      card.append(grp);
      return card;
    }

    const { input, options, baseValue } = makeInputControl(q, item, field, drafts);
    const body = document.createElement('div');
    body.className = 'ui-q-row';
    let syncTimer: ReturnType<typeof setTimeout> | undefined;
    const enteredValue = () =>
      input instanceof HTMLSelectElement && input.multiple
        ? Array.from(input.selectedOptions)
            .map((o) => o.value)
            .join(', ')
        : input.value;
    const triggerSync = () => {
      if (isUnsupported || !enteredValue().trim()) return;
      void fillSingleItem(q, item, field, enteredValue(), input, options, true);
    };
    input.oninput = () => {
      validationErrors.delete(item.key);
      if (enteredValue() === baseValue) drafts.delete(item.key);
      else drafts.set(item.key, enteredValue());
      onEdit();
      // Live auto-sync after the user pauses typing (no repetitive Fill click needed).
      if (syncTimer) clearTimeout(syncTimer);
      if (!isUnsupported && !(input instanceof HTMLSelectElement) && input.value.trim()) {
        syncTimer = setTimeout(triggerSync, 450);
      }
    };
    if (input instanceof HTMLSelectElement) {
      input.onchange = triggerSync;
    }
    body.append(input);

    if (isUnsupported && (drafts.get(item.key) || item.value)) {
      const action = document.createElement('button');
      action.type = 'button';
      action.textContent = 'Copy';
      action.className = 'btn-secondary btn-sm ui-q-btn';
      action.onclick = () => void copyText(drafts.get(item.key) || item.value, action);
      body.append(action);
    } else if (item.status === 'manual' && item.value) {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'btn-secondary btn-sm ui-q-btn';
      action.textContent = 'Review & fill';
      action.onclick = () => void fillSingleItem(q, item, field, input.value, input, options, true);
      body.append(action);
    }
    card.append(body);
    return card;
  };
}
