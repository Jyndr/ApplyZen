import type { DiscoveredWidget, WidgetAdapter } from '../core/questions/widget-model';
import { fillLyteWidget, zohoDropdownOptions, zohoDropdownValue, zohoRowLabel } from './lyte-adapter';
import { clean, cleanQuestionHeading, dispatchClick, norm, wait } from './widget-dom';
export type { WidgetAdapter } from '../core/questions/widget-model';
const GENERIC_UPLOAD_LABEL_RE =
  /^(?:upload|choose|select|attach|add)\s+(?:a\s+|your\s+)?(?:file|resume|cv|document)$|^browse$/i;
export const UPLOAD_TRIGGER_BUTTON_RE =
  /\b(?:add|upload|attach|choose|select)\s+(?:a\s+|your\s+|new\s+)?(?:file|resume|cv|document)\b/i;

/** Traverse light DOM and any open shadow roots in document order. */
export function querySelectorAllDeep(doc: Document, selector: string): Element[] {
  const results: Element[] = [];
  const visit = (root: Document | ShadowRoot, depth: number) => {
    if (depth > 32) return;
    for (const el of root.querySelectorAll('*')) {
      if (el.matches(selector)) results.push(el);
      if (el.shadowRoot) visit(el.shadowRoot, depth + 1);
    }
  };
  visit(doc, 0);
  return results;
}

