import { scopes } from '../../core/answers/answer-memory';
import type { SubmissionOutcome } from '../../core/questions/question-model';
import type { LearnedAnswer } from '../../features/application/learning-session';

const ICON_SUCCESS = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
const ICON_WARN = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/></svg>`;
const ICON_ERROR = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>`;

export interface SubmissionMetadata {
  title?: string;
  company?: string;
  url?: string;
  submittedAt: string;
  referenceNumber?: string;
  confirmedBy: 'website' | 'user';
  failureMessage?: string;
  evidence?: string[];
}

interface ReviewContext {
  lastSubmissionOutcome: SubmissionOutcome;
  meta?: SubmissionMetadata;
  reviewAnswers: LearnedAnswer[];
  reviewSelected: Set<string>;
  reviewValues: Map<string, string>;
  reviewScopes: Map<string, (typeof scopes)[number]>;
  reviewDates: Map<string, string>;
  reviewConflicts: Set<string>;
  approveLearning: (replace?: boolean, onlyKey?: string) => Promise<void>;
  savingLearning?: boolean;
  learningError?: string;
  render: () => void;
  done: () => void;
  openHistory: () => void;
  skipLearning: () => void;
}

function makeIcon(cls: string, svg: string): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.className = `ui-submission-icon ${cls}`;
  wrap.innerHTML = svg;
  return wrap;
}

function formatTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function metaRow(label: string, value: string): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'ui-submission-meta-row';
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  row.append(dt, dd);
  return row;
}

export function submissionReview({
  lastSubmissionOutcome,
  meta,
  reviewAnswers,
  reviewSelected,
  reviewValues,
  reviewScopes,
  reviewDates,
  reviewConflicts,
  approveLearning,
  savingLearning = false,
  learningError = '',
  render,
  done,
  openHistory,
  skipLearning
}: ReviewContext) {
  const card = document.createElement('div');
  card.className = 'ui-submitted-card';
  card.id = 'submitted-card';
  const websiteConfirmed = lastSubmissionOutcome.status === 'verified';
  const heading = document.createElement('h2');
  heading.textContent = websiteConfirmed ? 'Application submitted successfully' : 'Submission confirmed by you';
  const sub = document.createElement('p');
  sub.textContent =
    lastSubmissionOutcome.message ||
    (websiteConfirmed
      ? 'The website confirmed your submission. Active monitoring has stopped.'
      : 'Marked as submitted based on your confirmation. Active monitoring has stopped.');
  card.append(makeIcon('is-success', ICON_SUCCESS), heading, sub);

  const refNum = meta?.referenceNumber || lastSubmissionOutcome.referenceNumber;
  if (refNum) {
    const ref = document.createElement('p');
    ref.className = 'ui-ref-badge';
    ref.textContent = `Reference: ${refNum}`;
    card.append(ref);
  }

  const dl = document.createElement('dl');
  dl.className = 'ui-submission-meta';
  if (meta?.title) dl.append(metaRow('Role', meta.title));
  if (meta?.company) dl.append(metaRow('Company', meta.company));
  dl.append(metaRow('Status', websiteConfirmed ? 'Confirmed by website' : 'Confirmed by you'));
  const ts = formatTimestamp(meta?.submittedAt);
  if (ts) dl.append(metaRow('Completed', ts));
  card.append(dl);

  const actions = document.createElement('div');
  actions.className = 'ui-submission-actions';
  const historyBtn = document.createElement('button');
  historyBtn.type = 'button';
  historyBtn.className = 'btn-secondary btn-sm';
  historyBtn.textContent = 'View history';
  historyBtn.onclick = openHistory;
  actions.append(historyBtn);
  // In the normal learning flow, both primary actions return directly to the dashboard.
  if (!reviewAnswers.length) {
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'btn-ghost btn-sm';
    doneBtn.textContent = 'Return to dashboard';
    doneBtn.onclick = done;
    actions.append(doneBtn);
  }

  if (reviewAnswers.length) {
    const learnWrap = document.createElement('div');
    learnWrap.className = 'ui-submission-learning';
    const learnTitle = document.createElement('h3');
    learnTitle.textContent = 'Save new answers for future applications';
    const prompt = document.createElement('p');
    prompt.textContent =
      'You answered new questions during this application. Would you like ApplyZen to remember them for future applications?';
    learnWrap.append(learnTitle, prompt);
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
      if (a.provenance) {
        const originBadge = document.createElement('span');
        originBadge.className =
          a.provenance === 'user-edited-ai-answer'
            ? 'pill-info ai-prov-badge'
            : a.provenance === 'ai-generated-and-user-approved'
              ? 'pill-ok ai-prov-badge'
              : 'pill-muted ai-prov-badge';
        originBadge.textContent =
          a.provenance === 'user-edited-ai-answer'
            ? 'Edited AI answer'
            : a.provenance === 'ai-generated-and-user-approved'
              ? 'AI answer (approved)'
              : 'Manual entry';
        label.append(' ', originBadge);
      }
      const answer = document.createElement('input');
      answer.type = 'text';
      answer.value = reviewValues.get(a.key) ?? a.value;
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
      if (a.generatedAnswer && a.userEdited) {
        const orig = document.createElement('p');
        orig.className = 'helper-text';
        orig.textContent = `Original AI draft preserved separately (${a.generatedAnswer.slice(0, 100)}${a.generatedAnswer.length > 100 ? '…' : ''})`;
        row.append(orig);
      }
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
          'Different from saved information. Your existing value will be kept unless you choose Replace saved value.';
        const replace = document.createElement('button');
        replace.type = 'button';
        replace.className = 'btn-secondary btn-sm';
        replace.textContent = 'Replace saved value';
        replace.disabled = savingLearning;
        replace.onclick = () => {
          void approveLearning(true, a.key);
        };
        row.append(conflict, replace);
      }
      learnWrap.append(row);
    }
    if (learningError) {
      const err = document.createElement('p');
      err.className = 'ui-alert-banner';
      err.setAttribute('role', 'alert');
      err.textContent = learningError;
      learnWrap.append(err);
    }
    card.append(learnWrap);
    const approve = document.createElement('button');
    approve.type = 'button';
    approve.style.width = '100%';
    approve.style.marginTop = '10px';
    approve.disabled = savingLearning;
    approve.textContent = savingLearning ? 'Saving…' : learningError ? 'Retry · Yes, remember' : 'Yes, remember';
    approve.onclick = () => void approveLearning();
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'btn-ghost btn-sm';
    skip.disabled = savingLearning;
    skip.textContent = 'Skip learning';
    skip.onclick = skipLearning;
    actions.classList.add('learning-actions');
    actions.prepend(approve, skip);
  }
  card.append(actions);
  return card;
}

