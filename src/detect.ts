import { classifyField, summarizeScan, type FormScanResult, type RawFieldDescriptor } from './fields';
import type { FillPayloadItem, FillResultItem } from './match';
import { detectPortal, extractJobContext, type PortalId } from './portals';
import {
  applyWidgetFill,
  discoverWidgets,
  hasVisibleUploadWrapper,
  isInternalWidgetControl,
  querySelectorAllDeep,
  resolveWrapperLabel,
  type WidgetAdapter
} from './widgets';

const identities=new WeakMap<Element,string>();let nextIdentity=0;const epoch=crypto.randomUUID();
function identity(el:Element){let key=identities.get(el);if(!key){key=epoch+':'+nextIdentity++;identities.set(el,key);}return key;}
const elementRegistry = new Map<string, Element[]>();
const widgetAdapterRegistry = new Map<string, WidgetAdapter>();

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
  doc: Document,
  portal: PortalId = 'generic'
): { label: string; source: RawFieldDescriptor['labelSource'] } {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map(id => cleanLabel(doc.getElementById(id)?.textContent))
      .filter(Boolean);
    if (parts.length) return { label: parts.join(' '), source: 'aria-labelledby' };
  }

  const ariaLabel = cleanLabel(el.getAttribute('aria-label'));
  if (ariaLabel) return { label: ariaLabel, source: 'aria-label' };

  const id = el.getAttribute('id');
  if (id) {
    const explicit = doc.querySelector(`label[for="${CSS.escape(id)}"]`);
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
    clone.querySelectorAll('input, textarea, select, [role="combobox"], [role="listbox"]').forEach(child => child.remove());
    const text = cleanLabel(clone.textContent);
    if (text) return { label: text, source: 'wrapping-label' };
  }

  const fieldset = el.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  if (legend) {
    const text = cleanLabel(legend.textContent);
    if (text) return { label: text, source: 'legend' };
  }

  const wrapped = resolveWrapperLabel(el, doc, portal);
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
    const skillChip = el.closest('rec-skills-component, skills-tag')?.querySelector('.skill-chip, .skillset-tag-item, lyte-chip');
    return el.value.trim().length > 0 || !!(skillChip && skillChip.textContent?.trim());
  }
  if (el instanceof HTMLTextAreaElement) return el.value.trim().length > 0;
  if (el instanceof HTMLSelectElement) {
    if (el.multiple) {
      return Array.from(el.selectedOptions).some(o => o.value.trim().length > 0 && !o.disabled);
    }
    const selected = el.selectedOptions[0];
    return !!selected && selected.value.trim().length > 0 && !selected.disabled && !/^(select|choose|please select)(\b|$)/i.test(selected.textContent?.trim()||'');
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

export function scanDocument(doc: Document): FormScanResult {
  const start = performance.now();
  const win = doc.defaultView || window;
  const portalInfo = detectPortal(doc);
  const forms = querySelectorAllDeep(doc, 'form');
  const { widgets, claimedElements } = discoverWidgets(
    doc,
    win,
    portalInfo.id,
    forms,
    isVisible,
    (el, d) => labelFromElement(el, d, portalInfo.id)
  );
  const selectors = 'input, textarea, select, [role="combobox"], [role="listbox"], [role="textbox"], [contenteditable="true"]';
  const elements = querySelectorAllDeep(doc, selectors);
  const rawFields: RawFieldDescriptor[] = [];
  const radioGroups = new Map<string, { inputs: HTMLInputElement[]; formIndex: number }>();
  elementRegistry.clear();

  for (const el of elements) {
    if (claimedElements.has(el) || isInternalWidgetControl(el)) continue;
    if (el instanceof HTMLInputElement && el.disabled) continue;
    if (el instanceof HTMLTextAreaElement && el.disabled) continue;
    if (el instanceof HTMLSelectElement && el.disabled) continue;

    const tag = el.tagName.toLowerCase();
    const type = el instanceof HTMLInputElement ? (el.type || 'text').toLowerCase() : tag;
    const role = el.getAttribute('role') || undefined;
    let widgetAdapter: WidgetAdapter | undefined;
    if (el instanceof HTMLInputElement && el.closest('lyte-autocomplete')) {
      widgetAdapter = 'zoho-autocomplete';
    } else if (el instanceof HTMLInputElement && el.closest('rec-skills-component, skills-tag')) {
      widgetAdapter = 'zoho-skills';
    }
    const isCustomWidget =
      !widgetAdapter &&
      tag !== 'select' &&
      ((!!role && ['combobox', 'listbox', 'textbox'].includes(role)) || el.getAttribute('contenteditable') === 'true');

    if (type !== 'hidden' && !isVisible(el, win)) continue;

    const form = el.closest('form');
    const formIndex = form ? forms.indexOf(form) : -1;

    if (el instanceof HTMLInputElement && type === 'radio' && el.name) {
      const groupKey = `${formIndex}:${el.name}`;
      const existing = radioGroups.get(groupKey);
      if (existing) {
        existing.inputs.push(el);
      } else {
        radioGroups.set(groupKey, { inputs: [el], formIndex });
      }
      continue;
    }

    const { label, source } = labelFromElement(el, doc, portalInfo.id);
    const options =
      el instanceof HTMLSelectElement
        ? Array.from(el.options).filter(o=>!o.disabled).map(o => cleanLabel(o.textContent || o.value)).filter(Boolean)
        : undefined;
    const zohoMandatory = !!el.closest('.mandatoryField') || !!el.closest('.crc-form-row')?.querySelector('.crc-form-mandatory');

    const key = identity(el);
    elementRegistry.set(key, [el]);
    if (widgetAdapter) widgetAdapterRegistry.set(key, widgetAdapter);
    else widgetAdapterRegistry.delete(key);
    rawFields.push({
      key,
      tag,
      type,
      role,
      label,
      labelSource: source,
      name: el.getAttribute('name') || '',
      id: el.id || '',
      autocomplete: el.getAttribute('autocomplete') || '',
      placeholder: el.getAttribute('placeholder') || '',
      required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true' || zohoMandatory,
      accept: el instanceof HTMLInputElement && type === 'file' ? el.accept || undefined : undefined,
      maxLength:
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.maxLength > 0
          ? el.maxLength
          : undefined,
      options,
      existingValue: false,
      isCustomWidget,
      widgetAdapter,
      formIndex
    });
  }

  for (const [, group] of radioGroups) {
    const first = group.inputs[0];
    const fieldset = first.closest('fieldset');
    const legend = cleanLabel(fieldset?.querySelector('legend')?.textContent);
    const options = group.inputs.map(inp => labelFromElement(inp, doc, portalInfo.id).label).filter(Boolean);
    const key = identity(first);
    elementRegistry.set(key, group.inputs);
    widgetAdapterRegistry.delete(key);
    rawFields.push({
      key,
      tag: 'input',
      type: 'radio',
      label: legend || first.name.replace(/[_-]+/g, ' '),
      labelSource: legend ? 'legend' : 'attribute',
      name: first.name,
      id: first.id || '',
      autocomplete: '',
      placeholder: '',
      required: group.inputs.some(inp => inp.required),
      options,
      existingValue: group.inputs.some(inp => inp.checked),
      isCustomWidget: false,
      formIndex: group.formIndex
    });
  }

  for (const w of widgets) {
    const key = identity(w.element);
    elementRegistry.set(key, w.targets);
    if (w.adapter) widgetAdapterRegistry.set(key, w.adapter);
    else widgetAdapterRegistry.delete(key);
    rawFields.push({
      key,
      tag: w.tag,
      type: w.type,
      role: w.role,
      label: w.label,
      labelSource: w.labelSource,
      name: w.name,
      id: w.id,
      autocomplete: '',
      placeholder: '',
      required: w.required,
      options: w.options,
      currentValue: w.currentValue,
      existingValue: w.existingValue,
      isCustomWidget: !!w.isCustomWidget,
      widgetAdapter: w.adapter,
      formIndex: w.formIndex
    });
  }

  const pageTextHints = [
    doc.title,
    ...Array.from(doc.querySelectorAll('h1, h2, [role="heading"][aria-level="1"]')).slice(0, 6).map(h => cleanLabel(h.textContent)),
    ...Array.from(doc.querySelectorAll('button[type="submit"], input[type="submit"], [role="button"]')).slice(0, 8).map(b => cleanLabel(b.getAttribute('value') || b.textContent))
  ].filter(Boolean).join(' ');

  const groupHintFor = (formIdx: number) => {
    const form = formIdx >= 0 ? forms[formIdx] : undefined;
    const formMeta = form ? [form.id, form.getAttribute('name'), form.getAttribute('action')].filter(Boolean).join(' ') : '';
    return [formMeta, pageTextHints].filter(Boolean).join(' ');
  };

  const classified = rawFields.map(classifyField);
  const relevant = new Set(
    classified
      .filter(f =>
        summarizeScan(
          classified.filter(g => g.formIndex === f.formIndex),
          1,
          { portalId: portalInfo.id, formHint: groupHintFor(f.formIndex) }
        ).isApplicationForm
      )
      .map(f => f.formIndex)
  );
  const fields = classified.filter(f => relevant.has(f.formIndex));
  for (const field of fields) if (field.status !== 'ignored') {
    const el = elementRegistry.get(field.key)?.[0];
    if (el) field.existingValue = hasExistingValue(el);
  }
  for (const [key] of elementRegistry) {
    if (!fields.some(f => f.key === key && f.status !== 'ignored')) {
      elementRegistry.delete(key);
      widgetAdapterRegistry.delete(key);
    }
  }
  const summary = summarizeScan(fields, forms.length, {
    portalId: portalInfo.id,
    formHint: fields.length ? groupHintFor(fields[0].formIndex) : pageTextHints
  });
  // Values are transient and collected only after classification on application forms.
  if (summary.isApplicationForm) for (const field of fields) {
    if (field.status === 'ignored' || field.status === 'unsupported' || field.status === 'ambiguous' || field.type === 'file') continue;
    if (field.widgetAdapter && !['zoho-autocomplete', 'zoho-skills'].includes(field.widgetAdapter)) continue;
    const els = elementRegistry.get(field.key) || [];
    const el = els[0];
    if (!el || el.closest('form')?.querySelector('input[type="password"]')) continue;
    if (el instanceof HTMLInputElement) {
      if (el.type === 'radio') {
        const checked = els.find(e => e instanceof HTMLInputElement && e.checked) as HTMLInputElement | undefined;
        field.currentValue = checked ? labelFromElement(checked, doc, portalInfo.id).label : '';
      } else if (el.type === 'checkbox') field.currentValue = el.checked ? 'true' : 'false';
      else field.currentValue = el.value;
    }
    else if (el instanceof HTMLTextAreaElement) field.currentValue = el.value;
    else if (el instanceof HTMLSelectElement) field.currentValue = hasExistingValue(el) ? el.selectedOptions[0]?.textContent?.trim() || el.value : '';
  }
  return {
    application: applicationContext(doc),
    job: extractJobContext(doc, summary.isApplicationForm),
    url: doc.location?.href || '',
    title: doc.title || '',
    scannedAt: new Date().toISOString(),
    latencyMs: Number((performance.now() - start).toFixed(2)),
    formCount: forms.length,
    summary,
    fields
  };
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

function decodeBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function applyFill(
  doc: Document,
  items: FillPayloadItem[],
  externalLocators?: Map<string, Element[]>,
  externalAdapters?: Map<string, WidgetAdapter>
): Promise<FillResultItem[]> {
  // Always ensure element registry reflects current DOM when no external universal locators are supplied.
  if (!externalLocators) scanDocument(doc);
  const resolveEls = (key: string) => externalLocators?.get(key) || elementRegistry.get(key);
  const resolveAdapter = (key: string, explicit?: WidgetAdapter) =>
    explicit || externalAdapters?.get(key) || widgetAdapterRegistry.get(key);
  const results: FillResultItem[] = [];

  for (const item of items) {
    const els = resolveEls(item.key);
    if (!els?.length) {
      results.push({ key: item.key, ok: false, reason: 'Field no longer on page' });
      continue;
    }

    const first = els[0];
    const adapter = resolveAdapter(item.key, item.widgetAdapter);
    const select2Visual = adapter === 'select2' ? els.find(e => e.classList?.contains('select2-container')) : undefined;
    const visCheckTarget = select2Visual || first;
    if (!first.isConnected || !isVisible(visCheckTarget, doc.defaultView || window) || first.matches(':disabled,[readonly],[aria-disabled="true"]')) {
      results.push({ key: item.key, ok: false, reason: 'Field changed, hidden or read-only — rescan' });
      continue;
    }
    const portal = detectPortal(doc).id;
    const live = classifyField({
      key: item.key,
      tag: first.tagName.toLowerCase(),
      type: (first as HTMLInputElement).type || first.tagName.toLowerCase(),
      label: labelFromElement(first, doc, portal).label,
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
    if (live.status === 'ignored') { results.push({ key: item.key, ok: false, reason: 'Excluded sensitive field' }); continue; }
    if (live.canonical === 'consent') { results.push({ key: item.key, ok: false, reason: 'Review and accept directly on the website' }); continue; }
    if (hasExistingValue(first) && !(adapter === 'select2' && first instanceof HTMLSelectElement && first.multiple)) { results.push({ key: item.key, ok: false, reason: 'Already filled' }); continue; }
    // Defense-in-depth: never fill password or hidden inputs, and never overwrite existing values.
    if (first instanceof HTMLInputElement && (first.type === 'password' || first.type === 'hidden')) {
      results.push({ key: item.key, ok: false, reason: 'Excluded sensitive field' });
      continue;
    }

    try {
      if (adapter) {
        const widgetResult = await applyWidgetFill(doc, adapter, els, item.value, item.matchedOption, setNativeValue);
        results.push({ key: item.key, ok: widgetResult.ok, reason: widgetResult.reason });
        continue;
      }
      if (first instanceof HTMLInputElement && first.type === 'radio') {
        if (els.some(el => el instanceof HTMLInputElement && el.checked)) {
          results.push({ key: item.key, ok: false, reason: 'Already filled' });
          continue;
        }
        const targetText = (item.matchedOption || item.value).toLowerCase().trim();
        const radio = els.find(el => {
          if (!(el instanceof HTMLInputElement)) return false;
          const lbl = labelFromElement(el, doc).label.toLowerCase().trim();
          return lbl === targetText || el.value.toLowerCase().trim() === targetText;
        }) as HTMLInputElement | undefined;
        if (!radio) {
          results.push({ key: item.key, ok: false, reason: 'Matching option not found' });
          continue;
        }
        radio.click();
        radio.dispatchEvent(new Event('change', { bubbles: true }));
        results.push({ key: item.key, ok: radio.checked, reason: radio.checked ? undefined : 'Selection was rejected' });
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
        if (!item.file) {
          results.push({ key: item.key, ok: false, reason: 'No resume file saved yet' });
          continue;
        }
        if (first.files && first.files.length > 0) {
          results.push({ key: item.key, ok: false, reason: 'Already uploaded' });
          continue;
        }
        const bytes = decodeBase64(item.file.base64);
        const file = new File([bytes], item.file.name, { type: item.file.mimeType || 'application/octet-stream' });
        const dt = new DataTransfer();
        dt.items.add(file);
        first.files = dt.files;
        first.dispatchEvent(new Event('change', { bubbles: true }));
        const ok = !!first.files && first.files.length > 0;
        results.push({ key: item.key, ok, reason: ok ? undefined : 'Upload manually' });
        continue;
      }

      if (first instanceof HTMLSelectElement) {
        if (first.multiple) {
          const wanted = new Set(item.value.split(/[,;\n]+/).map(s => s.trim().toLowerCase()).filter(Boolean));
          let added = false;
          for (const o of Array.from(first.options)) {
            if (o.disabled || !o.value.trim()) continue;
            if (wanted.has(o.textContent?.trim().toLowerCase() || '') || wanted.has(o.value.trim().toLowerCase())) {
              if (!o.selected) {
                o.selected = true;
                added = true;
              }
            }
          }
          if (added) {
            first.dispatchEvent(new Event('input', { bubbles: true }));
            first.dispatchEvent(new Event('change', { bubbles: true }));
          }
          const ok = Array.from(first.selectedOptions).some(o => wanted.has(o.textContent?.trim().toLowerCase() || '') || wanted.has(o.value.trim().toLowerCase()));
          results.push({ key: item.key, ok, reason: ok ? undefined : 'Matching options not found' });
          continue;
        }
        if (hasExistingValue(first)) {
          results.push({ key: item.key, ok: false, reason: 'Already filled' });
          continue;
        }
        const targetText = (item.matchedOption || item.value).toLowerCase().trim();
        const option = Array.from(first.options).find(
          o => !o.disabled && (o.textContent?.trim().toLowerCase() === targetText || o.value.trim().toLowerCase() === targetText)
        );
        if (!option) {
          results.push({ key: item.key, ok: false, reason: 'Matching option not found' });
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
        if (first.value.trim().length > 0) {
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

  await new Promise(resolve=>setTimeout(resolve,150));
  for(const result of results){if(!result.ok)continue;const item=items.find(i=>i.key===result.key)!;const adapter=resolveAdapter(item.key,item.widgetAdapter);const els=resolveEls(result.key);const el=els?.[0];let accepted=!!el?.isConnected;
    if(adapter){accepted&&=hasExistingValue(el!);}
    else if(el instanceof HTMLInputElement){if(el.type==='checkbox')accepted&&=el.checked===(item.value==='true');else if(el.type==='radio')accepted&&=!!els?.some(r=>r instanceof HTMLInputElement&&r.checked&&(labelFromElement(r,doc).label.toLowerCase()===(item.matchedOption||item.value).toLowerCase()||r.value===(item.matchedOption||item.value)));else if(el.type==='file')accepted&&=el.files?.[0]?.name===item.file?.name;else accepted&&=el.value===item.value&&el.validity.valid;}
    else if(el instanceof HTMLTextAreaElement)accepted&&=el.value===item.value&&el.validity.valid;
    else if(el instanceof HTMLSelectElement)accepted&&=el.multiple?Array.from(el.selectedOptions).some(o=>o.value.trim().length>0):el.selectedOptions[0]?.textContent?.trim().toLowerCase()===(item.matchedOption||item.value).toLowerCase();
    if(!accepted){result.ok=false;result.reason='Page rejected or replaced the value — review manually';}
  }
  return results;
}

export function focusSubmitButton(doc: Document): { ok: boolean; label?: string } {
  const win = doc.defaultView || window;
  const candidates = querySelectorAllDeep(
    doc,
    'form button[type="submit"], form input[type="submit"], form button:not([type]), [role="button"], lyte-button button[type="submit"]'
  ).filter(el => {
    if (!isVisible(el, win)) return false;
    if (el instanceof HTMLButtonElement && el.disabled) return false;
    if (el instanceof HTMLInputElement && el.disabled) return false;
    const text = cleanLabel(el instanceof HTMLInputElement ? el.value : el.textContent);
    if (/\b(?:captcha|clear|cancel|dismiss|close|previous|back)\b/i.test(text)) return false;
    if (el.getAttribute('type') === 'submit') return true;
    return /\b(?:submit|apply|preview completion|complete application|complete submission|finish|send application)\b/i.test(text);
  });
  const target = candidates[0] as HTMLElement | undefined;
  if (!target) return { ok: false };
  // Never click submit automatically; scroll and highlight so the candidate reviews and submits manually.
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const prevOutline = target.style.outline;
  const prevOffset = target.style.outlineOffset;
  target.style.outline = '3px solid #2563eb';
  target.style.outlineOffset = '3px';
  target.focus({ preventScroll: true });
  setTimeout(() => {
    target.style.outline = prevOutline;
    target.style.outlineOffset = prevOffset;
  }, 2600);
  const label = cleanLabel(target instanceof HTMLInputElement ? target.value : target.textContent) || 'Submit';
  return { ok: true, label };
}

export function focusedFieldKey(doc:Document){const el=doc.activeElement;return el?identity(el):undefined;}

export function applicationContext(doc:Document){
 const forms=Array.from(doc.querySelectorAll('form'));
 const headings=Array.from(doc.querySelectorAll('h1,[data-job-id],[data-application-id]')).map(el=>[el.getAttribute('data-job-id'),el.getAttribute('data-application-id'),el.textContent?.trim().slice(0,500)]);
 const identity=JSON.stringify([doc.location.href,doc.title,headings,forms.map(f=>[f.id,f.getAttribute('action')])]);
 return {identity,session:JSON.stringify([identity,forms.map(identityForForm)])};
}
function identityForForm(form:Element){return identity(form);}
