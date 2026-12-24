import { pickPrimaryAndBackActions } from '../../content/application-actions';
import type { ApplicationAction, UniversalExtractionResult } from '../../core/questions/question-model';

export type WorkflowPhase =
  | 'idle'
  | 'scanning'
  | 'active'
  | 'navigating'
  | 'validation-failed'
  | 'confirm-submit'
  | 'submitting'
  | 'submitted'
  | 'unconfirmed'
  | 'submission-failed'
  | 'stopped';

function pill(text: string, cls: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

export function sanitizeLocation(url?: string): string {
  if (!url) return 'this page';
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'local file';
    if (u.protocol === 'chrome:' || u.protocol === 'chrome-extension:' || u.protocol === 'edge:') {
      return `${u.protocol}//`;
    }
    return u.hostname;
  } catch {
    return 'this page';
  }
}

export function renderFooter(
  {
    footer,
    sessionActive,
    phase,
    pendingSubmitAction,
    submitLocked,
    executeAction,
    allActions,
    cancel
  }: {
    footer: HTMLElement;
    sessionActive: boolean;
    phase: WorkflowPhase;
    pendingSubmitAction?: ApplicationAction;
    submitLocked: boolean;
    executeAction: (action: ApplicationAction, confirmed: boolean) => Promise<void>;
    allActions: ApplicationAction[];
    cancel: () => void;
  },
  requiredCount: number,
  optionalCount: number,
  manualCount: number,
  completedCount: number
) {
  footer.replaceChildren();
  if (!sessionActive || phase === 'submitted' || phase === 'unconfirmed' || phase === 'submission-failed') {
    footer.hidden = true;
    return;
  }

  if (phase === 'confirm-submit' && pendingSubmitAction) {
    footer.hidden = false;
    const box = document.createElement('div');
    box.className = 'ui-confirm-box';
    const title = document.createElement('strong');
    title.textContent = `Confirm: ${pendingSubmitAction.label}`;
    const summary = document.createElement('p');
    summary.className = 'ui-confirm-summary';
    const parts = [`${completedCount} completed`];
    if (optionalCount) parts.push(`${optionalCount} optional unanswered`);
    if (manualCount) parts.push(`${manualCount} manual on site`);
    summary.textContent = parts.join(' · ');
    box.append(title, summary);

    if (requiredCount > 0) {
      const warn = document.createElement('p');
      warn.className = 'af-error-text';
      warn.style.margin = '4px 0 0';
      warn.textContent = `${requiredCount} required field${requiredCount === 1 ? '' : 's'} still look incomplete.`;
      box.append(warn);
    }

    const row = document.createElement('div');
    row.className = 'ui-footer-row';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-secondary btn-sm';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.onclick = cancel;
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.id = 'confirm-submit-btn';
    confirmBtn.className = 'af-submit-btn';
    confirmBtn.textContent = 'Confirm & Submit';
    confirmBtn.disabled = submitLocked;
    confirmBtn.onclick = () => void executeAction(pendingSubmitAction!, true);
    row.append(cancelBtn, confirmBtn);
    box.append(row);
    footer.append(box);
    return;
  }

  const { primary: primaryAction, back: backAction } = pickPrimaryAndBackActions(allActions);
  if (!primaryAction && !backAction) {
    footer.hidden = true;
    return;
  }

  footer.hidden = false;
  const row = document.createElement('div');
  row.className = 'ui-footer-row';

  if (backAction) {
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.id = 'action-back-btn';
    backBtn.className = 'btn-secondary ui-footer-back';
    backBtn.textContent = backAction.label;
    backBtn.disabled = !backAction.enabled || phase === 'navigating' || phase === 'submitting';
    backBtn.onclick = () => void executeAction(backAction, false);
    row.append(backBtn);
  }

  if (primaryAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'action-primary-btn';
    btn.className = primaryAction.isFinalSubmission
      ? 'af-submit-btn ui-footer-primary'
      : 'af-primary-btn ui-footer-primary';
    btn.textContent =
      phase === 'navigating' ? 'Continuing…' : phase === 'submitting' ? 'Submitting…' : primaryAction.label;
    btn.disabled = !primaryAction.enabled || phase === 'navigating' || phase === 'submitting';
    if (!primaryAction.enabled && primaryAction.disabledReason) {
      btn.title = primaryAction.disabledReason;
    }
    btn.onclick = () => void executeAction(primaryAction, false);
    row.append(btn);
  }
  footer.append(row);
}

