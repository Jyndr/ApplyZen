import type { UniversalExtractionResult, UniversalQuestion } from '../core/questions/question-model';
import { applyFill } from './dom-interaction';

type Binding = { key: string; label: string; documentId: string; value: string; undo?: boolean };
const written = new WeakMap<Element, { before: string; after: string; label: string }>();
export const forgetGenerated = (el: Element) => written.delete(el);

export async function changeGenerated(binding: Binding, scan: UniversalExtractionResult | undefined, elements: Map<string, Element[]>) {
  const q = scan?.questions.find(q => q.controlKey === binding.key && q.documentId === binding.documentId && q.originalText === binding.label);
  const targets = elements.get(binding.key);
  const el = targets?.[0];
  const unavailable = { ok: false, reason: 'The website field changed. Review its current answer.' };
  if (!q || q.isConsent || !el?.isConnected || !targets || q.subFields?.length) return unavailable;
  const choice = q.widgetAdapter === 'generic-combobox' || q.questionType === 'radio' || q.widgetAdapter === 'aria-radiogroup' || q.widgetAdapter === 'aria-listbox';
  if (!binding.undo && (choice || q.widgetAdapter === 'contenteditable')) {
    if (scan?.optionalContext?.prohibitsAi || q.answerState !== 'empty' || q.certainty !== 'clear' ||
        (choice && !q.options.includes(binding.value)) || !withinLimits(q, binding.value) ||
        targets.some(target => target.matches('button:not([type=button]), input[type=submit], :disabled, [aria-disabled=true]'))) return unavailable;
    const [result] = await applyFill(el.ownerDocument, [{
      key: binding.key, type: q.questionType, value: binding.value, widgetAdapter: q.widgetAdapter,
      matchedOption: choice ? binding.value : undefined
    }], elements, new Map());
    return { ...result, ok: result.ok && !!result.verification && Object.values(result.verification).every(Boolean) };
  }
  if (targets.length !== 1 ||
      !(el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'text') ||
        (el instanceof HTMLSelectElement && !el.multiple)) || el.matches(':disabled,[readonly],[aria-disabled=true]')) return unavailable;
  if (binding.undo) {
    const prior = written.get(el);
    if (!prior || prior.label !== binding.label || prior.after !== el.value || q.currentValue !== binding.value) return unavailable;
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype :
      el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, prior.before);
    written.delete(el);
    for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
    await new Promise(resolve => setTimeout(resolve, 150));
    return { ok: el.isConnected && el.value === prior.before, reason: 'Check the current website field.' };
  }
  if (scan?.optionalContext?.prohibitsAi || q.answerState !== 'empty' || q.certainty !== 'clear' ||
      q.autofillStatus !== 'supported' || !withinLimits(q, binding.value)) return unavailable;
  const before = el.value;
  const [result] = await applyFill(el.ownerDocument, [{ key: binding.key, type: q.questionType, value: binding.value }], elements, new Map());
  const ok = result.ok && !!result.verification && Object.values(result.verification).every(Boolean) &&
    (el instanceof HTMLSelectElement ? el.selectedOptions[0]?.textContent?.trim() === binding.value : el.value === binding.value);
  if (ok) written.set(el, { before, after: el.value, label: binding.label });
  return { ...result, ok };
}

function withinLimits(q: UniversalQuestion, value: string) {
  const words = value.trim().split(/\s+/).length, l = q.limits;
  return !!value.trim() && (!q.options.length || q.options.includes(value)) &&
    value.length <= Math.min(l.maxLength ?? Infinity, l.charLimit ?? Infinity) &&
    value.length >= (l.minLength ?? 0) && words <= (l.wordLimit ?? Infinity) && words >= (l.minWords ?? 0);
}
