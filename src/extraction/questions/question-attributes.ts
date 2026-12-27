import { uploadReceipt } from '../../content/file-attachment';
import { ariaOptionText, optionLabel, UPLOAD_TRIGGER_BUTTON_RE, type WidgetAdapter } from '../../content/widget-adapters';
import {
  type AutofillCompatibility,
  type QuestionLimits,
  type QuestionType,
  type QuestionValidation,
  type RequiredStatus
} from '../../core/questions/question-model';
import {
  MAX_INSTRUCTIONS_LEN,
  PLACEHOLDER_OPTION_RE,
  cleanText,
  isSensitiveControl,
  rootLookupById,
  ownControlCount,
  readCleanHeadingOrLabel
} from './document-controls';

export function detectRequired(
  el: Element,
  container: Element | null,
  labelText: string,
  instructions: string
): RequiredStatus {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    if (el.required) return 'required';
  }
  if (el.getAttribute('aria-required') === 'true') return 'required';
  // Accessible-name cleanup often drops aria-hidden stars. Inspect only
  // associated labels, including labels that wrap the control.
  const labels = Array.from((el as HTMLInputElement).labels || []);
  for (const id of (el.getAttribute('aria-labelledby') || '').split(/\s+/)) {
    const ref = id && rootLookupById(el, el.ownerDocument, id);
    if (ref) labels.push(ref as HTMLLabelElement);
  }
  if (labels.some(label => {
    const raw = label.textContent?.trim() || '';
    const marker = label.nextElementSibling;
    const separateStar = marker && marker !== el && marker.matches('span,sup,em,strong,b,abbr') &&
      /^[*✱∗]$/.test(marker.textContent?.trim() || '') && marker.getClientRects().length > 0 &&
      (marker.nextElementSibling === el || label.contains(el) || ownControlCount(marker.parentElement!) === 1);
    return !/\b(?:optional|not required)\b/i.test(raw) &&
      (separateStar || /^[*✱∗]|[*✱∗]\s*:?$|\brequired\)?\s*:?$/i.test(raw) ||
        label.matches('.required,.mandatory,[data-required="true"]') ||
        !!label.querySelector('.required,.mandatory,[aria-label="required" i]'));
  })) return 'required';
  const wrapper = el.closest('[data-required="true"],.required,.mandatory,[aria-required="true"]');
  if (wrapper && ownControlCount(wrapper) === 1) return 'required';
  // Only check container-level required markers when the container owns a single logical field/group.
  // Never let one required field (or a form-wide "Required fields" header) taint optional siblings like Preferred Name or LinkedIn.
  if (container) {
    const isSingleFieldContainer =
      container.matches('.crc-form-row, [role="listitem"], [data-question-id]') ||
      ownControlCount(container) <= 1 ||
      (container.tagName === 'FIELDSET' &&
        container.querySelectorAll('input[type="radio"], input[type="checkbox"]').length >= 2 &&
        container.querySelectorAll(
          'input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]), textarea, select'
        ).length === 0);
    if (isSingleFieldContainer) {
      if (container.querySelector('.crc-form-mandatory, [aria-label*="Required" i], .vnumgf')) return 'required';
      if (
        container.querySelector('[aria-required="true"], input[required], select[required], textarea[required]')
      ) {
        return 'required';
      }
    }
  }
  if (
    /[*\u2731]\s*$/.test(labelText.trim()) ||
    /\(\s*required\s*\)|\brequired\s+field\b/i.test(labelText + ' ' + instructions)
  ) {
    return 'required';
  }
  if (el.getAttribute('role') === 'combobox') {
    const hiddenReq = el
      .closest('.select-shell, .select__control, [class*="select"]')
      ?.parentElement?.querySelector('input[aria-hidden="true"][required]');
    if (hiddenReq) return 'required';
  }
  if (/\(\s*optional\s*\)/i.test(labelText + ' ' + instructions)) {
    return 'optional';
  }
  return 'unknown';
}

