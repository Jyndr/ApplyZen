import type { FillPayloadItem, FillResultItem } from '../core/answers/answer-resolver';
import { classifyField, type RawFieldDescriptor } from '../core/questions/field-classifier';
import { attachDropzone, attachNativeFile, uploadHost, uploadReceipt } from './file-attachment';
import {
  applyWidgetFill,
  ariaOptionText,
  hasVisibleUploadWrapper,
  querySelectorAllDeep,
  resolveWrapperLabel,
  UPLOAD_TRIGGER_BUTTON_RE,
  type WidgetAdapter
} from './widget-adapters';

const identities = new WeakMap<Element, string>();
let nextIdentity = 0;
const epoch = crypto.randomUUID();
function identity(el: Element) {
  let key = identities.get(el);
  if (!key) {
    key = epoch + ':' + nextIdentity++;
    identities.set(el, key);
  }
  return key;
}
function isVisible(el: Element, win: Window): boolean {
  if (hasVisibleUploadWrapper(el, win)) return true;
  let node: Element | null = el;
  while (node) {
    if (node instanceof HTMLElement) {
      if (node.hidden) return false;
      if (
        node.getAttribute('aria-hidden') === 'true' &&
        node.matches('.w-slide, [role="tabpanel"], [aria-roledescription="slide"]')
      ) {
        return false;
      }
      const style = win.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    node = node.parentElement;
  }
  if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'hidden') return true; // Classified as ignored
  if (el instanceof HTMLButtonElement && el.disabled) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

function cleanLabel(text: string | null | undefined): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function labelFromElement(
  el: Element,
  doc: Document
): { label: string; source: RawFieldDescriptor['labelSource'] } {
  const root = el.getRootNode() as Document | ShadowRoot;
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => cleanLabel(root.getElementById(id)?.textContent))
      .filter(Boolean);
    if (parts.length) return { label: parts.join(' '), source: 'aria-labelledby' };
  }

  const ariaLabel = cleanLabel(el.getAttribute('aria-label'));
  if (ariaLabel) return { label: ariaLabel, source: 'aria-label' };

  const id = el.getAttribute('id');
  if (id) {
    const explicit = root.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (explicit) {
      const text = cleanLabel(explicit.textContent);
      if (
        text &&
        !(
          el instanceof HTMLInputElement &&
          el.type.toLowerCase() === 'file' &&
          /^(?:upload\s*file|choose\s*file|browse|select\s*file|attach\s*file)$/i.test(text)
        )
      ) {
        return { label: text, source: 'label-for' };
      }
    }
  }

  const wrapping = el.closest('label');
  if (wrapping) {
    const clone = wrapping.cloneNode(true) as HTMLElement;
    clone
      .querySelectorAll('input, textarea, select, [role="combobox"], [role="listbox"]')
      .forEach((child) => child.remove());
    const text = cleanLabel(clone.textContent);
    if (text) return { label: text, source: 'wrapping-label' };
  }

  const fieldset = el.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  if (legend) {
    const text = cleanLabel(legend.textContent);
    if (text) return { label: text, source: 'legend' };
  }

  const wrapped = resolveWrapperLabel(el, doc);
  if (wrapped) return wrapped;

  const placeholder = cleanLabel(el.getAttribute('placeholder'));
  if (placeholder) return { label: placeholder, source: 'placeholder' };

  const attr = cleanLabel(el.getAttribute('name') || el.getAttribute('id'));
  if (attr) return { label: attr.replace(/[_-]+/g, ' '), source: 'attribute' };

  return { label: '', source: 'none' };
}

