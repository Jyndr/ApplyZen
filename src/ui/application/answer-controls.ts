import { type FillPlanItem } from '../../core/answers/answer-resolver';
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