export function extractSectionContext(el: Element): string {
  const fs = el.closest('fieldset');
  const legend = fs ? cleanText(fs.querySelector('legend')?.textContent, 100) : '';
  if (legend && ownControlCount(fs!) > 1) return legend;

  const repeatHost = el.closest(
    '[data-repeat-index], .repeat-block, rec-tabular-component, [data-automation-id*="workExperience"], [data-automation-id*="education"]'
  );
  if (repeatHost) {
    const h = repeatHost.querySelector('h1, h2, h3, h4, [role="heading"]');
    const hTxt = h ? readCleanHeadingOrLabel(h) : '';
    if (hTxt && hTxt.length <= 100) return hTxt;
  }

  // Closer preceding section heading before falling back to an outer <section>
  let cur: Element | null = el;
  for (let i = 0; i < 3 && cur && cur.tagName !== 'SECTION'; i++) {
    let prev = cur.previousElementSibling;
    while (prev) {
      if (/^H[1-4]$/.test(prev.tagName)) {
        const txt = cleanText(prev.textContent, 100);
        if (txt) return txt;
      }
      prev = prev.previousElementSibling;
    }
    cur = cur.parentElement;
  }

  const section = el.closest(
    'section, [role="dialog"], rec-tabular-component, .cw-section, .application-section, .w-slide'
  );
  if (section) {
    const h = section.querySelector('h1, h2, h3, [role="heading"]');
    const hTxt = readCleanHeadingOrLabel(h || section);
    if (h && hTxt && hTxt.length <= 100) return hTxt;
  }

  return '';
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10
};

function parseCountToken(tok: string): number | undefined {
  const lower = tok.toLowerCase();
  if (/^\d+$/.test(lower)) return Number(lower);
  return NUMBER_WORDS[lower];
}

export function extractGroupInstructions(container: Element | null, inputs: Element[]): string {
  if (!container) return '';
  const parts: string[] = [];
  for (const el of container.querySelectorAll(
    'p, small, [class*="help"], [class*="hint"], [class*="description"], .caption'
  )) {
    if (inputs.some((inp) => el.contains(inp))) continue;
    if (el.querySelector('input, select, textarea, label, legend, h1, h2, h3, h4, [role="heading"]')) continue;
    const t = cleanText(el.textContent, MAX_INSTRUCTIONS_LEN);
    if (t && !parts.includes(t)) parts.push(t);
  }
  return cleanText(parts.join(' '), MAX_INSTRUCTIONS_LEN);
}

