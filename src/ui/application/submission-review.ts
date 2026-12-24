import { scopes } from '../../core/answers/answer-memory';
import type { SubmissionOutcome } from '../../core/questions/question-model';
import type { LearnedAnswer } from '../../features/application/learning-session';

interface ReviewContext {
  lastSubmissionOutcome: SubmissionOutcome;
  reviewAnswers: LearnedAnswer[];
  reviewSelected: Set<string>;
  reviewValues: Map<string, string>;
  reviewScopes: Map<string, (typeof scopes)[number]>;
  reviewDates: Map<string, string>;
  reviewConflicts: Set<string>;
  approveLearning: (replace?: boolean, onlyKey?: string) => Promise<void>;
  render: () => void;
  done: () => void;
  skipLearning: () => void;
}
export function submissionReview({
  lastSubmissionOutcome,
  reviewAnswers,
  reviewSelected,
  reviewValues,
  reviewScopes,
  reviewDates,
  reviewConflicts,
  approveLearning,
  render,
  done,
  skipLearning
}: ReviewContext) {
  const card = document.createElement('div');
  card.className = 'ui-submitted-card';
  card.id = 'submitted-card';
  const heading = document.createElement('h2');
  heading.textContent =
    lastSubmissionOutcome.status === 'verified'
      ? 'Application submitted successfully'
      : 'Submission confirmed by you';
  const sub = document.createElement('p');
  sub.textContent = lastSubmissionOutcome.message || 'Confirmed on the webpage. Active scanning has stopped.';
  card.append(heading, sub);
  if (lastSubmissionOutcome.referenceNumber) {
    const ref = document.createElement('p');
    ref.className = 'ui-ref-badge';
    ref.textContent = `Reference: ${lastSubmissionOutcome.referenceNumber}`;
    card.append(ref);
  }
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'btn-ghost';
  doneBtn.textContent = 'Done';
  doneBtn.onclick = done;
  if (reviewAnswers.length) {
    const prompt = document.createElement('p');
    prompt.textContent =
      'You answered new questions during this application. Would you like ApplyPilot to remember them for future applications?';
    card.append(prompt);
    for (const a of reviewAnswers) {
      const row = document.createElement('div');
      row.className = 'memory-row';
      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = reviewSelected.has(a.key);
      toggle.setAttribute('aria-label', `Remember ${a.question}`);
      toggle.onchange = () => (toggle.checked ? reviewSelected.add(a.key) : reviewSelected.delete(a.key));
      const label = document.createElement('label');
      label.textContent = a.question;
      label.prepend(toggle);
      const answer = document.createElement('input');
      answer.type = 'text';
      answer.value = reviewValues.get(a.key) || a.value;
      answer.setAttribute('aria-label', `Answer to ${a.question}`);
      answer.oninput = () => reviewValues.set(a.key, answer.value);
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Reuse scope for ${a.question}`);
      for (const scope of scopes) {
        const option = document.createElement('option');
        option.value = scope;
        option.textContent = scope.replace('-', ' ');
        select.append(option);
      }
      select.value = reviewScopes.get(a.key) || a.scope;
      select.onchange = () => {
        reviewScopes.set(a.key, select.value as (typeof scopes)[number]);
        render();
      };
      row.append(label, answer, select);
      if (select.value === 'preference') {
        const date = document.createElement('input');
        date.type = 'date';
        date.value = reviewDates.get(a.key) || '';
        date.setAttribute('aria-label', `Review date for ${a.question}`);
        date.onchange = () => reviewDates.set(a.key, date.value);
        row.append(date);
      }
      if (reviewConflicts.has(a.key)) {
        const conflict = document.createElement('p');
        conflict.textContent =
          'Conflicts with saved information. Choose Replace to approve this correction, or deselect to keep the saved value.';
        const replace = document.createElement('button');
        replace.type = 'button';
        replace.textContent = 'Replace saved value';
        replace.onclick = () => {
          reviewConflicts.delete(a.key);
          void approveLearning(true, a.key);
        };
        row.append(conflict, replace);
      }
      card.append(row);
    }
    const approve = document.createElement('button');
    approve.type = 'button';
    approve.textContent = 'Remember selected answers';
    approve.onclick = () => void approveLearning();
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'btn-secondary';
    skip.textContent = 'Skip learning';
    skip.onclick = skipLearning;
    card.append(approve, skip);
  }
  card.append(doneBtn);
  return card;
}
export function unconfirmedSubmission(
  rescanActiveTab: () => Promise<void>,
  stopScan: () => Promise<void>,
  confirm: () => void
) {
  const card = document.createElement('div');
  card.className = 'ui-unconfirmed-card';
  card.id = 'unconfirmed-card';
  const heading = document.createElement('h2');
  heading.textContent = 'Submission status unconfirmed';
  const sub = document.createElement('p');
  sub.textContent =
    'ApplyPilot could not verify an explicit confirmation message. Check the webpage directly — ApplyPilot will not retry automatically.';
  const row = document.createElement('div');
  row.className = 'ux-session-actions';
  const checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.className = 'btn-secondary btn-sm';
  checkBtn.textContent = 'Check page again';
  checkBtn.onclick = () => void rescanActiveTab();
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'btn-ghost btn-sm';
  doneBtn.textContent = 'Done';
  doneBtn.onclick = () => void stopScan();
  row.append(checkBtn, doneBtn);
  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'btn-secondary btn-sm';
  confirmBtn.textContent = 'I confirmed submission on the website';
  confirmBtn.onclick = confirm;
  row.append(confirmBtn);
  card.append(heading, sub, row);
  return card;
}
