import { classifyField, summarizeScan, type FormScanResult, type RawFieldDescriptor } from './fields';
import type { FillPayloadItem, FillResultItem } from './match';
import { detectPortal, extractJobContext, type PortalId } from './portals';
import {
  applyWidgetFill, ariaOptionText,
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

function fileRestriction(target:Element,file:File):string|undefined{
  const accept=target.getAttribute('accept')||target.getAttribute('data-accept')||'';
  const allowed=accept.split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(allowed.length && !allowed.some(rule=>rule===file.type.toLowerCase() || rule==='application/*'&&file.type.startsWith('application/') || rule.endsWith('/*')&&file.type.startsWith(rule.slice(0,-1)) || rule.startsWith('.')&&file.name.toLowerCase().endsWith(rule)))return `This upload accepts ${accept}. Select a compatible file.`;
  const host=target.closest('[role="listitem"], [data-question-id], .question-card, .form-field, fieldset, form');
  const explicit=Number(target.getAttribute('data-max-size')||target.getAttribute('data-max-file-size'));
  const text=(target.closest('label')?.textContent||host?.textContent||'').slice(0,500);
  if(/\bpdf\b/i.test(text)&&!/\b(?:docx?|txt|text)\b/i.test(text)&&!file.name.toLowerCase().endsWith('.pdf'))return 'This upload requires a PDF.';
  const match=text.match(/(?:max(?:imum)?(?: file)?(?: size)?|up to|limit(?: of)?)\s*:?[\s]*(\d+(?:\.\d+)?)\s*(mb|gb|kb)\b/i);
  const suffix=text.match(/(\d+(?:\.\d+)?)\s*(mb|gb|kb)\s*(?:max(?:imum)?|limit)\b/i);
  const size=match||suffix;
  const limit=explicit>0?explicit:size?Number(size[1])*({kb:1024,mb:1024**2,gb:1024**3}[size[2].toLowerCase() as 'kb'|'mb'|'gb']):0;
  if(limit&&file.size>limit)return `The selected file exceeds this upload's size limit.`;
}

async function attachDropzone(zone:Element,item:FillPayloadItem,host:Element|null):Promise<{ok:boolean;reason?:string}>{
  if(!item.file)return {ok:false,reason:'No saved original document is available.'};
  if(host?.querySelector('[data-uploaded-file], .uploaded-file, [class*="upload-success"]'))return {ok:false,reason:'An attachment is already present.'};
  const file=new File([decodeBase64(item.file.base64)],item.file.name,{type:item.file.mimeType||'application/octet-stream'});
  const restriction=fileRestriction(zone,file);if(restriction)return {ok:false,reason:restriction};
  const transfer=new DataTransfer();transfer.items.add(file);
  for(const type of ['dragenter','dragover','drop'])zone.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer}));
  await new Promise(resolve=>setTimeout(resolve,500));
  const receipt=host?.querySelector('[data-uploaded-file], .uploaded-file, [class*="upload-success"]');
  const pending=!!host?.querySelector('[role="progressbar"], [aria-busy="true"], .uploading, [class*="upload-progress"], [class*="upload-working"]');
  const rejected=!!host?.querySelector('[role="alert"], .upload-error, [class*="upload-fail"], [class*="upload-error"]');
  const ok=!!receipt && !pending && !rejected;
  return {ok,reason:ok?'Document attached to the page. Review upload status before submitting.':pending?'Upload is still in progress. Wait and rescan.':'The page did not confirm this drop. Upload manually.'};
}