export function extractLimits(el: Element, text: string): QuestionLimits {
  const limits: QuestionLimits = {};
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.maxLength > 0) limits.maxLength = el.maxLength;
    if (el.minLength > 0) limits.minLength = el.minLength;
  }
  const range = text.match(/\b(\d{1,5})\s*(?:[-–—]|to)\s*(\d{1,5})[ -]+words?\b/i);
  if (range && Number(range[1]) <= Number(range[2])) {
    limits.minWords = Number(range[1]);
    limits.wordLimit = Number(range[2]);
  }
  const minWords = text.match(/\b(?:minimum(?: of)?|at least|no fewer than)\s*:?\s*(\d{1,5})\s+words?\b/i);
  if (minWords) limits.minWords = Number(minWords[1]);
  const exact = text.match(/\bexactly\s+(\d{1,5})\s+words?\b/i);
  if (exact) limits.minWords = limits.wordLimit = Number(exact[1]);
  const wordMatch =
    text.match(/\b(?:max(?:imum)?|up to|at most|within|limit(?: of)?|no more than)\s*[:-]?\s*(\d{1,5})\s+words?\b/i) ||
    text.match(/\b(\d{1,5})[\s-]+word\s+limit\b/i);
  if (wordMatch) limits.wordLimit = Number(wordMatch[1]);
  const charMatch =
    text.match(
      /\b(?:max(?:imum)?|up to|at most|within|limit(?: of)?|no more than)\s*[:-]?\s*(\d{1,6})\s+(?:characters?|chars?)\b/i
    ) || text.match(/\bin (\d{1,6}) characters?\b/i) || text.match(/\b(\d{1,6})[\s-]+char(?:acter)?\s+limit\b/i);
  if (charMatch) limits.charLimit = Number(charMatch[1]);

  const numPat = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)';
  const rangeMatch = text.match(
    new RegExp(`\\b(?:choose|select|pick)\\s+${numPat}\\s*(?:-|to|–)\\s*${numPat}\\b`, 'i')
  );
  if (rangeMatch) {
    const lo = parseCountToken(rangeMatch[1]);
    const hi = parseCountToken(rangeMatch[2]);
    if (lo !== undefined) limits.minSelect = lo;
    if (hi !== undefined) limits.maxSelect = hi;
  }
  const maxMatch =
    text.match(
      new RegExp(
        `\\b(?:choose|select|pick|check)\\s+(?:your\\s+)?(?:top|up\\s+to|at\\s+most|no\\s+more\\s+than|max(?:imum)?(?:\\s+of)?)\\s+${numPat}\\b`,
        'i'
      )
    ) ||
    text.match(
      new RegExp(
        `\\b(?:max(?:imum)?|at\\s+most|up\\s+to)\\s+${numPat}\\s+(?:options?|choices?|items?|selections?|skills?|answers?)\\b`,
        'i'
      )
    );
  if (maxMatch) {
    const n = parseCountToken(maxMatch[1]);
    if (n !== undefined) limits.maxSelect = n;
  }
  const minMatch =
    text.match(
      new RegExp(`\\b(?:choose|select|pick|check)\\s+(?:at\\s+least|min(?:imum)?(?:\\s+of)?)\\s+${numPat}\\b`, 'i')
    ) ||
    text.match(
      new RegExp(
        `\\b(?:at\\s+least|min(?:imum)?)\\s+${numPat}\\s+(?:options?|choices?|items?|selections?|skills?|answers?)\\b`,
        'i'
      )
    );
  if (minMatch) {
    const n = parseCountToken(minMatch[1]);
    if (n !== undefined) limits.minSelect = n;
  }
  const exactMatch = text.match(new RegExp(`\\b(?:choose|select|pick)\\s+exactly\\s+${numPat}\\b`, 'i'));
  if (!maxMatch && !exactMatch) {
    const top = text.match(/\btop[ -]+(\d+|one|two|three|four|five)\b/i);
    if (top) limits.exactSelect = parseCountToken(top[1]);
  }
  if (exactMatch) {
    const n = parseCountToken(exactMatch[1]);
    if (n !== undefined) limits.exactSelect = n;
  }
  if (/\b(?:select|check|mark)\s+all\s+that\s+apply\b/i.test(text)) {
    limits.selectAll = true;
  }
  return limits;
}

export function extractValidation(el: Element): QuestionValidation {
  const validation: QuestionValidation = {};
  if (el instanceof HTMLInputElement) {
    if (el.pattern) validation.pattern = el.pattern;
    if (el.min) validation.min = el.min;
    if (el.max) validation.max = el.max;
    if (el.step) validation.step = el.step;
    if (el.accept) validation.accept = el.accept;
    if (el.inputMode) validation.inputMode = el.inputMode;
  } else if (el instanceof HTMLTextAreaElement) {
    if (el.inputMode) validation.inputMode = el.inputMode;
  }
  return validation;
}

export function isRatingScale(options: string[]): boolean {
  if (options.length < 3 || options.length > 11) return false;
  return options.every((o, i) => {
    const n = Number(o.trim());
    return Number.isInteger(n) && (i === 0 ? n === 0 || n === 1 : n === Number(options[i - 1].trim()) + 1);
  });
}