function hasExistingValue(el: Element): boolean {
  if (el instanceof HTMLInputElement) {
    const type = el.type.toLowerCase();
    // Never read or expose password/hidden values.
    if (type === 'password' || type === 'hidden') return false;
    if (type === 'file') return !!el.files && el.files.length > 0;
    if (type === 'checkbox' || type === 'radio') return el.checked;
    const skillChip = el
      .closest('rec-skills-component, skills-tag')
      ?.querySelector('.skill-chip, .skillset-tag-item, lyte-chip');
    return el.value.trim().length > 0 || !!(skillChip && skillChip.textContent?.trim());
  }
  if (el instanceof HTMLTextAreaElement) return el.value.trim().length > 0;
  if (el instanceof HTMLSelectElement) {
    if (el.multiple) {
      return Array.from(el.selectedOptions).some((o) => o.value.trim().length > 0 && !o.disabled);
    }
    const selected = el.selectedOptions[0];
    return (
      !!selected &&
      selected.value.trim().length > 0 &&
      !selected.disabled &&
      !/^(select|choose|please select)(\b|$)/i.test(selected.textContent?.trim() || '')
    );
  }
  if (el.getAttribute('role') === 'checkbox') return el.getAttribute('aria-checked') === 'true';
  if (el.getAttribute('role') === 'radiogroup') return !!el.querySelector('[role="radio"][aria-checked="true"]');
  if (el.getAttribute('role') === 'listbox') {
    const sel = el.querySelector('[role="option"][aria-selected="true"]');
    const txt = cleanLabel(sel?.getAttribute('aria-label') || sel?.textContent);
    return !!txt && !/^(choose|select|select one\.{0,3})$/i.test(txt);
  }
  if (el.getAttribute('role') === 'combobox') {
    const txt = cleanLabel(el instanceof HTMLInputElement ? el.value : el.textContent);
    return !!txt && !/^(choose|select|select one\.{0,3}|select an? option|choose an? option)$/i.test(txt);
  }
  if (el instanceof HTMLElement && el.isContentEditable) {
    return cleanLabel(el.textContent).length > 0;
  }
  if (el.tagName.toLowerCase() === 'lyte-dropdown') {
    const txt = cleanLabel(el.querySelector('lyte-drop-button')?.textContent);
    return !!txt && !/^(-?none-?|loading|select|choose|select one\.{0,3}|month|year)$/i.test(txt);
  }
  return false;
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
}

