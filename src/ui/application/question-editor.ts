import { type AiResult } from '../../ai/answer-assistance';
import { type FillPlanItem } from '../../core/answers/answer-resolver';
import type { UniversalQuestion } from '../../core/questions/question-model';
import { formatLimits } from './answer-controls';

interface EditorActions {
  validationErrors: Map<string, string>;
  aiSuggestions: ReadonlyMap<string, { result: AiResult }>;
  focus: (q: UniversalQuestion) => Promise<void>;
  copyText: (value: string, button: HTMLButtonElement) => Promise<void>;
}
export function questionEditor({ validationErrors, aiSuggestions, focus, copyText }: EditorActions) {
  return function renderUnansweredCard(
    q: UniversalQuestion,
    item: FillPlanItem,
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
    card.classList.add('website-question');
    card.onclick = event => {
      if (event.target instanceof Element && !event.target.closest('button, a')) void focus(q);
    };

    const head = document.createElement('div');
    head.className = 'ui-q-head';
    const label = document.createElement('button');
    label.type = 'button';
    label.onclick = () => void focus(q);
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

    if (!card.querySelector('.ui-q-note, .helper-text')) {
      const hint = document.createElement('p');
      hint.className = 'ui-q-note';
      hint.textContent = item.note || 'Open this question to answer on the website.';
      card.append(hint);
    }
    if (item.value) {
      const preview = document.createElement('p');
      preview.className = 'ai-preview';
      preview.textContent = item.value;
      card.append(preview);
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'btn-secondary btn-sm';
      copy.textContent = 'Copy';
      copy.onclick = () => void copyText(item.value, copy);
      card.append(copy);
    }
    return card;
  };
}