export function inferQuestionType(
  tag: string,
  type: string,
  role: string | undefined,
  options: string[],
  hasAdapter: WidgetAdapter | undefined,
  isContentEditable: boolean
): QuestionType {
  if (hasAdapter === 'aria-checkbox-group') return 'checkbox-group';
  if (hasAdapter === 'aria-radiogroup') return isRatingScale(options) ? 'rating-scale' : 'radio';
  if (hasAdapter === 'aria-listbox' || hasAdapter === 'zoho-dropdown') return 'select';
  if (hasAdapter === 'aria-checkbox') return 'checkbox';
  if (isContentEditable) return 'contenteditable';
  if (tag === 'textarea') return 'textarea';
  if (tag === 'select') return 'select';
  if (type === 'file') return 'file';
  if (type === 'radio') return isRatingScale(options) ? 'rating-scale' : 'radio';
  if (type === 'checkbox') return options.length > 1 ? 'checkbox-group' : 'checkbox';
  if (type === 'email') return 'email';
  if (type === 'tel') return 'phone';
  if (type === 'url') return 'url';
  if (type === 'number' || role === 'spinbutton') return 'number';
  if (type === 'date') return 'date';
  if (type === 'month') return 'month';
  if (type === 'time') return 'time';
  if (role === 'combobox') return 'combobox';
  if (type === 'text') return 'text';
  return 'unknown';
}

export function answerStateForControl(
  el: Element,
  targets: Element[],
  adapter?: WidgetAdapter
): {
  state: 'empty' | 'has-value' | 'unknown';
  currentValue?: string;
} {
  if (
    (el instanceof HTMLButtonElement || el.getAttribute('role') === 'button') &&
    UPLOAD_TRIGGER_BUTTON_RE.test(cleanText(el.textContent || el.getAttribute('aria-label')))
  ) {
    const host = el.closest('[role="listitem"], [data-question-id], .question-card, .form-field, .form-group');
    const receipt = uploadReceipt(host);
    if (receipt)
      return { state: 'has-value', currentValue: cleanText(receipt.textContent, 120) || 'File attached' };
    return { state: 'empty' };
  }
  if (isSensitiveControl(el)) return { state: 'unknown' };
  if (adapter === 'zoho-skills') {
    const chips = Array.from(
      el
        .closest('rec-skills-component, skills-tag')
        ?.querySelectorAll('.skill-chip, .skillset-tag-item, lyte-chip') || []
    )
      .map((c) => cleanText(c.textContent, 80))
      .filter(Boolean);
    if (chips.length) return { state: 'has-value', currentValue: chips.join(', ') };
  }
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    if (t === 'file') {
      return el.files && el.files.length > 0
        ? { state: 'has-value', currentValue: el.files[0]?.name }
        : { state: 'empty' };
    }
    if (t === 'radio') {
      const checked = targets.find((x) => x instanceof HTMLInputElement && x.checked) as
        | HTMLInputElement
        | undefined;
      if (!checked) return { state: 'empty' };
      const label = checked.labels?.[0]?.textContent || checked.value;
      return { state: 'has-value', currentValue: cleanText(label, 120) || undefined };
    }
    if (t === 'checkbox') {
      if (targets.length > 1) {
        const checked = targets.filter((x) => x instanceof HTMLInputElement && x.checked) as HTMLInputElement[];
        if (!checked.length) return { state: 'empty' };
        const vals = checked.map((c) => cleanText(c.labels?.[0]?.textContent || c.value, 120)).filter(Boolean);
        return { state: 'has-value', currentValue: vals.join(', ') || undefined };
      }
      return { state: el.checked ? 'has-value' : 'empty', currentValue: el.checked ? 'true' : 'false' };
    }
    return el.value.trim() ? { state: 'has-value', currentValue: el.value } : { state: 'empty' };
  }
  if (el instanceof HTMLTextAreaElement) {
    return el.value.trim() ? { state: 'has-value', currentValue: el.value } : { state: 'empty' };
  }
  if (el instanceof HTMLSelectElement) {
    if (el.multiple) {
      const vals = Array.from(el.selectedOptions)
        .filter(
          (o) => o.value.trim().length > 0 && !o.disabled && !PLACEHOLDER_OPTION_RE.test(cleanText(o.textContent))
        )
        .map((o) => cleanText(o.textContent || o.value, 80));
      return vals.length ? { state: 'has-value', currentValue: vals.join(', ') } : { state: 'empty' };
    }
    const opt = el.selectedOptions[0];
    const txt = optionLabel(opt?.textContent, opt?.value);
    const ok = !!opt && opt.value.trim().length > 0 && !opt.disabled && !PLACEHOLDER_OPTION_RE.test(txt);
    return ok ? { state: 'has-value', currentValue: txt } : { state: 'empty' };
  }
  if (adapter === 'aria-radiogroup') {
    const c = targets.find((r) => r.getAttribute('aria-checked') === 'true');
    return c ? { state: 'has-value', currentValue: ariaOptionText(c) } : { state: 'empty' };
  }
  if (adapter === 'aria-checkbox' || adapter === 'aria-checkbox-group') {
    const c = targets.filter((r) => r.getAttribute('aria-checked') === 'true');
    return c.length ? { state: 'has-value', currentValue: c.map(ariaOptionText).join(', ') } : { state: 'empty' };
  }
  if (adapter === 'zoho-dropdown') {
    const txt = cleanText(el.querySelector('lyte-drop-button')?.textContent);
    return txt && !/^(-?none-?|loading|select|choose|select one\.{0,3}|month|year)$/i.test(txt)
      ? { state: 'has-value', currentValue: txt }
      : { state: 'empty' };
  }
  if (adapter === 'aria-listbox') {
    const opt = el.querySelector('[role="option"][aria-selected="true"]');
    const txt = cleanText(opt?.getAttribute('aria-label') || opt?.textContent);
    return txt && !/^(choose|select|select one\.{0,3})$/i.test(txt)
      ? { state: 'has-value', currentValue: txt }
      : { state: 'empty' };
  }
  if (adapter === 'generic-combobox') {
    const raw = el instanceof HTMLInputElement ? el.value : cleanText(el.textContent);
    return raw && !PLACEHOLDER_OPTION_RE.test(raw)
      ? { state: 'has-value', currentValue: raw }
      : { state: 'empty' };
  }
  if (adapter === 'contenteditable' && el instanceof HTMLElement && el.isContentEditable) {
    const raw = el.textContent?.trim();
    return raw ? { state: 'has-value', currentValue: raw } : { state: 'empty' };
  }
  return { state: 'unknown' };
}