export async function applyFill(
  doc: Document,
  items: FillPayloadItem[],
  externalLocators: Map<string, Element[]>,
  externalAdapters: Map<string, WidgetAdapter>,
  stillActive: () => boolean = () => true
): Promise<FillResultItem[]> {
  const resolveEls = (key: string) => externalLocators.get(key);
  const resolveAdapter = (key: string, explicit?: WidgetAdapter) => explicit || externalAdapters.get(key);
  const results: FillResultItem[] = [];

  // Earlier events within this batch can repurpose a later target. Check
  // its live label and input metadata before dispatching any value there.
  const signature = (el: Element) => JSON.stringify([el.id, el.getAttribute('type'),
    el.getAttribute('role'), el.getAttribute('name'), el.getAttribute('autocomplete'),
    labelFromElement(el, doc).label]);
  const bindings = new Map<Element, string>();
  const targetEls = new Set<Element>();
  for (const item of items) {
    for (const el of resolveEls(item.key) || []) {
      targetEls.add(el);
      bindings.set(el, signature(el));
    }
  }
  // Snapshot unrelated non-sensitive controls before filling to detect collateral mutations.
  const unrelatedSnapshot = new Map<Element, string>();
  for (const el of querySelectorAllDeep(
    doc,
    'input:not([type="password"]):not([type="hidden"]):not([type="file"]), textarea, select'
  )) {
    if (targetEls.has(el) || !isVisible(el, doc.defaultView || window)) continue;
    const snap =
      el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')
        ? String(el.checked)
        : (el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
    unrelatedSnapshot.set(el, snap);
  }

  for (const item of items) {
    const els = resolveEls(item.key);
    if (!els?.length) {
      results.push({ key: item.key, ok: false, reason: 'Field no longer on page' });
      continue;
    }

    const first = els[0];
    const adapter = resolveAdapter(item.key, item.widgetAdapter);
    const select2Visual =
      adapter === 'select2' ? els.find((e) => e.classList?.contains('select2-container')) : undefined;
    const visCheckTarget = select2Visual || first;
    if (
      !stillActive() || !first.isConnected ||
      els.some(el => bindings.get(el) !== signature(el)) ||
      !isVisible(visCheckTarget, doc.defaultView || window) ||
      first.matches(':disabled,[readonly],[aria-disabled="true"]')
    ) {
      results.push({ key: item.key, ok: false, reason: 'Field changed, hidden or read-only — rescan' });
      continue;
    }
    if (
      item.file &&
      (first.matches('[data-dropzone], .dropzone, [ondrop]') ||
        (first.matches('button, [role=button]') && UPLOAD_TRIGGER_BUTTON_RE.test(first.textContent || first.getAttribute('aria-label') || '')))
    ) {
      const host = uploadHost(first);
      if (uploadReceipt(host)) {
        results.push({
          key: item.key,
          ok: false,
          uploadStage: 'upload-completed',
          reason: 'An attachment is already present.'
        });
        continue;
      }
      if (first instanceof HTMLButtonElement && first.form && first.type !== 'button') {
        results.push({
          key: item.key,
          ok: false,
          uploadStage: 'manual-required',
          reason: 'This upload control also acts on the form. Attach the file manually.'
        });
        continue;
      }
      const linked = first.getAttribute('aria-controls')?.split(/\s+/).map(id => doc.getElementById(id)) || [];
      const inputs = new Set<HTMLInputElement>();
      for (const root of [host, ...linked]) {
        if (root instanceof HTMLInputElement && root.type === 'file') inputs.add(root);
        for (const input of root?.querySelectorAll<HTMLInputElement>('input[type=file]') || []) inputs.add(input);
      }
      const zone = first.closest('[data-dropzone], .dropzone, [ondrop]') || host?.querySelector('[data-dropzone], .dropzone, [ondrop]');
      if (!inputs.size && !zone && item.openUploadControl && first instanceof HTMLElement) {
        const previous = new Set(doc.querySelectorAll('[role=dialog], dialog[open]'));
        first.click();
        await new Promise(resolve => setTimeout(resolve, 200));
        const dialogs = [...doc.querySelectorAll('[role=dialog], dialog[open]')].filter(d => !previous.has(d));
        for (const root of [host, ...dialogs]) {
          for (const input of root?.querySelectorAll<HTMLInputElement>('input[type=file]') || []) inputs.add(input);
        }
      }
      if (inputs.size === 1) results.push({ key: item.key, ...(await attachNativeFile([...inputs][0], item)) });
      else if (!inputs.size && zone) results.push({ key: item.key, ...(await attachDropzone(zone, item, host)) });
      else results.push({ key: item.key, ok: false, uploadStage: 'manual-required',
        reason: inputs.size ? 'Multiple file inputs match. Choose the resume on the website.'
          : item.openUploadControl ? 'Use the website picker to select the downloaded resume.'
          : 'No associated file input or drop area was found. Open the website upload control.' });
      continue;
    }
    const live = classifyField({
      key: item.key,
      tag: first.tagName.toLowerCase(),
      type: adapter === 'generic-combobox' && first.matches('button[type=button][role=combobox]') ?
        'select' : (first as HTMLInputElement).type || first.tagName.toLowerCase(),
      label: labelFromElement(first, doc).label,
      labelSource: 'attribute',
      name: first.getAttribute('name') || '',
      id: first.id,
      autocomplete: first.getAttribute('autocomplete') || '',
      placeholder: first.getAttribute('placeholder') || '',
      required: false,
      existingValue: false,
      isCustomWidget: false,
      widgetAdapter: adapter,
      formIndex: 0
    });
    if (live.status === 'ignored') {
      results.push({ key: item.key, ok: false, reason: 'Excluded sensitive field' });
      continue;
    }
    if (live.canonical === 'consent') {
      results.push({ key: item.key, ok: false, reason: 'Review and accept directly on the website' });
      continue;
    }
    const isCheckboxGroup =
      first instanceof HTMLInputElement &&
      first.type === 'checkbox' &&
      els.filter((e) => e instanceof HTMLInputElement && e.type === 'checkbox').length > 1;
    if (
      !item.allowOverwrite &&
      adapter === 'aria-checkbox-group' &&
      els.some((el) => el.getAttribute('aria-checked') === 'true')
    ) {
      results.push({ key: item.key, ok: false, reason: 'Selections already present' });
      continue;
    }
    if (
      !item.allowOverwrite &&
      !isCheckboxGroup &&
      hasExistingValue(first) &&
      !(adapter === 'select2' && first instanceof HTMLSelectElement && first.multiple)
    ) {
      results.push({ key: item.key, ok: false, reason: 'Already filled' });
      continue;
    }
    // Defense-in-depth: never fill password or hidden inputs, and never overwrite existing values.
    if (first instanceof HTMLInputElement && (first.type === 'password' || first.type === 'hidden')) {
      results.push({ key: item.key, ok: false, reason: 'Excluded sensitive field' });
      continue;
    }

    try {
      if (adapter) {
        const widgetResult = await applyWidgetFill(
          doc,
          adapter,
          els,
          item.value,
          item.matchedOption,
          setNativeValue
        );
        results.push({ key: item.key, ok: widgetResult.ok, reason: widgetResult.reason });
        continue;
      }
      if (first instanceof HTMLInputElement && first.type === 'radio') {
        const radios = els.filter(
          (e): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === 'radio'
        );
        if (!item.allowOverwrite && radios.some((el) => el.checked)) {
          results.push({ key: item.key, ok: false, reason: 'Already filled' });
          continue;
        }
        if (item.allowOverwrite && !item.value.trim() && !item.matchedOption) {
          let changed = false;
          for (const r of radios) {
            if (r.checked) {
              r.checked = false;
              r.dispatchEvent(new Event('change', { bubbles: true }));
              changed = true;
            }
          }
          if (changed) {
            radios[0]?.dispatchEvent(new Event('input', { bubbles: true }));
          }
          const cleared = radios.every((r) => !r.checked);
          results.push({ key: item.key, ok: cleared, reason: cleared ? undefined : 'Selection was rejected' });
          continue;
        }
        const targetText = (item.matchedOption || item.value).toLowerCase().trim();
        const matches = radios.filter((el) => {
          const lbl = labelFromElement(el, doc).label.toLowerCase().trim();
          return lbl === targetText || el.value.toLowerCase().trim() === targetText;
        });
        const radio = matches.length === 1 && matches[0];
        if (!radio || radio.matches(':disabled,[aria-disabled=true]')) {
          results.push({ key: item.key, ok: false, reason: 'Matching option not found' });
          continue;
        }
        radio.click();
        radio.dispatchEvent(new Event('change', { bubbles: true }));
        if (item.otherText) {
          const aux = els.find(
            (e): e is HTMLInputElement | HTMLTextAreaElement =>
              (e instanceof HTMLInputElement && (e.type === 'text' || e.type === 'search')) ||
              e instanceof HTMLTextAreaElement
          );
          if (aux && (item.allowOverwrite || !aux.value.trim()) && isVisible(aux, doc.defaultView || window)) {
            setNativeValue(aux, item.otherText);
          }
        }
        results.push({
          key: item.key,
          ok: radio.checked,
          reason: radio.checked ? undefined : 'Selection was rejected'
        });
        continue;
      }

      if (isCheckboxGroup) {
        const boxes = els.filter(
          (e): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === 'checkbox'
        );
        if (!item.allowOverwrite && boxes.some((b) => b.checked)) {
          results.push({ key: item.key, ok: false, reason: 'Already filled' });
          continue;
        }
        const wanted = new Set(
          item.value
            .split(/[,;\n]+/)
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)
        );
        if ([...wanted].some(w => boxes.filter(b => !b.disabled &&
            (labelFromElement(b, doc).label.toLowerCase().trim() === w || b.value.trim().toLowerCase() === w)).length !== 1)) {
          results.push({ key: item.key, ok: false, reason: 'Missing or ambiguous checkbox option' });
          continue;
        }
        let anyMatched = wanted.size === 0 && !!item.allowOverwrite;
        for (const box of boxes) {
          const lbl = labelFromElement(box, doc).label.toLowerCase().trim();
          const val = box.value.toLowerCase().trim();
          const shouldCheck = wanted.has(lbl) || wanted.has(val);
          if (shouldCheck) anyMatched = true;
          if (item.allowOverwrite) {
            if (box.checked !== shouldCheck) {
              box.click();
              box.dispatchEvent(new Event('change', { bubbles: true }));
            }
          } else if (shouldCheck && !box.checked) {
            box.click();
            box.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
        if (!anyMatched) {
          results.push({ key: item.key, ok: false, reason: 'Matching options not found' });
          continue;
        }
        const matchedAll = [...wanted].every((w) =>
          boxes.some(
            (b) =>
              b.checked &&
              (labelFromElement(b, doc).label.toLowerCase().trim() === w || b.value.toLowerCase().trim() === w)
          )
        );
        results.push({ key: item.key, ok: matchedAll, reason: matchedAll ? undefined : 'Selection was rejected' });
        continue;
      }

      if (first instanceof HTMLInputElement && first.type === 'checkbox') {
        const desired = item.value === 'true';
        if (first.checked !== desired) {
          first.click();
          first.dispatchEvent(new Event('change', { bubbles: true }));
        }
        results.push({ key: item.key, ok: first.checked === desired });
        continue;
      }

      if (first instanceof HTMLInputElement && first.type === 'file') {
        results.push({ key: item.key, ...(await attachNativeFile(first, item)) });
        continue;
      }
      if (first instanceof HTMLSelectElement) {
        if (first.multiple) {
          const wanted = new Set(
            item.value
              .split(/[,;\n]+/)
              .map((s) => s.trim().toLowerCase())
              .filter(Boolean)
          );
          const available = Array.from(first.options).filter(o => !o.matches(':disabled') && o.value.trim());
          if ([...wanted].some(w => available.filter(o =>
            o.textContent?.trim().toLowerCase() === w || o.value.trim().toLowerCase() === w).length !== 1)) {
            results.push({ key: item.key, ok: false, reason: 'Missing or ambiguous select option' });
            continue;
          }
          let added = false;
          for (const o of available) {
            if (o.disabled || !o.value.trim()) continue;
            const hit =
              wanted.has(o.textContent?.trim().toLowerCase() || '') || wanted.has(o.value.trim().toLowerCase());
            if (item.allowOverwrite ? o.selected !== hit : hit && !o.selected) {
              o.selected = item.allowOverwrite ? hit : true;
              added = true;
            }
          }
          if (added) {
            first.dispatchEvent(new Event('input', { bubbles: true }));
            first.dispatchEvent(new Event('change', { bubbles: true }));
          }
          const ok =
            wanted.size === 0
              ? !!item.allowOverwrite
              : Array.from(first.selectedOptions).some(
                  (o) =>
                    wanted.has(o.textContent?.trim().toLowerCase() || '') ||
                    wanted.has(o.value.trim().toLowerCase())
                );
          results.push({ key: item.key, ok, reason: ok ? undefined : 'Matching options not found' });
          continue;
        }
        if (!item.allowOverwrite && hasExistingValue(first)) {
          results.push({ key: item.key, ok: false, reason: 'Already filled' });
          continue;
        }
        if (item.allowOverwrite && !item.value.trim()) {
          first.value = '';
          first.dispatchEvent(new Event('input', { bubbles: true }));
          first.dispatchEvent(new Event('change', { bubbles: true }));
          results.push({ key: item.key, ok: first.value === '' });
          continue;
        }
        const targetText = (item.matchedOption || item.value).toLowerCase().trim();
        const options = Array.from(first.options).filter(
          (o) =>
            !o.matches(':disabled') &&
            (o.textContent?.trim().toLowerCase() === targetText || o.value.trim().toLowerCase() === targetText)
        );
        const option = options.length === 1 && options[0];
        if (!option || Array.from(first.options).filter(o => o.value === option.value).length !== 1) {
          results.push({ key: item.key, ok: false, reason: 'Matching option missing or ambiguous' });
          continue;
        }
        first.value = option.value;
        first.dispatchEvent(new Event('input', { bubbles: true }));
        first.dispatchEvent(new Event('change', { bubbles: true }));
        const ok = first.value === option.value;
        results.push({ key: item.key, ok, reason: ok ? undefined : 'Selection was rejected' });
        continue;
      }

      if (first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement) {
        if (!item.allowOverwrite && first.value.trim().length > 0) {
          results.push({ key: item.key, ok: false, reason: 'Already filled' });
          continue;
        }
        setNativeValue(first, item.value);
        const ok = first.value === item.value;
        results.push({ key: item.key, ok, reason: ok ? undefined : 'Page did not accept this value' });
        continue;
      }

      results.push({ key: item.key, ok: false, reason: 'Fill manually on page' });
    } catch {
      results.push({ key: item.key, ok: false, reason: 'Could not fill this field' });
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 150));
  let unrelatedUnchanged = true;
  for (const [el, prev] of unrelatedSnapshot) {
    if (!el.isConnected) continue;
    const cur =
      el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')
        ? String(el.checked)
        : (el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
    if (cur !== prev) {
      unrelatedUnchanged = false;
      break;
    }
  }
  for (const result of results) {
    const item = items.find((i) => i.key === result.key)!;
    const adapter = resolveAdapter(item.key, item.widgetAdapter);
    const els = resolveEls(result.key);
    const el = els?.[0];
    const targetMatched = !!el?.isConnected && stillActive() &&
      (adapter || item.file ? true : bindings.get(el) === signature(el));
    if (!result.ok) {
      result.verification = {
        targetMatched,
        valueApplied: false,
        constraintsSatisfied: false,
        acceptedByPage: false,
        unrelatedUnchanged
      };
      continue;
    }
    let accepted = targetMatched;
    let valueApplied = targetMatched;
    let constraintsSatisfied = true;
    if (adapter === 'aria-radiogroup' || adapter === 'aria-checkbox-group') {
      const selected = els?.filter((e) => e.getAttribute('aria-checked') === 'true').map(ariaOptionText) || [];
      const wanted =
        adapter === 'aria-radiogroup'
          ? [item.matchedOption || item.value]
          : item.value.split(/[,;\n]+/).map((x) => x.trim());
      valueApplied = selected.length === wanted.length && wanted.every((v) => selected.includes(v));
      accepted &&= valueApplied;
    } else if (adapter) {
      const wanted = cleanLabel(item.matchedOption || item.value).toLowerCase();
      if (!targetMatched) valueApplied = false;
      else if (adapter === 'aria-listbox') {
        valueApplied = Array.from(el!.querySelectorAll('[role="option"][aria-selected=true]'))
          .some(option => cleanLabel(ariaOptionText(option)).toLowerCase() === wanted);
      } else if (adapter === 'generic-combobox' || adapter === 'contenteditable') {
        const value = el instanceof HTMLInputElement ? el.value : el!.textContent;
        valueApplied = cleanLabel(value).toLowerCase() === wanted;
      } else if (adapter === 'aria-checkbox') {
        valueApplied = el!.getAttribute('aria-checked') === item.value;
      } else valueApplied = hasExistingValue(el!);
      accepted &&= valueApplied;
    } else if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox') {
        const boxes = els?.filter(
          (e): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === 'checkbox'
        ) || [el];
        if (boxes.length > 1) {
          const wanted = new Set(
            item.value
              .split(/[,;\n]+/)
              .map((s) => s.trim().toLowerCase())
              .filter(Boolean)
          );
          valueApplied = [...wanted].every((w) =>
            boxes.some(
              (b) =>
                b.checked &&
                (labelFromElement(b, doc).label.toLowerCase().trim() === w || b.value.toLowerCase().trim() === w)
            )
          );
          if (item.allowOverwrite) {
            valueApplied =
              valueApplied &&
              boxes.every((b) => {
                const lbl = labelFromElement(b, doc).label.toLowerCase().trim();
                const val = b.value.toLowerCase().trim();
                return b.checked === (wanted.has(lbl) || wanted.has(val));
              });
          }
          accepted &&= valueApplied;
        } else {
          valueApplied = el.checked === (item.value === 'true');
          accepted &&= valueApplied;
        }
      } else if (el.type === 'radio') {
        const t = (item.matchedOption || item.value).toLowerCase().trim();
        valueApplied =
          item.allowOverwrite && !t
            ? !!els?.every((r) => !(r instanceof HTMLInputElement) || !r.checked)
            : !!els?.some(
                (r) =>
                  r instanceof HTMLInputElement &&
                  r.checked &&
                  (labelFromElement(r, doc).label.toLowerCase().trim() === t ||
                    r.value.toLowerCase().trim() === t)
              );
        accepted &&= valueApplied;
      } else if (el.type === 'file') {
        valueApplied = el.files?.[0]?.name === item.file?.name || !!uploadReceipt(uploadHost(el), item.file?.name);
        accepted &&= valueApplied;
      } else {
        valueApplied = el.value === item.value;
        constraintsSatisfied = el.validity.valid;
        accepted &&= valueApplied && constraintsSatisfied;
      }
    } else if (item.file && el) {
      const host = uploadHost(el);
      valueApplied = !!(
        host?.querySelector<HTMLInputElement>('input[type="file"]')?.files?.[0] ||
        uploadReceipt(host, item.file.name)
      );
      accepted &&= valueApplied;
    } else if (el instanceof HTMLTextAreaElement) {
      valueApplied = el.value === item.value;
      constraintsSatisfied = el.validity.valid;
      accepted &&= valueApplied && constraintsSatisfied;
    } else if (el instanceof HTMLSelectElement) {
      const t = (item.matchedOption || item.value).toLowerCase().trim();
      if (el.multiple) {
        const wanted = new Set(
          item.value
            .split(/[,;\n]+/)
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)
        );
        const selected = Array.from(el.selectedOptions).filter((o) => o.value.trim().length > 0);
        valueApplied = wanted.size ? [...wanted].every(w => selected.some(
          o => o.textContent?.trim().toLowerCase() === w || o.value.trim().toLowerCase() === w
        )) : selected.length === 0;
        constraintsSatisfied = el.validity.valid;
        accepted &&= valueApplied && constraintsSatisfied;
      } else {
        const sel = el.selectedOptions[0];
        valueApplied =
          !!sel && (sel.textContent?.trim().toLowerCase() === t || sel.value.trim().toLowerCase() === t);
        constraintsSatisfied = el.validity.valid;
        accepted &&= valueApplied && constraintsSatisfied;
      }
    }
    result.verification = {
      targetMatched,
      valueApplied,
      constraintsSatisfied,
      acceptedByPage: accepted,
      unrelatedUnchanged
    };
    if (!accepted) {
      result.ok = false;
      result.reason = !constraintsSatisfied
        ? 'Value violates page validation constraints — review manually'
        : 'Page rejected or replaced the value — review manually';
    }
  }
  return results;
}