/** Returns true when a hidden native file input sits inside an active visible upload widget. */
export function hasVisibleUploadWrapper(el: Element, win: Window): boolean {
  if (!(el instanceof HTMLInputElement) || el.type.toLowerCase() !== 'file') return false;
  let wrapper = el.closest(
    'lyte-fileupload, rec-file-upload-component, .w-file-upload, [data-automation-id*="file"], [data-dropzone], .dropzone, [class*="file-upload"], [class*="upload-wrapper"], [class*="uploader"], [class*="upload-box"], [class*="upload-field"], label, [role="listitem"], [data-question-id]'
  );
  if (!wrapper && el.parentElement && el.parentElement.querySelectorAll('input[type="file"]').length === 1) {
    const trigger = Array.from(el.parentElement.querySelectorAll('button, [role="button"], label')).find((b) =>
      UPLOAD_TRIGGER_BUTTON_RE.test(clean(b.textContent || b.getAttribute('aria-label')))
    );
    if (trigger) wrapper = el.parentElement;
  }
  if (!wrapper || wrapper.querySelectorAll('input[type="file"]').length !== 1) return false;
  if (el.hidden && !Array.from(el.labels || []).some(label => label.getClientRects().length) &&
      !wrapper.querySelector('button,[role=button],[data-dropzone]') && !wrapper.matches('[data-dropzone],.dropzone')) return false;
  let cur: Element | null = wrapper;
  while (cur) {
    if (cur instanceof HTMLElement) {
      if (cur.hidden || cur.getAttribute('aria-hidden') === 'true') return false;
      const cs = win.getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    cur = cur.parentElement;
  }
  // Require a visible upload trigger/area when the native file input itself is hidden (e.g. sr-only).
  const rect = wrapper.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

/** Detects internal helper controls (like Zoho country-code search or nested inputs inside adapted widgets) that shouldn't be emitted separately. */
export function isInternalWidgetControl(el: Element): boolean {
  if (el.closest('[data-zcqa="easy_apply"], #rec-easyresume')) return true;
  if (el.closest('.zrc-cc-dropbox, .lyteDropdownHidden .lyteSearchInput')) return true;
  if (el instanceof HTMLInputElement && /search country with dial code/i.test(el.placeholder)) return true;
  // Dropdown inner search/display inputs inside non-autocomplete lyte-dropdown belong to the zoho-dropdown widget.
  const lyteDd = el.closest('lyte-dropdown');
  if (lyteDd && !el.closest('lyte-autocomplete') && !el.closest('rec-skills-component')) {
    return true;
  }
  if ((el.getAttribute('role') === 'combobox' || el.getAttribute('role') === 'listbox') && lyteDd) {
    return true;
  }
  return false;
}

/** Resolves framework-specific wrapper labels missed by naive label-for / wrapping-label lookups. */
export function resolveWrapperLabel(
  el: Element,
  doc: Document
): { label: string; source: DiscoveredWidget['labelSource'] } | undefined {
  if (el.closest('rec-form-component, .crc-form-row, lyte-input, lyte-dropdown, lyte-fileupload')) {
    const z = zohoRowLabel(el);
    if (z) return z;
  }

  // Google Forms / ARIA card containers: only treat [role="listitem"] as a question card if it carries a [role="heading"].
  const card = el.closest('[role="listitem"]');
  if (card) {
    const heading = card.querySelector('[role="heading"]');
    const headingText = cleanQuestionHeading(heading?.textContent);
    if (headingText) return { label: headingText, source: 'aria-labelledby' };
  }

  // File upload wrappers whose inner <label for> only says "Upload File" / "Browse".
  if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'file') {
    const explicit = el.id ? doc.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    const explicitText = clean(explicit?.textContent);
    if (explicitText && !GENERIC_UPLOAD_LABEL_RE.test(explicitText)) {
      return { label: explicitText, source: 'label-for' };
    }
    const uploadWrap = el.closest('.w-file-upload, lyte-fileupload, rec-file-upload-component');
    const groupWrap = uploadWrap?.parentElement;
    if (groupWrap) {
      const siblingLabel = groupWrap.querySelector('label:not(.w-file-upload-label), h3, h4, strong');
      const txt = cleanQuestionHeading(siblingLabel?.textContent);
      if (txt && !GENERIC_UPLOAD_LABEL_RE.test(txt)) return { label: txt, source: 'wrapping-label' };
      const prev = uploadWrap.previousElementSibling;
      const prevTxt = cleanQuestionHeading(prev?.textContent);
      if (prevTxt && prevTxt.length <= 60 && !GENERIC_UPLOAD_LABEL_RE.test(prevTxt)) {
        return { label: prevTxt, source: 'wrapping-label' };
      }
    }
  }

  // Webflow / modern stacked wrappers where <label> sits as previousElementSibling of input wrapper div.
  const wrap = el.parentElement;
  if (wrap && !el.closest('label')) {
    const prev = wrap.previousElementSibling;
    if (
      prev &&
      ['LABEL', 'SPAN', 'P', 'DIV', 'H3', 'H4', 'STRONG'].includes(prev.tagName) &&
      !prev.querySelector('input, select, textarea')
    ) {
      const txt = cleanQuestionHeading(prev.textContent);
      if (txt && txt.length <= 80 && !GENERIC_UPLOAD_LABEL_RE.test(txt)) {
        return { label: txt, source: 'wrapping-label' };
      }
    }
  }

  return undefined;
}

export function optionLabel(...values: (string | null | undefined)[]) {
  const labels = values.map((v) => clean(v));
  const text = labels.find((v) => v && !/^__.*__$/.test(v));
  return text || (labels.some((v) => /other/i.test(v)) ? 'Other' : '');
}
export function ariaOptionText(el: Element): string {
  const root = el.getRootNode() as Document | ShadowRoot;
  const linked = el
    .getAttribute('aria-labelledby')
    ?.split(/\s+/)
    .map((id) => root.getElementById(id)?.textContent)
    .join(' ');
  return optionLabel(linked, el.getAttribute('aria-label'), el.textContent, el.getAttribute('data-value'));
}

function choiceCard(cb: Element, role: 'radio' | 'checkbox') {
  for (let el = cb.parentElement; el && !el.matches('form, body, main'); el = el.parentElement) {
    if (el.querySelectorAll('[role="' + role + '"]').length < 2) continue;
    const headings = el.querySelectorAll('legend,h2,h3,h4,[role="heading"]');
    if (headings.length > 1 || el.querySelector(role === 'checkbox' ? '[role="radio"]' : '[role="checkbox"]'))
      break;
    if (headings.length || el.matches('[role="group"],fieldset,[data-question-id],[role="listitem"]')) return el;
  }
  return cb;
}

/** Discovers portal-specific & ARIA composite widgets (`lyte-dropdown`, Google Forms radio/checkbox/listbox). */
export function discoverWidgets(
  doc: Document,
  win: Window,
  forms: Element[],
  isVisibleFn: (el: Element, win: Window) => boolean,
  getLabelFn: (el: Element, doc: Document) => { label: string; source: DiscoveredWidget['labelSource'] }
): { widgets: DiscoveredWidget[]; claimedElements: Set<Element> } {
  const widgets: DiscoveredWidget[] = [];
  const claimedElements = new Set<Element>();

  // 0. Select2 widgets: consolidate hidden backing <select> + .select2-container + rendered [role="combobox"]
  for (const sel of querySelectorAllDeep(doc, 'select.select2-hidden-accessible, select[data-select2-id]')) {
    if (!(sel instanceof HTMLSelectElement) || sel.disabled) continue;
    const next = sel.nextElementSibling;
    const container =
      (next?.classList?.contains('select2-container') ? next : null) ||
      (sel.id ? doc.querySelector(`[id^="select2-${CSS.escape(sel.id)}"]`)?.closest('.select2-container') : null);
    if (!container) continue;
    if (!isVisibleFn(container, win)) continue;

    const form = sel.closest('form');
    const formIndex = form ? forms.indexOf(form) : -1;
    const { label, source } = resolveWrapperLabel(sel, doc) || getLabelFn(sel, doc);
    const options = Array.from(sel.options)
      .filter(
        (o) =>
          !o.disabled &&
          o.value.trim() !== '' &&
          !/^(?:select\s+an?\s+option|choose\s+an?\s+option|please\s+select|select\s+one\.{0,3}|--\s*select|-?none-?)$/i.test(
            clean(o.textContent)
          )
      )
      .map((o) => clean(o.textContent || o.value))
      .filter(Boolean);
    const selectedOpts = Array.from(sel.selectedOptions).filter(
      (o) =>
        !o.disabled &&
        o.value.trim() !== '' &&
        !/^(?:select\s+an?\s+option|choose\s+an?\s+option|please\s+select|select\s+one\.{0,3}|--\s*select|-?none-?)$/i.test(
          clean(o.textContent)
        )
    );
    const cur = selectedOpts
      .map((o) => clean(o.textContent || o.value))
      .filter(Boolean)
      .join(', ');
    const required =
      sel.required ||
      sel.getAttribute('aria-required') === 'true' ||
      !!container.querySelector('[aria-required="true"]');

    claimedElements.add(sel);
    claimedElements.add(container);
    for (const inner of container.querySelectorAll(
      'input, select, textarea, [role="combobox"], [role="listbox"], [role="textbox"]'
    )) {
      claimedElements.add(inner);
    }

    widgets.push({
      element: sel,
      targets: [sel, container],
      tag: 'select',
      type: 'select',
      role: 'combobox',
      label,
      labelSource: source,
      name: sel.name || '',
      id: sel.id || '',
      required,
      multiple: sel.multiple || undefined,
      options,
      existingValue: cur.length > 0,
      currentValue: cur || undefined,
      adapter: 'select2',
      formIndex
    });
  }

  // 1. Custom <lyte-dropdown> widgets (framework-based, independent of domain)
  for (const dd of querySelectorAllDeep(doc, 'lyte-dropdown')) {
    if (dd.closest('.zrc-cc-dropbox') || dd.querySelector('.zrc-cc-dropbox')) continue;
    if (dd.closest('crux-phone-component')) continue;
    if (dd.closest('lyte-autocomplete')) continue;
    if (!isVisibleFn(dd, win)) continue;

    const form = dd.closest('form');
    const formIndex = form ? forms.indexOf(form) : -1;
    const { label, source } = resolveWrapperLabel(dd, doc) || getLabelFn(dd, doc);
    const options = zohoDropdownOptions(dd);
    const cur = zohoDropdownValue(dd);
    const required = !!dd.closest('.mandatoryField, .crc-form-row')?.querySelector('.crc-form-mandatory');

    for (const child of dd.querySelectorAll('input, [role="combobox"], [role="listbox"]')) {
      claimedElements.add(child);
    }
    claimedElements.add(dd);

    widgets.push({
      element: dd,
      targets: [dd],
      tag: 'lyte-dropdown',
      type: 'select',
      role: 'combobox',
      label: label || 'Selection',
      labelSource: source,
      name: dd.getAttribute('lt-prop-name') || '',
      id: dd.id || '',
      required,
      options,
      existingValue: cur.length > 0,
      currentValue: cur,
      adapter: 'zoho-dropdown',
      formIndex
    });
  }

  // 2. ARIA [role="radiogroup"] (Google Forms / Microsoft Forms / modern ARIA forms)
  const groups = new Map<Element, Element[]>();
  for (const radio of querySelectorAllDeep(doc, '[role="radio"]')) {
    if (radio instanceof HTMLInputElement || !isVisibleFn(radio, win)) continue;
    const group = radio.closest('[role="radiogroup"]') || choiceCard(radio, 'radio');
    if (group === radio) continue;
    const list = groups.get(group) || [];
    list.push(radio);
    groups.set(group, list);
  }
  for (const [group, radios] of groups) {
    if (group.closest('lyte-dropdown')) continue;
    if (!isVisibleFn(group, win)) continue;
    if (!radios.length) continue;

    const form = group.closest('form');
    const formIndex = form ? forms.indexOf(form) : -1;
    const { label, source } = resolveWrapperLabel(group, doc) || getLabelFn(group, doc);
    const options = radios.map(ariaOptionText).filter(Boolean);
    const checked = radios.find((r) => r.getAttribute('aria-checked') === 'true');
    const cur = checked ? ariaOptionText(checked) : '';
    const required =
      group.getAttribute('aria-required') === 'true' ||
      !!group.closest('[role="listitem"]')?.querySelector('[aria-label*="Required"], .vnumgf');

    for (const r of radios) claimedElements.add(r);
    claimedElements.add(group);

    widgets.push({
      element: group,
      targets: radios,
      tag: group.tagName.toLowerCase(),
      type: 'radio',
      role: 'radiogroup',
      label,
      labelSource: source,
      name: '',
      id: group.id || '',
      required,
      options,
      existingValue: !!checked,
      currentValue: cur,
      adapter: 'aria-radiogroup',
      formIndex
    });
  }

  // 3. ARIA [role="checkbox"] (single or grouped inside a [role="listitem"] question card)
  const checkboxesByCard = new Map<Element, Element[]>();
  for (const cb of querySelectorAllDeep(doc, '[role="checkbox"]')) {
    if (cb instanceof HTMLInputElement || !isVisibleFn(cb, win)) continue;
    const card = choiceCard(cb, 'checkbox');
    const list = checkboxesByCard.get(card) || [];
    list.push(cb);
    checkboxesByCard.set(card, list);
  }
  for (const [boundary, cbs] of checkboxesByCard) {
    const first = cbs[0];
    const form = first.closest('form');
    const formIndex = form ? forms.indexOf(form) : -1;
    for (const cb of cbs) claimedElements.add(cb);

    if (cbs.length === 1) {
      const { label, source } = resolveWrapperLabel(first, doc) || getLabelFn(first, doc);
      const checked = first.getAttribute('aria-checked') === 'true';
      widgets.push({
        element: first,
        targets: [first],
        tag: first.tagName.toLowerCase(),
        type: 'checkbox',
        role: 'checkbox',
        label: label || ariaOptionText(first),
        labelSource: label ? source : 'aria-label',
        name: '',
        id: first.id || '',
        required: first.getAttribute('aria-required') === 'true',
        existingValue: checked,
        currentValue: checked ? 'true' : 'false',
        adapter: 'aria-checkbox',
        formIndex
      });
    } else {
      const { label, source } = resolveWrapperLabel(first, doc) || getLabelFn(first, doc);
      const options = cbs.map(ariaOptionText).filter(Boolean);
      const checkedValues = cbs.filter((c) => c.getAttribute('aria-checked') === 'true').map(ariaOptionText);
      widgets.push({
        element: boundary,
        multiple: true,
        targets: cbs,
        tag: first.tagName.toLowerCase(),
        type: 'checkbox',
        role: 'checkbox',
        label,
        labelSource: source,
        name: '',
        id: first.id || '',
        required: cbs.some((c) => c.getAttribute('aria-required') === 'true'),
        options,
        existingValue: checkedValues.length > 0,
        currentValue: checkedValues.join(', '),
        adapter: 'aria-checkbox-group',
        formIndex
      });
    }
  }

  // 4. ARIA [role="listbox"] (Google Forms / Microsoft Forms dropdowns, when not inside a native <select> or Zoho <lyte-dropdown>)
  for (const lb of querySelectorAllDeep(doc, '[role="listbox"]')) {
    if (lb.tagName.toLowerCase() === 'select' || lb.closest('lyte-dropdown')) continue;
    const root = lb.getRootNode() as ShadowRoot | Document;
    if (lb.id && root.querySelector(`[role=combobox][aria-controls~="${CSS.escape(lb.id)}"],[role=combobox][aria-owns~="${CSS.escape(lb.id)}"]`)) {
      claimedElements.add(lb);
      continue;
    }
    // Skip popups that only render floating [role="option"] menus separate from an existing listbox trigger
    if (!isVisibleFn(lb, win)) continue;
    const isPopupOnly =
      !lb.closest('[role="listitem"]') && !lb.getAttribute('aria-labelledby') && !lb.getAttribute('aria-label');
    if (isPopupOnly && widgets.some((w) => w.adapter === 'aria-listbox')) continue;

    const form = lb.closest('form');
    const formIndex = form ? forms.indexOf(form) : -1;
    const { label, source } = resolveWrapperLabel(lb, doc) || getLabelFn(lb, doc);
    const optionEls = Array.from(lb.querySelectorAll('[role="option"]'));
    const options = optionEls
      .map(ariaOptionText)
      .filter((t) => t && !/^(choose|select|select one\.{0,3})$/i.test(t));
    const selectedOpt = optionEls.find((o) => o.getAttribute('aria-selected') === 'true');
    const selectedText = selectedOpt ? ariaOptionText(selectedOpt) : '';
    const cur = selectedText && !/^(choose|select)$/i.test(selectedText) ? selectedText : '';

    claimedElements.add(lb);
    widgets.push({
      element: lb,
      targets: [lb],
      tag: lb.tagName.toLowerCase(),
      type: 'select',
      role: 'listbox',
      label,
      labelSource: source,
      name: '',
      id: lb.id || '',
      required: lb.getAttribute('aria-required') === 'true',
      options,
      existingValue: cur.length > 0,
      currentValue: cur,
      adapter: 'aria-listbox',
      formIndex
    });
  }

  // 5. Generic manual file-picker question cards ("Add file" / "Upload resume" button with no native <input type="file">)
  for (const card of querySelectorAllDeep(
    doc,
    '[role="listitem"], [data-question-id], .question-card, .form-field, .form-group, [data-dropzone], .dropzone, [ondrop]'
  )) {
    if (
      card.querySelector('input, textarea, select, [role="radiogroup"], [role="checkbox"], [role="listbox"]')
    )
      continue;
    const btn = Array.from(card.querySelectorAll('[role="button"], button')).find(
      (b) => isVisibleFn(b, win) && UPLOAD_TRIGGER_BUTTON_RE.test(clean(b.textContent || b.getAttribute('aria-label')))
    );
    const target = btn || (card.matches('[data-dropzone], .dropzone, [ondrop]') && isVisibleFn(card, win) ? card : undefined);
    if (!target || claimedElements.has(target)) continue;
    const form = card.closest('form');
    const formIndex = form ? forms.indexOf(form) : -1;
    const heading = cleanQuestionHeading(
      card.querySelector('[role="heading"], label, h3, h4, strong')?.textContent
    );
    const btnText = clean(target.textContent || target.getAttribute('aria-label'));
    const label = heading || btnText || 'File upload';
    claimedElements.add(target);
    widgets.push({
      element: target,
      targets: [target],
      tag: target.tagName.toLowerCase(),
      type: 'file',
      role: 'button',
      label,
      labelSource: heading ? 'aria-labelledby' : 'attribute',
      name: '',
      id: target.id || '',
      required:
        !!card.querySelector('[aria-label*="Required"], .vnumgf') ||
        /\*\s*$/.test(card.querySelector('[role="heading"],label,h3,h4,strong')?.textContent || ''),
      existingValue: false,
      isCustomWidget: true,
      formIndex
    });
  }

  return { widgets, claimedElements };
}

/** Executes a widget-specific fill action and returns `{ ok, reason }`. */
export async function applyWidgetFill(
  doc: Document,
  adapter: WidgetAdapter,
  els: Element[],
  value: string,
  matchedOption: string | undefined,
  setNativeValueFn: (el: HTMLInputElement | HTMLTextAreaElement, value: string) => void
): Promise<{ ok: boolean; reason?: string }> {
  const first = els[0];
  const targetText = norm(matchedOption || value);
  // Portal menus can be mounted outside the trigger. Only consider a
  // uniquely newly opened list or an explicitly associated popup.
  const visibleMenus = () => Array.from(doc.querySelectorAll('[role=listbox]')).filter(
    el => el.getClientRects().length && !el.closest('[hidden],[aria-hidden=true]'));
  const previousMenus = new Set(adapter === 'aria-listbox' || adapter === 'generic-combobox' ? visibleMenus() : []);
  const popup = () => {
    const opened = visibleMenus().filter(el => el !== first && !previousMenus.has(el));
    return opened.length === 1 ? opened[0] : undefined;
  };

  if (adapter === 'aria-radiogroup') {
    if (els.some((e) => e.getAttribute('aria-checked') === 'true')) {
      return { ok: false, reason: 'Already filled' };
    }
    const choice = els.find((e) => norm(ariaOptionText(e)) === targetText);
    if (!choice) return { ok: false, reason: 'Matching option not found' };
    dispatchClick(choice);
    await wait(60);
    const ok = choice.getAttribute('aria-checked') === 'true';
    return { ok, reason: ok ? undefined : 'Selection was rejected' };
  }

  if (adapter === 'aria-checkbox') {
    const desired = value === 'true';
    const current = first.getAttribute('aria-checked') === 'true';
    if (current !== desired) {
      dispatchClick(first);
      await wait(60);
    }
    const ok = (first.getAttribute('aria-checked') === 'true') === desired;
    return { ok, reason: ok ? undefined : 'Checkbox state was rejected' };
  }

  if (adapter === 'aria-checkbox-group') {
    const wanted = new Set((matchedOption || value).split(/[,|]/).map(norm).filter(Boolean));
    for (const cb of els) {
      if (wanted.has(norm(ariaOptionText(cb))) && cb.getAttribute('aria-checked') !== 'true') {
        dispatchClick(cb);
      }
    }
    await wait(60);
    const ok = [...wanted].every((value) =>
      els.some((cb) => norm(ariaOptionText(cb)) === value && cb.getAttribute('aria-checked') === 'true')
    );
    return { ok, reason: ok ? undefined : 'Matching checkbox option not found' };
  }

  if (adapter === 'aria-listbox') {
    if (first.querySelector('[role="option"][aria-selected="true"]:not([data-value=""])')) {
      const sel = ariaOptionText(first.querySelector('[role="option"][aria-selected="true"]')!);
      if (sel && !/^(choose|select)$/i.test(sel)) return { ok: false, reason: 'Already filled' };
    }
    const trigger = first.querySelector('[role="presentation"], [aria-haspopup="listbox"]') || first;
    dispatchClick(trigger);
    await wait(120);
    // A different listbox can contain a matching option. Never search the
    // entire document and click a control owned by another question.
    const menu = popup();
    const optionPool = [first, ...(menu ? [menu] : [])].flatMap(root =>
      Array.from(root.querySelectorAll('[role="option"]')).filter(o =>
        o.closest('[role="listbox"]') === root && !o.matches('[aria-disabled=true],:disabled')));
    const opt = optionPool.find((o) => {
      const txt = norm(ariaOptionText(o));
      return txt === targetText && txt !== 'choose' && txt !== 'select';
    });
    if (!opt) return { ok: false, reason: 'Matching option not found' };
    dispatchClick(opt);
    await wait(80);
    const ok = Array.from(first.querySelectorAll('[role="option"][aria-selected=true]'))
      .some(o => norm(ariaOptionText(o)) === targetText);
    return { ok, reason: ok ? undefined : 'Option selection did not persist' };
  }

  if (adapter.startsWith('zoho-')) return fillLyteWidget(doc, adapter, first, value, targetText, setNativeValueFn);
  if (adapter === 'select2') {
    const select = first instanceof HTMLSelectElement ? first : null;
    const container =
      els.find((e) => e.classList?.contains('select2-container')) ||
      (select?.nextElementSibling?.classList?.contains('select2-container') ? select.nextElementSibling : null) ||
      first.closest('.select2-container');

    const desiredItems = select?.multiple
      ? value
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [matchedOption || value].filter(Boolean);
    if (!desiredItems.length) return { ok: false, reason: 'No value to select' };

    if (select) {
      let changed = false;
      const availableOpts = Array.from(select.options).filter((o) => !o.disabled && o.value.trim() !== '');
      for (const desired of desiredItems) {
        const wantNorm = norm(desired);
        const matchOpt = availableOpts.find(
          (o) => norm(o.textContent || '') === wantNorm || norm(o.value) === wantNorm
        );
        if (!matchOpt) continue;
        if (select.multiple) {
          if (!matchOpt.selected) {
            matchOpt.selected = true;
            changed = true;
          }
        } else {
          select.value = matchOpt.value;
          changed = true;
        }
      }
      if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
        // Notify Select2 UI if it listens via custom events.
        select.dispatchEvent(new CustomEvent('select2:select', { bubbles: true }));
        await wait(80);
        const rendered = norm(container?.querySelector('.select2-selection__rendered')?.textContent || '');
        if (select.multiple) {
          const selectedCount = Array.from(select.selectedOptions).filter((o) => o.value.trim() !== '').length;
          return { ok: selectedCount > 0, reason: selectedCount > 0 ? undefined : 'Selection was rejected' };
        }
        const ok =
          Array.from(select.selectedOptions).some(
            (o) => norm(o.textContent || '') === targetText || norm(o.value) === targetText
          ) || rendered.includes(targetText);
        if (ok) return { ok: true };
      }
    }

    // Fallback: drive visible Select2 trigger + search box + results list.
    const trigger = container?.querySelector('.select2-selection, [role="combobox"]');
    if (!trigger) return { ok: false, reason: 'Select option directly on page' };
    let matchedCount = 0;
    for (const desired of desiredItems.slice(0, 12)) {
      const wantNorm = norm(desired);
      dispatchClick(trigger);
      await wait(120);
      const search = doc.querySelector(
        '.select2-container--open .select2-search__field, .select2-search--dropdown .select2-search__field'
      );
      if (search instanceof HTMLInputElement || search instanceof HTMLTextAreaElement) {
        setNativeValueFn(search, desired);
        await wait(150);
      }
      const results = Array.from(
        doc.querySelectorAll(
          '.select2-results__option:not([aria-disabled="true"]):not(.select2-results__option--load-more)'
        )
      );
      const exact = results.find((r) => norm(r.textContent || '') === wantNorm);
      if (exact) {
        dispatchClick(exact);
        matchedCount++;
        await wait(90);
      } else {
        // Close dropdown cleanly if no exact match
        dispatchClick(doc.body);
        await wait(40);
      }
    }
    return {
      ok: matchedCount > 0,
      reason: matchedCount > 0 ? undefined : 'Matching option not found — select manually'
    };
  }

  if (adapter === 'generic-combobox') {
    const trigger = first;
    const currentText = norm(first instanceof HTMLInputElement ? first.value : clean(first.textContent));
    if (currentText && !/^(choose|select|select one|select an option|choose an option)$/.test(currentText)) {
      return { ok: false, reason: 'Already filled' };
    }
    const unsafe = 'a[href],button:not([type=button]),input[type=submit],input[type=image],:disabled,[aria-disabled=true]';
    if (trigger.closest(unsafe))
      return { ok: false, reason: 'Select directly on the website' };
    const root = trigger.getRootNode() as ShadowRoot | Document;
    const controlsId = trigger.getAttribute('aria-controls') || trigger.getAttribute('aria-owns') || '';
    dispatchClick(trigger);
    await wait(120);
    if (!trigger.isConnected || trigger.closest(unsafe) ||
        norm(trigger instanceof HTMLInputElement ? trigger.value : clean(trigger.textContent)) !== currentText)
      return { ok: false, reason: 'Field changed while opening the menu' };
    const controlled = controlsId
      ? (controlsId
          .split(/\s+/)
          .map((id) => root.getElementById(id))
          .filter(Boolean) as Element[])
      : [];
    const optionPool = controlled.length
      ? controlled.flatMap((c) => Array.from(c.querySelectorAll('[role="option"], li')))
      : Array.from((popup() || trigger).querySelectorAll('[role="option"]'));
    const matches = optionPool.filter(o => !o.closest(unsafe) && !o.querySelector(unsafe) &&
      !!o.getClientRects().length && clean(ariaOptionText(o)).toLowerCase() === clean(matchedOption || value).toLowerCase());
    const match = matches.length === 1 ? matches[0] : undefined;
    if (!match) {
      if (trigger instanceof HTMLInputElement) {
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      return { ok: false, reason: 'Matching option not found — select manually' };
    }
    dispatchClick(match);
    await wait(90);
    const afterText = norm(trigger instanceof HTMLInputElement ? trigger.value : clean(trigger.textContent));
    const ok = match.getAttribute('aria-selected') === 'true' || afterText.includes(targetText);
    return { ok, reason: ok ? undefined : 'Option selection did not persist' };
  }

  if (adapter === 'contenteditable' && first instanceof HTMLElement && first.isContentEditable) {
    if (clean(first.textContent).length > 0) {
      return { ok: false, reason: 'Already filled' };
    }
    first.focus();
    first.textContent = value;
    first.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
    first.dispatchEvent(new Event('change', { bubbles: true }));
    first.dispatchEvent(new Event('blur', { bubbles: true }));
    await wait(60);
    const ok = clean(first.textContent) === clean(value);
    return { ok, reason: ok ? undefined : 'Page did not accept text entry' };
  }

  return { ok: false, reason: 'Unsupported widget adapter' };
}