export function unconfirmedSubmission(
  rescanActiveTab: () => Promise<void>,
  stopScan: () => Promise<void>,
  confirm: () => void,
  evidence: string[] = []
) {
  const card = document.createElement('div');
  card.className = 'ui-unconfirmed-card';
  card.id = 'unconfirmed-card';
  const heading = document.createElement('h2');
  heading.textContent = 'Submission status unconfirmed';
  const sub = document.createElement('p');
  sub.textContent =
    'ApplyZen could not verify an explicit confirmation message. Check the webpage directly — ApplyZen will not retry automatically.';
  card.append(makeIcon('is-warn', ICON_WARN), heading, sub);
  if (evidence.length) {
    const note = document.createElement('p');
    note.className = 'ui-submission-evidence';
    note.textContent = evidence[0];
    card.append(note);
  }
  const row = document.createElement('div');
  row.className = 'ui-submission-actions';
  const checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.className = 'btn-sm';
  checkBtn.textContent = 'Check page again';
  checkBtn.onclick = () => void rescanActiveTab();
  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'btn-secondary btn-sm';
  confirmBtn.textContent = 'I confirmed submission on the website';
  confirmBtn.onclick = confirm;
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'btn-ghost btn-sm';
  doneBtn.textContent = 'Return to dashboard';
  doneBtn.onclick = () => void stopScan();
  row.append(checkBtn, confirmBtn, doneBtn);
  card.append(row);
  return card;
}

export function failedSubmission(
  message: string,
  rescanActiveTab: () => Promise<void>,
  stopScan: () => Promise<void>
) {
  const card = document.createElement('div');
  card.className = 'ui-failed-card';
  card.id = 'submission-failed-card';
  const heading = document.createElement('h2');
  heading.textContent = 'Submission failed';
  const sub = document.createElement('p');
  sub.textContent =
    message || 'The website reported a submission error. Review the page directly before trying again.';
  const safety = document.createElement('p');
  safety.className = 'ui-submission-evidence';
  safety.textContent = 'ApplyZen will never resubmit automatically.';
  const row = document.createElement('div');
  row.className = 'ui-submission-actions';
  const checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.className = 'btn-secondary btn-sm';
  checkBtn.textContent = 'Check page again';
  checkBtn.onclick = () => void rescanActiveTab();
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'btn-ghost btn-sm';
  doneBtn.textContent = 'Return to dashboard';
  doneBtn.onclick = () => void stopScan();
  row.append(checkBtn, doneBtn);
  card.append(makeIcon('is-error', ICON_ERROR), heading, sub, safety, row);
  return card;
}
