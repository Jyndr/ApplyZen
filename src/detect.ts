import { classifyField, summarizeScan, type FormScanResult, type RawFieldDescriptor } from './fields';
import type { FillPayloadItem, FillResultItem } from './match';

const identities=new WeakMap<Element,string>();let nextIdentity=0;const epoch=crypto.randomUUID();
function identity(el:Element){let key=identities.get(el);if(!key){key=epoch+':'+nextIdentity++;identities.set(el,key);}return key;}
const elementRegistry = new Map<string, Element[]>();

function isVisible(el: Element, win: Window): boolean {
  let node: Element | null = el;
  while (node) {
    if (node instanceof HTMLElement) {
      if (node.hidden) return false;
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
      if (text) return { label: text, source: 'label-for' };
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
    return el.value.trim().length > 0;
  }
  if (el instanceof HTMLTextAreaElement) return el.value.trim().length > 0;
  if (el instanceof HTMLSelectElement) {
    const selected = el.selectedOptions[0];
    return !!selected && selected.value.trim().length > 0 && !selected.disabled && !/^(select|choose|please select)(\b|$)/i.test(selected.textContent?.trim()||'');
  }
  return false;
}

export function scanDocument(doc: Document): FormScanResult {
  const start = performance.now();
  const win = doc.defaultView || window;
  const forms = Array.from(doc.querySelectorAll('form'));
  const selectors = 'input, textarea, select, [role="combobox"], [role="listbox"], [role="textbox"]';
  const elements = Array.from(doc.querySelectorAll(selectors));
  const rawFields: RawFieldDescriptor[] = [];
  const radioGroups = new Map<string, { inputs: HTMLInputElement[]; formIndex: number }>();
  elementRegistry.clear();

  let index = 0;
  for (const el of elements) {
    if (el instanceof HTMLInputElement && el.disabled) continue;
    if (el instanceof HTMLTextAreaElement && el.disabled) continue;
    if (el instanceof HTMLSelectElement && el.disabled) continue;

    const tag = el.tagName.toLowerCase();
    const type = el instanceof HTMLInputElement ? (el.type || 'text').toLowerCase() : tag;
    const role = el.getAttribute('role') || undefined;
    const isCustomWidget =
      tag !== 'select' &&
      !!role &&
      ['combobox', 'listbox', 'textbox'].includes(role);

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

    const { label, source } = labelFromElement(el, doc);
    const options =
      el instanceof HTMLSelectElement
        ? Array.from(el.options).filter(o=>!o.disabled).map(o => cleanLabel(o.textContent || o.value)).filter(Boolean)
        : undefined;

    const key = identity(el);
    elementRegistry.set(key, [el]);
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
      required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
      accept: el instanceof HTMLInputElement && type === 'file' ? el.accept || undefined : undefined,
      maxLength:
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.maxLength > 0
          ? el.maxLength
          : undefined,
      options,
      existingValue: hasExistingValue(el),
      isCustomWidget,
      formIndex
    });
  }

  for (const [, group] of radioGroups) {
    const first = group.inputs[0];
    const fieldset = first.closest('fieldset');
    const legend = cleanLabel(fieldset?.querySelector('legend')?.textContent);
    const options = group.inputs.map(inp => labelFromElement(inp, doc).label).filter(Boolean);
    const key = identity(first);
    elementRegistry.set(key, group.inputs);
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

  const fields = rawFields.map(classifyField);
  const summary=summarizeScan(fields,forms.length);
  // Values are transient and collected only after classification on application forms.
  if(summary.isApplicationForm)for(const field of fields){if(field.status==='ignored'||field.status==='unsupported'||field.status==='ambiguous'||field.type==='file')continue;
    const els=elementRegistry.get(field.key)||[];const el=els[0];if(!el||el.closest('form')?.querySelector('input[type="password"]'))continue;
    if(el instanceof HTMLInputElement){if(el.type==='radio'){const checked=els.find(e=>e instanceof HTMLInputElement&&e.checked) as HTMLInputElement|undefined;field.currentValue=checked?labelFromElement(checked,doc).label:'';}else if(el.type==='checkbox')field.currentValue=el.checked?'true':'false';else field.currentValue=el.value;}
    else if(el instanceof HTMLTextAreaElement)field.currentValue=el.value;
    else if(el instanceof HTMLSelectElement)field.currentValue=hasExistingValue(el)?el.selectedOptions[0]?.textContent?.trim()||el.value:'';
  }
  return {
    url: doc.location?.href || '',
    title: doc.title || '',
    scannedAt: new Date().toISOString(),
    latencyMs: Number((performance.now() - start).toFixed(2)),
    formCount: forms.length,
    summary: summarizeScan(fields, forms.length),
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

export async function applyFill(doc: Document, items: FillPayloadItem[]): Promise<FillResultItem[]> {
  // Always ensure element registry reflects current DOM before applying fills.
  if (!elementRegistry.size) scanDocument(doc);
  const results: FillResultItem[] = [];

  for (const item of items) {
    const els = elementRegistry.get(item.key);
    if (!els?.length) {
      results.push({ key: item.key, ok: false, reason: 'Field no longer on page' });
      continue;
    }

    const first = els[0];
    if(!first.isConnected||!isVisible(first,doc.defaultView||window)||first.matches(':disabled,[readonly],[aria-disabled="true"]')){results.push({key:item.key,ok:false,reason:'Field changed, hidden or read-only — rescan'});continue;}
    const live=classifyField({key:item.key,tag:first.tagName.toLowerCase(),type:(first as HTMLInputElement).type||first.tagName.toLowerCase(),label:labelFromElement(first,doc).label,labelSource:'attribute',name:first.getAttribute('name')||'',id:first.id,autocomplete:first.getAttribute('autocomplete')||'',placeholder:'',required:false,existingValue:false,isCustomWidget:false,formIndex:0});
    if(live.status==='ignored'){results.push({key:item.key,ok:false,reason:'Excluded sensitive field'});continue;}
    if(hasExistingValue(first)){results.push({key:item.key,ok:false,reason:'Already filled'});continue;}
    // Defense-in-depth: never fill password or hidden inputs, and never overwrite existing values.
    if (first instanceof HTMLInputElement && (first.type === 'password' || first.type === 'hidden')) {
      results.push({ key: item.key, ok: false, reason: 'Excluded sensitive field' });
      continue;
    }

    try {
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
  for(const result of results){if(!result.ok)continue;const item=items.find(i=>i.key===result.key)!;const els=elementRegistry.get(result.key);const el=els?.[0];let accepted=!!el?.isConnected;
    if(el instanceof HTMLInputElement){if(el.type==='checkbox')accepted&&=el.checked===(item.value==='true');else if(el.type==='radio')accepted&&=!!els?.some(r=>r instanceof HTMLInputElement&&r.checked&&(labelFromElement(r,doc).label.toLowerCase()===(item.matchedOption||item.value).toLowerCase()||r.value===(item.matchedOption||item.value)));else if(el.type==='file')accepted&&=el.files?.[0]?.name===item.file?.name;else accepted&&=el.value===item.value&&el.validity.valid;}
    else if(el instanceof HTMLTextAreaElement)accepted&&=el.value===item.value&&el.validity.valid;
    else if(el instanceof HTMLSelectElement)accepted&&=el.selectedOptions[0]?.textContent?.trim().toLowerCase()===(item.matchedOption||item.value).toLowerCase();
    if(!accepted){result.ok=false;result.reason='Page rejected or replaced the value — review manually';}
  }
  return results;
}

export function focusSubmitButton(doc: Document): { ok: boolean; label?: string } {
  const win = doc.defaultView || window;
  const candidates = Array.from(
    doc.querySelectorAll('form button[type="submit"], form input[type="submit"], form button:not([type]), [role="button"]')
  ).filter(el => {
    if (!isVisible(el, win)) return false;
    if (el instanceof HTMLButtonElement && el.disabled) return false;
    if (el instanceof HTMLInputElement && el.disabled) return false;
    const text = cleanLabel(el instanceof HTMLInputElement ? el.value : el.textContent);
    if (el.getAttribute('type') === 'submit') return true;
    return /\b(?:submit|apply|preview completion|complete application|finish|send application)\b/i.test(text);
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