export function focusSubmitButton(doc: Document): { ok: boolean; label?: string } {
  const win = doc.defaultView || window;
  const candidates = querySelectorAllDeep(
    doc,
    'form button[type="submit"], form input[type="submit"], form button:not([type]), [role="button"], lyte-button button[type="submit"]'
  ).filter((el) => {
    if (!isVisible(el, win)) return false;
    if (el instanceof HTMLButtonElement && el.disabled) return false;
    if (el instanceof HTMLInputElement && el.disabled) return false;
    const text = cleanLabel(el instanceof HTMLInputElement ? el.value : el.textContent);
    if (/\b(?:captcha|clear|cancel|dismiss|close|previous|back)\b/i.test(text)) return false;
    if (el.getAttribute('type') === 'submit') return true;
    return /\b(?:submit|apply|preview completion|complete application|complete submission|finish|send application)\b/i.test(
      text
    );
  });
  const target = candidates[0] as HTMLElement | undefined;
  if (!target) return { ok: false };
  // Never click submit automatically; scroll and highlight so the candidate reviews and submits manually.
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const prevOutline = target.style.outline;
  const prevOffset = target.style.outlineOffset;
  target.style.outline = '3px solid #171717';
  target.style.outlineOffset = '3px';
  target.focus({ preventScroll: true });
  setTimeout(() => {
    target.style.outline = prevOutline;
    target.style.outlineOffset = prevOffset;
  }, 2600);
  const label = cleanLabel(target instanceof HTMLInputElement ? target.value : target.textContent) || 'Submit';
  return { ok: true, label };
}

export function applicationContext(doc: Document) {
  const forms = Array.from(doc.querySelectorAll('form'));
  const headings = Array.from(doc.querySelectorAll('h1,[data-job-id],[data-application-id]')).map((el) => [
    el.getAttribute('data-job-id'),
    el.getAttribute('data-application-id'),
    el.textContent?.trim().slice(0, 500)
  ]);
  const identity = JSON.stringify([
    doc.location.href,
    doc.title,
    headings,
    forms.map((f) => [f.id, f.getAttribute('action')])
  ]);
  return { identity, session: JSON.stringify([identity, forms.map(identityForForm)]) };
}
function identityForForm(form: Element) {
  return identity(form);
}