async function attachNativeFile(input:HTMLInputElement,item:FillPayloadItem):Promise<{ok:boolean;reason?:string}>{
  if(!item.file)return {ok:false,reason:'No saved original document is available.'};
  if(input.disabled||input.matches('[aria-disabled="true"]'))return {ok:false,reason:'The website disabled this file picker.'};
  if(input.files?.length)return {ok:false,reason:'An attachment is already present.'};
  const bytes=decodeBase64(item.file.base64);
  const file=new File([bytes],item.file.name,{type:item.file.mimeType||'application/octet-stream'});
  const restriction=fileRestriction(input,file);if(restriction)return {ok:false,reason:restriction};
  const dt=new DataTransfer();dt.items.add(file);input.files=dt.files;
  input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
  const host=input.closest('[role="listitem"], [data-question-id], .question-card, .form-field, fieldset, form');
  await new Promise(resolve=>setTimeout(resolve,500));
  const pending=!!host?.querySelector('[role="progressbar"], [aria-busy="true"], .uploading, [class*="upload-progress"], [class*="upload-working"]');
  const rejected=!!host?.querySelector('[role="alert"], .upload-error, [class*="upload-fail"], [class*="upload-error"]');
  const accepted=input.isConnected && input.validity.valid && input.getAttribute("aria-invalid")!=="true" && input.files?.[0]?.name===file.name && input.files[0].size===file.size && !pending && !rejected;
  return {ok:!!accepted,reason:accepted?'Document attached to the page. Review upload status before submitting.':pending?'Upload is still in progress. Wait and rescan.':'The page did not confirm this attachment. Upload manually.'};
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
    } else if (role === 'combobox' && (el.hasAttribute('aria-controls') || el.hasAttribute('aria-owns')) && !el.closest('.select2-container, lyte-dropdown')) {
      widgetAdapter = 'generic-combobox';
    } else if (el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === '') {
      widgetAdapter = 'contenteditable';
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

  const targetEls = new Set<Element>();
  for (const item of items) {
    for (const el of resolveEls(item.key) || []) targetEls.add(el);
  }
  // Snapshot unrelated non-sensitive controls before filling to detect collateral mutations.
  const unrelatedSnapshot = new Map<Element, string>();
  for (const el of querySelectorAllDeep(doc, 'input:not([type="password"]):not([type="hidden"]):not([type="file"]), textarea, select')) {
    if (targetEls.has(el) || !isVisible(el, doc.defaultView || window)) continue;
    const snap = el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')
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
    const select2Visual = adapter === 'select2' ? els.find(e => e.classList?.contains('select2-container')) : undefined;
    const visCheckTarget = select2Visual || first;
    if (!first.isConnected || !isVisible(visCheckTarget, doc.defaultView || window) || first.matches(':disabled,[readonly],[aria-disabled="true"]')) {
      results.push({ key: item.key, ok: false, reason: 'Field changed, hidden or read-only — rescan' });
      continue;
    }
    if(item.file && (first instanceof HTMLButtonElement || first.getAttribute('role')==='button') && /\b(?:add|upload|attach)\s+(?:a\s+)?file\b/i.test(first.textContent||first.getAttribute('aria-label')||'')){
      const host=first.closest('[role="listitem"], [data-question-id], .question-card, .form-field, fieldset');
      if(host?.querySelector('[data-uploaded-file], .uploaded-file, [class*="upload-success"]')){
        results.push({key:item.key,ok:false,reason:'An attachment is already present.'});continue;
      }
      (first as HTMLElement).click();
      await new Promise(resolve=>setTimeout(resolve,180));
      const inputs=Array.from((host||doc).querySelectorAll<HTMLInputElement>('input[type="file"]')).filter(el=>el.isConnected);
      const dialog=doc.querySelector('[role="dialog"], dialog[open]');
      if(dialog)inputs.push(...Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')).filter(el=>el.isConnected&&!inputs.includes(el)));
      if(inputs.length===1)results.push({key:item.key,...await attachNativeFile(inputs[0],item)});
      else {
        const zone=first.closest('[data-dropzone], .dropzone, [ondrop]')||host?.querySelector('[data-dropzone], .dropzone, [ondrop]');
        if(zone)results.push({key:item.key,...await attachDropzone(zone,item,host)});
        else results.push({key:item.key,ok:false,reason:'Use the opened file picker to choose the saved resume. ApplyPilot cannot access this protected picker.'});
      }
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
    const isCheckboxGroup = first instanceof HTMLInputElement && first.type === 'checkbox' && els.filter(e => e instanceof HTMLInputElement && e.type === 'checkbox').length > 1;
    if(!item.allowOverwrite&&adapter==='aria-checkbox-group'&&els.some(el=>el.getAttribute('aria-checked')==='true')){
      results.push({key:item.key,ok:false,reason:'Selections already present'});continue;
    }
    if (!item.allowOverwrite && !isCheckboxGroup && hasExistingValue(first) && !(adapter === 'select2' && first instanceof HTMLSelectElement && first.multiple)) { results.push({ key: item.key, ok: false, reason: 'Already filled' }); continue; }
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
        const radios = els.filter((e): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === 'radio');
        if (!item.allowOverwrite && radios.some(el => el.checked)) {
          results.push({ key: item.key, ok: false, reason: 'Already filled' });
          continue;
        }
        const targetText = (item.matchedOption || item.value).toLowerCase().trim();
        const radio = radios.find(el => {
          const lbl = labelFromElement(el, doc).label.toLowerCase().trim();
          return lbl === targetText || el.value.toLowerCase().trim() === targetText;
        });
        if (!radio) {
          results.push({ key: item.key, ok: false, reason: 'Matching option not found' });
          continue;
        }
        radio.click();
        radio.dispatchEvent(new Event('change', { bubbles: true }));
        if (item.otherText) {
          const aux = els.find(
            (e): e is HTMLInputElement | HTMLTextAreaElement =>
              (e instanceof HTMLInputElement && (e.type === 'text' || e.type === 'search')) || e instanceof HTMLTextAreaElement
          );
          if (aux && isVisible(aux, doc.defaultView || window)) {
            setNativeValue(aux, item.otherText);
          }
        }
        results.push({ key: item.key, ok: radio.checked, reason: radio.checked ? undefined : 'Selection was rejected' });
        continue;
      }

      if (isCheckboxGroup) {
        const boxes = els.filter((e): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === 'checkbox');
        if (!item.allowOverwrite && boxes.some(b => b.checked)) {
          results.push({ key: item.key, ok: false, reason: 'Already filled' });
          continue;
        }
        const wanted = new Set(item.value.split(/[,;\n]+/).map(s => s.trim().toLowerCase()).filter(Boolean));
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
        const matchedAll = [...wanted].every(w =>
          boxes.some(b => b.checked && (labelFromElement(b, doc).label.toLowerCase().trim() === w || b.value.toLowerCase().trim() === w))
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
        results.push({key:item.key,...await attachNativeFile(first,item)});
        continue;
      }
      if (first instanceof HTMLSelectElement) {
        if (first.multiple) {
          const wanted = new Set(item.value.split(/[,;\n]+/).map(s => s.trim().toLowerCase()).filter(Boolean));
          let added = false;
          for (const o of Array.from(first.options)) {
            if (o.disabled || !o.value.trim()) continue;
            const hit = wanted.has(o.textContent?.trim().toLowerCase() || '') || wanted.has(o.value.trim().toLowerCase());
            if (item.allowOverwrite ? o.selected !== hit : hit && !o.selected) {
              o.selected = item.allowOverwrite ? hit : true;
              added = true;
            }
          }
          if (added) {
            first.dispatchEvent(new Event('input', { bubbles: true }));
            first.dispatchEvent(new Event('change', { bubbles: true }));
          }
          const ok = wanted.size === 0 ? !!item.allowOverwrite : Array.from(first.selectedOptions).some(o => wanted.has(o.textContent?.trim().toLowerCase() || '') || wanted.has(o.value.trim().toLowerCase()));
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

  await new Promise(resolve=>setTimeout(resolve,150));
  let unrelatedUnchanged = true;
  for (const [el, prev] of unrelatedSnapshot) {
    if (!el.isConnected) continue;
    const cur = el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')
      ? String(el.checked)
      : (el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
    if (cur !== prev) {
      unrelatedUnchanged = false;
      break;
    }
  }
  for(const result of results){
    const item=items.find(i=>i.key===result.key)!;
    const adapter=resolveAdapter(item.key,item.widgetAdapter);
    const els=resolveEls(result.key);
    const el=els?.[0];
    const targetMatched=!!el?.isConnected;
    if(!result.ok){
      result.verification={targetMatched,valueApplied:false,constraintsSatisfied:false,acceptedByPage:false,unrelatedUnchanged};
      continue;
    }
    let accepted=targetMatched;
    let valueApplied=targetMatched;
    let constraintsSatisfied=true;
    if(adapter==='aria-radiogroup'||adapter==='aria-checkbox-group'){
      const selected=els?.filter(e=>e.getAttribute('aria-checked')==='true').map(ariaOptionText)||[];
      const wanted=adapter==='aria-radiogroup'?[item.matchedOption||item.value]:item.value.split(/[,;\n]+/).map(x=>x.trim());
      valueApplied=selected.length===wanted.length&&wanted.every(v=>selected.includes(v));
      accepted&&=valueApplied;
    }else if(adapter){const has=hasExistingValue(el!);valueApplied=has;accepted&&=has;}
    else if(el instanceof HTMLInputElement){
      if(el.type==='checkbox'){
        const boxes=els?.filter((e):e is HTMLInputElement=>e instanceof HTMLInputElement&&e.type==='checkbox')||[el];
        if(boxes.length>1){
          const wanted=new Set(item.value.split(/[,;\n]+/).map(s=>s.trim().toLowerCase()).filter(Boolean));
          valueApplied=[...wanted].every(w=>boxes.some(b=>b.checked&&(labelFromElement(b,doc).label.toLowerCase().trim()===w||b.value.toLowerCase().trim()===w)));
          if(item.allowOverwrite){
            valueApplied=valueApplied&&boxes.every(b=>{const lbl=labelFromElement(b,doc).label.toLowerCase().trim();const val=b.value.toLowerCase().trim();return b.checked===(wanted.has(lbl)||wanted.has(val));});
          }
          accepted&&=valueApplied;
        }else{
          valueApplied=el.checked===(item.value==='true');accepted&&=valueApplied;
        }
      }
      else if(el.type==='radio'){const t=(item.matchedOption||item.value).toLowerCase().trim();valueApplied=!!els?.some(r=>r instanceof HTMLInputElement&&r.checked&&(labelFromElement(r,doc).label.toLowerCase().trim()===t||r.value.toLowerCase().trim()===t));accepted&&=valueApplied;}
      else if(el.type==='file'){valueApplied=el.files?.[0]?.name===item.file?.name;accepted&&=valueApplied;}
      else{valueApplied=el.value===item.value;constraintsSatisfied=el.validity.valid;accepted&&=valueApplied&&constraintsSatisfied;}
    }
    else if(item.file && el){const host=el.closest('[role="listitem"], [data-question-id], .question-card, .form-field, fieldset');valueApplied=!!(host?.querySelector<HTMLInputElement>('input[type="file"]')?.files?.[0]||host?.querySelector('[data-uploaded-file], .uploaded-file, [class*="upload-success"]'));accepted&&=valueApplied;}
    else if(el instanceof HTMLTextAreaElement){valueApplied=el.value===item.value;constraintsSatisfied=el.validity.valid;accepted&&=valueApplied&&constraintsSatisfied;}
    else if(el instanceof HTMLSelectElement){
      const t=(item.matchedOption||item.value).toLowerCase().trim();
      if(el.multiple){
        const wanted=new Set(item.value.split(/[,;\n]+/).map(s=>s.trim().toLowerCase()).filter(Boolean));
        const selected=Array.from(el.selectedOptions).filter(o=>o.value.trim().length>0);
        valueApplied=selected.some(o=>wanted.has(o.textContent?.trim().toLowerCase()||'')||wanted.has(o.value.trim().toLowerCase()));
        constraintsSatisfied=el.validity.valid;
        accepted&&=valueApplied&&constraintsSatisfied;
      }else{
        const sel=el.selectedOptions[0];
        valueApplied=!!sel&&(sel.textContent?.trim().toLowerCase()===t||sel.value.trim().toLowerCase()===t);
        constraintsSatisfied=el.validity.valid;
        accepted&&=valueApplied&&constraintsSatisfied;
      }
    }
    result.verification={targetMatched,valueApplied,constraintsSatisfied,acceptedByPage:accepted,unrelatedUnchanged};
    if(!accepted){result.ok=false;result.reason=!constraintsSatisfied?'Value violates page validation constraints — review manually':'Page rejected or replaced the value — review manually';}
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

export function focusedFieldKey(doc:Document){const el=doc.activeElement;return el?identity(el):undefined;}

export function applicationContext(doc:Document){
 const forms=Array.from(doc.querySelectorAll('form'));
 const headings=Array.from(doc.querySelectorAll('h1,[data-job-id],[data-application-id]')).map(el=>[el.getAttribute('data-job-id'),el.getAttribute('data-application-id'),el.textContent?.trim().slice(0,500)]);
 const identity=JSON.stringify([doc.location.href,doc.title,headings,forms.map(f=>[f.id,f.getAttribute('action')])]);
 return {identity,session:JSON.stringify([identity,forms.map(identityForForm)])};
}
function identityForForm(form:Element){return identity(form);}