export function autofillCompat(
  qType: QuestionType,
  hasControl: boolean,
  adapter: WidgetAdapter | undefined,
  isCustomUnadapted: boolean
): AutofillCompatibility {
  if (!hasControl) return 'no-control';
  if (adapter) return 'widget-adapter';
  if (qType === 'matrix' || qType === 'composite-date' || qType === 'contenteditable') return 'manual-copy';
  if (qType === 'file' && isCustomUnadapted) return 'file-manual';
  if (isCustomUnadapted) return 'unsupported';
  if (
    [
      'text',
      'textarea',
      'email',
      'phone',
      'url',
      'number',
      'date',
      'month',
      'time',
      'select',
      'radio',
      'checkbox',
      'file'
    ].includes(qType)
  ) {
    return 'supported';
  }
  return 'manual-copy';
}

export function detectRepeatInfo(el: Element, doc: Document): { isRepeated: boolean; repeatIndex?: number } {
  const repeatedHost = el.closest(
    'rec-tabular-component, [data-automation-id*="workExperience"], [data-automation-id*="education"], [data-repeat-index], [class*="repeat"]'
  );
  if (!repeatedHost) return { isRepeated: false };
  const idxAttr = repeatedHost.getAttribute('data-repeat-index');
  if (idxAttr && /^\d+$/.test(idxAttr)) return { isRepeated: true, repeatIndex: Number(idxAttr) + 1 };
  const siblings = Array.from(doc.querySelectorAll(repeatedHost.tagName)).filter(
    (s) => s.className === repeatedHost.className && s.parentElement === repeatedHost.parentElement
  );
  if (siblings.length > 1) return { isRepeated: true, repeatIndex: siblings.indexOf(repeatedHost) + 1 };
  return { isRepeated: true, repeatIndex: 1 };
}
