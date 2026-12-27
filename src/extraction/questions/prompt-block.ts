import { cleanText, isUsableLabel, normalizeQuestionText, ownControlCount } from './document-controls';
import type { LabelCandidate } from './question-labels';

const boundary = 'aside,nav,header,footer,form,button,[role=alert],[role=status],[role=option],[aria-live],script,style,[hidden],[aria-hidden=true]';
const controls = 'input,textarea,select,button,[contenteditable],[role=textbox],[role=combobox],[role=listbox],[role=radiogroup]';
const cue = /\?|\b(?:describe|explain|outline|discuss|include|provide|share|give|tell us|walk us through|how would|what would|summari[sz]e|cover letter)\b/i;

// Keep block boundaries even when a framework renders adjacent elements without whitespace.
// Read only prompt text, never values or option lists from embedded controls.
export function promptText(node: Element | null): string {
  if (!node) return '';
  const copy = node.cloneNode(true) as Element;
  copy.querySelectorAll(controls + ',' + boundary + ',svg,[role=tooltip]').forEach(el => el.remove());
  copy.querySelectorAll('br,p,li,div,h2,h3,h4,h5,section').forEach(el => {
    el.before(el.matches('li') ? ' • ' : ' ');
    el.after(' ');
  });
  return cleanText(copy.textContent, Infinity);
}

// A single response may have a short accessible name, a separate stem and a list of
// requirements. Walk only the contiguous prefix belonging to this control.
export function screeningBlock(el: Element, explicit: LabelCandidate[], instructions: string) {
  if (!el.matches('textarea,[role=textbox],[contenteditable],input:not([type]),input[type=text]')) return;
  const parts: string[] = [];
  const named = explicit.find(c => c.source !== 'aria-label')?.text ||
    explicit.find(c => !/^(?:answer|response|comments?|details?|type here|enter text)$/i.test(c.text))?.text;
  for (let branch: Element | null = el; branch && !branch.matches('form,body,main,dialog,[role=dialog]'); branch = branch.parentElement) {
    let stop = false;
    for (let prev = branch.previousSibling; prev; prev = prev.previousSibling) {
      if (prev.nodeType === Node.TEXT_NODE) {
        const text = cleanText(prev.textContent, Infinity);
        if (text) parts.unshift(text);
        continue;
      }
      if (!(prev instanceof Element)) continue;
      if (prev.matches(boundary) || prev.matches(controls) || prev.querySelector(controls) ||
          prev.querySelector('aside,nav,form') || (prev instanceof HTMLLabelElement && prev.htmlFor && prev.htmlFor !== el.id)) {
        stop = true;
        break;
      }
      if (prev.matches('small,.help,.help-text,[class*=hint],[class*=helper]') || prev.getClientRects().length === 0) continue;
      const text = promptText(prev);
      if (isUsableLabel(text, Infinity) && text !== instructions) parts.unshift(text);
      if (prev.matches('legend,label,h1,h2,h3,h4,h5,[role=heading]')) {
        stop = true;
        break;
      }
    }
    if (stop || !branch.parentElement || ownControlCount(branch.parentElement) > 1 ||
        branch.parentElement.matches('label,fieldset,[role=listitem],[data-question-id],.form-group,.field')) break;
  }
  let text = parts.join(' ');
  if (!text || !cue.test(text) || !isUsableLabel(text, Infinity)) return;
  if (named && !normalizeQuestionText(text).includes(normalizeQuestionText(named))) {
    if (!cue.test(named) || !/^(?:•|\d+[.)]|include\b|also\b)/i.test(text)) return;
    text = named + ' ' + text;
  }
  if (explicit.some(c => c.text.includes(text))) return;
  return { text, source: 'wrapping-label', strategy: 'structural-association',
    score: 110, evidence: 'Contiguous screening prompt before one response' } satisfies LabelCandidate;
}