function statusBadgeForPhase(phase: WorkflowPhase): { text: string; cls: string } {
  switch (phase) {
    case 'scanning':
      return { text: 'Scanning…', cls: 'pill-info' };
    case 'navigating':
      return { text: 'Navigating…', cls: 'pill-info' };
    case 'validation-failed':
      return { text: 'Needs attention', cls: 'pill-danger' };
    case 'submitting':
      return { text: 'Submitting…', cls: 'pill-info' };
    case 'submitted':
      return { text: 'Submitted', cls: 'pill-ok' };
    case 'unconfirmed':
      return { text: 'Unconfirmed', cls: 'pill-warn' };
    case 'submission-failed':
      return { text: 'Submission failed', cls: 'pill-danger' };
    case 'stopped':
      return { text: 'Stopped', cls: 'pill-muted' };
    default:
      return { text: 'Active', cls: 'pill-ok' };
  }
}

export function renderOverview({
  primary,
  phase,
  activeTabUrl,
  completed,
  remaining,
  manual,
  invalidCount,
  partialCount,
  rescanActiveTab,
  stopScan
}: {
  primary?: UniversalExtractionResult;
  phase: WorkflowPhase;
  activeTabUrl: string;
  completed: number;
  remaining: number;
  manual: number;
  invalidCount: number;
  partialCount: number;
  rescanActiveTab: () => Promise<void>;
  stopScan: () => Promise<void>;
}) {
  const totalTrackable = completed + remaining;
  const pct = totalTrackable ? Math.round((100 * completed) / totalTrackable) : 0;
  // Compact hero header
  const hero = document.createElement('div');
  hero.className = 'ui-hero';
  const top = document.createElement('div');
  top.className = 'ui-hero-top';
  const info = document.createElement('div');
  info.style.minWidth = '0';
  const title = document.createElement('h2');
  title.className = 'af-title';
  title.textContent =
    primary?.optionalContext?.jobTitle || primary?.title || sanitizeLocation(activeTabUrl || primary?.url);
  info.append(title);
  if (primary?.optionalContext?.company) {
    const co = document.createElement('p');
    co.className = 'ui-hero-company';
    co.textContent = primary.optionalContext.company;
    info.append(co);
  }
  const meta = document.createElement('p');
  meta.className = 'ui-hero-meta';
  const badgeInfo = statusBadgeForPhase(phase);
  const badge = pill(badgeInfo.text, badgeInfo.cls);
  const summaryParts = [`${completed} done`, `${remaining} left`];
  if (partialCount) summaryParts.push(`${partialCount} partial`);
  if (invalidCount) summaryParts.push(`${invalidCount} invalid`);
  if (manual) summaryParts.push(`${manual} manual`);
  const summaryTxt = document.createElement('span');
  summaryTxt.textContent = summaryParts.join(' · ');
  meta.append(badge, summaryTxt);
  info.append(meta);

  const actionsRow = document.createElement('div');
  actionsRow.className = 'ux-session-actions';
  const rescanBtn = document.createElement('button');
  rescanBtn.type = 'button';
  rescanBtn.id = 'rescan-btn';
  rescanBtn.className = 'btn-secondary btn-sm';
  rescanBtn.textContent = 'Rescan';
  rescanBtn.onclick = () => void rescanActiveTab();
  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.id = 'stop-scan-btn';
  stopBtn.className = 'btn-ghost btn-sm danger-text';
  stopBtn.textContent = 'Stop';
  stopBtn.onclick = () => void stopScan();
  actionsRow.append(rescanBtn, stopBtn);

  top.append(info, actionsRow);
  const bar = document.createElement('div');
  bar.className = 'ui-progress';
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', 'Application completion');
  bar.setAttribute('aria-valuenow', String(pct));
  const percent = document.createElement('strong');
  percent.className = 'completion-percent';
  percent.textContent = pct + '%';
  if (totalTrackable) meta.append(percent);
  else bar.hidden = true;
  const barFill = document.createElement('div');
  barFill.className = 'ui-progress-fill';
  barFill.style.width = `${pct}%`;
  bar.append(barFill);
  hero.append(top, bar);
  const overview = document.createElement('aside');
  overview.className = 'application-overview';
  overview.append(hero);
  return overview;
}
