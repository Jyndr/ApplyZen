import {
  clearActionAndRegionLocators,
  detectSubmissionOutcome,
  detectValidationIssues,
  discoverApplicationActions,
  discoverApplicationRegions
} from './app-actions';
import { applicationContext } from './detect';
import { classifyField, type DetectedField, type RawFieldDescriptor } from './fields';
import { extractJobContext } from './portals';
import {
  type AutofillCompatibility,
  type ExtractionCertainty,
  type ExtractionDiagnostics,
  type ExtractionStrategy,
  type QuestionLimits,
  type QuestionSubField,
  type QuestionType,
  type QuestionValidation,
  type RequiredStatus,
  type UniversalExtractionResult,
  type UniversalQuestion
} from './universal-schema';
import {
  discoverWidgets, ariaOptionText, optionLabel,
  hasVisibleUploadWrapper,
  isInternalWidgetControl,
  resolveWrapperLabel,
  type WidgetAdapter
} from './widgets';

const elementLocators = new Map<string, Element[]>();
const widgetAdapters = new Map<string, WidgetAdapter>();
const weakIds = new WeakMap<Element, string>();
let nextWeakId = 1;
const docEpoch = crypto.randomUUID().slice(0, 8);

function stableKey(el: Element): string {
  let k = weakIds.get(el);
  if (!k) {
    k = `${docEpoch}:${nextWeakId++}`;
    weakIds.set(el, k);
  }
  return k;
}

/** Exposes separate in-memory DOM locators for optional autofill without serializing nodes. */
export function getUniversalLocators(): {
  elements: Map<string, Element[]>;
  adapters: Map<string, WidgetAdapter>;
} {
  return { elements: elementLocators, adapters: widgetAdapters };
}

export function clearUniversalLocators(): void {
  elementLocators.clear();
  widgetAdapters.clear();
  clearActionAndRegionLocators();
}

const SENSITIVE_NAME_RE =
  /\b(?:password|passwd|passcode|current-password|new-password|one-time-code|otp|pin\s*number|card\s*number|credit\s*card(?:\s*type|\s*number)?|debit\s*card|card\s*verification(?:\s*code)?|card\s*expir(?:ation|y)(?:\s*date)?|card\s*user\s*name|card\s*issuing\s*bank|card\s*customer\s*service|cvv|cvc|iban|routing\s*number|bank\s*account|social\s*security(?:\s*number)?|ssn|aadhaar|passport\s*number|driver'?s?\s*license(?:\s*number)?|session\s*token|auth\s*token|access\s*token|csrf|xsrf|api\s*key|secret|captcha|recaptcha|hcaptcha|turnstile|cf-turnstile|type\s+below\s+image\s+text)\b/i;
const SENSITIVE_AUTOCOMPLETE_RE =
  /\b(?:current-password|new-password|one-time-code|cc-[a-z-]+|transaction-[a-z-]+)\b/i;
const PLACEHOLDER_OPTION_RE =
  /^(?:select\s+an?\s+option|choose\s+an?\s+option|please\s+select(?:\s+an?\s+option)?|select\s+one\.{0,3}|choose\.{0,3}|select\.{0,3}|--\s*select.*|--\s*choose.*|-?none-?)$/i;
const NON_LABEL_UI_RE =
  /^(?:submit|next|previous|back|continue|cancel|clear|reset|close|dismiss|skip|save|edit|delete|remove|add|done|ok|apply|sign in|log in|loading|no results found|choose|select|select one\.{0,3}|select an? option|choose an? option|please select|your answer|other response|type your answer|enter your answer|browse|upload file|choose file|select file|attach file|add file|required|optional|\*)$/i;
const GENERIC_UPLOAD_BTN_RE =
  /^(?:upload\s*file|choose\s*file|browse|select\s*file|attach\s*file|add\s*file|drag\s*and\s*drop)$/i;
const TECHNICAL_ID_RE =
  /^(?:select2[\s_-].*|.*[\s_-]container$|.*[\s_-]wrapper$|.*[\s_-]dropdown$|file[\s_-]*\d+(?:[\s_-]*\d+)*|field[\s_-]*\d+(?:[\s_-]*\d+)*|input[\s_-]*\d*(?:[\s_-]*\d+)*|q[\s_-]*\d+|question[\s_-]*\d+|entry[\s._-]*\d+|rec[\s_-]*form[\s_-]*\d+|\d+(?:[\s_-]+\d+)*|text[\s_-]*\d+|select[\s_-]*\d+|untitled|control[\s_-]*\d+|checkbox[\s_-]*\d*|radio[\s_-]*\d*|[a-f0-9]{16,})$/i;

function isGeneratedIdLabel(raw: string): boolean {
  const cleaned = stripTrailingMarkers(raw);
  if (!cleaned) return true;
  if (/^select2[\s_-]/i.test(cleaned)) return true;
  if (/\b(?:container|wrapper|rendered|results|selection|listbox|dropdown)\b/i.test(cleaned) && /\d/.test(cleaned)) return true;
  if (TECHNICAL_ID_RE.test(cleaned)) return true;
  if (PLACEHOLDER_OPTION_RE.test(cleaned)) return true;
  return false;
}

const TEXT_PROMPT_CUE_RE =
  /^(?:full\s+name|first\s+name|last\s+name|your\s+name|email(?:\s+address)?|phone(?:\s+number)?|mobile(?:\s+number)?|current\s+location|address|city|country|linked\s*-?\s*in(?:\s+url|\s+profile)?|git\s*-?\s*hub(?:\s+url|\s+profile)?|portfolio(?:\s+url|\s+website)?|expected\s+(?:salary|ctc|compensation|lpa)|current\s+(?:salary|ctc|compensation|lpa)|notice\s+period|expected\s+graduation(?:\s+year)?|graduation\s+year|cgpa|gpa|university|college|institution|degree|skills?|work\s+authori[sz]ation|visa\s+sponsorship|willing\s+to\s+relocate|earliest\s+start\s+date|availability|cover\s+letter|resume|upload\s+(?:your\s+)?(?:resume|cv|cover\s+letter)|tell\s+us\s+(?:about|more)|describe\s+your|explain\s+(?:your|how|why)|share\s+(?:your|a\s+link)|why\s+(?:do\s+you|should\s+we|are\s+you|this)|what\s+(?:is|are|makes|projects?|motivates?)|how\s+many\s+years|are\s+you\s+(?:available|authorized|eligible|willing|legally))/i;

const MAX_TEXT_LEN = 400;
const MAX_INSTRUCTIONS_LEN = 400;
const MAX_OPTIONS = 250;

function cleanText(raw: string | null | undefined, max = MAX_TEXT_LEN): string {
  return (raw || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function stripTrailingMarkers(text: string): string {
  return text
    .replace(/\s*\(\s*(?:required|optional)\s*\)\s*$/i, '')
    .replace(/\s*[\*\u2731:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeQuestionText(raw: string): string {
  return stripTrailingMarkers(raw)
    .toLowerCase()
    .replace(/[?!.,;:()[\]"'’]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUsableLabel(text: string): boolean {
  const cleaned = stripTrailingMarkers(text);
  if (!cleaned || cleaned.length < 2 || cleaned.length > 220) return false;
  if (NON_LABEL_UI_RE.test(cleaned)) return false;
  if (/^__.*__$/.test(cleaned)||isGeneratedIdLabel(cleaned)) return false;
  if (/^\d+$/.test(cleaned)) return false;
  return true;
}

function rootLookupById(el: Element, doc: Document, id: string): Element | null {
  const root = el.getRootNode();
  if (root instanceof ShadowRoot) {
    const inside = root.getElementById(id);
    if (inside) return inside;
  }
  return doc.getElementById(id);
}

interface RootWalk {
  roots: Array<Document | ShadowRoot>;
  shadowRootsTraversed: number;
  inaccessibleComponents: string[];
}

function walkDocumentRoots(doc: Document): RootWalk {
  const roots: Array<Document | ShadowRoot> = [doc];
  let shadowRootsTraversed = 0;
  const inaccessibleComponents: string[] = [];
  const seenIframes = new Set<string>();

  const visit = (root: Document | ShadowRoot, depth: number) => {
    if (depth > 6) return;
    for (const el of root.querySelectorAll('*')) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'iframe') {
        const frame = el as HTMLIFrameElement;
        try {
          if (frame.contentDocument) {
            // Same-origin accessible frame is also enumerated separately when scripting injects allFrames.
          } else {
            const label = sanitizeFrameLabel(frame.src);
            if (!seenIframes.has(label)) {
              seenIframes.add(label);
              inaccessibleComponents.push(`iframe (${label})`);
            }
          }
        } catch {
          const label = sanitizeFrameLabel(frame.src);
          if (!seenIframes.has(label)) {
            seenIframes.add(label);
            inaccessibleComponents.push(`cross-origin iframe (${label})`);
          }
        }
      }
      if (el.shadowRoot) {
        shadowRootsTraversed++;
        roots.push(el.shadowRoot);
        visit(el.shadowRoot, depth + 1);
      }
    }
  };
  visit(doc, 0);
  return { roots, shadowRootsTraversed, inaccessibleComponents };
}

function sanitizeFrameLabel(src: string): string {
  if (!src || src === 'about:blank') return 'embedded frame';
  try {
    return new URL(src).hostname || 'embedded frame';
  } catch {
    return 'embedded frame';
  }
}

function qAll(roots: Array<Document | ShadowRoot>, selector: string): Element[] {
  const out: Element[] = [];
  for (const root of roots) {
    for (const el of root.querySelectorAll(selector)) out.push(el);
  }
  return out;
}

function isRenderedVisible(el: Element, win: Window): boolean {
  if (hasVisibleUploadWrapper(el, win)) return true;
  let cur: Element | null = el;
  while (cur) {
    if (cur instanceof HTMLElement) {
      if (cur.hidden) return false;
      if (
        cur.getAttribute('aria-hidden') === 'true' &&
        cur.matches('.w-slide, [role="tabpanel"], [aria-roledescription="slide"]')
      ) {
        return false;
      }
      const style = win.getComputedStyle(cur);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    const parent: Element | null = cur.parentElement;
    if (parent) {
      cur = parent;
    } else {
      const root = cur.getRootNode();
      cur = root instanceof ShadowRoot ? root.host : null;
    }
  }
  if (el instanceof HTMLButtonElement && el.disabled) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

function isSensitiveControl(el: Element): boolean {
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    if (t === 'password' || t === 'hidden') return true;
  }
  const ac = el.getAttribute('autocomplete') || '';
  if (SENSITIVE_AUTOCOMPLETE_RE.test(ac)) return true;
  const hint = [
    el.getAttribute('name') || '',
    el.id || '',
    el.getAttribute('placeholder') || '',
    el.getAttribute('aria-label') || ''
  ].join(' ');
  if (SENSITIVE_NAME_RE.test(hint)) return true;
  if (el.closest('rec-captcha-component, .g-recaptcha, .h-captcha, .cf-turnstile')) return true;
  return false;
}

function isExcludedUiControl(el: Element): boolean {
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    if (['submit', 'button', 'reset', 'image'].includes(t)) return true;
    if (t === 'search' && !el.closest('form, [role="dialog"], main, [role="listitem"]')) return true;
    // Skip React-Select / custom combobox hidden validation dummy inputs paired with a visible combobox.
    if (t !== 'file' && el.getAttribute('aria-hidden') === 'true' && el.tabIndex === -1) {
      const siblingBox = el.parentElement?.querySelector('[role="combobox"], [role="listbox"], select');
      if (siblingBox && siblingBox !== el) return true;
    }
  }
  if (el.closest('[data-applypilot-indicator]')) return true;
  // Never emit Select2 visual mirror/search elements as standalone controls.
  if (el.closest('.select2-container, .select2-dropdown, .select2-search')) return true;
  if (/^select2-.*-container$/i.test(el.id || '')) return true;
  if (isInternalWidgetControl(el)) return true;
  return false;
}

interface LabelCandidate {
  text: string;
  strategy: ExtractionStrategy;
  evidence: string;
  source: RawFieldDescriptor['labelSource'];
  score: number;
}

/** Strategy A: explicit accessibility and HTML label associations. */
function explicitLabelCandidates(el: Element, doc: Document): {
  candidates: LabelCandidate[];
  instructions: string;
} {
  const candidates: LabelCandidate[] = [];
  let instructions = '';

  const describedBy = el.getAttribute('aria-describedby');
  if (describedBy) {
    const parts = describedBy
      .split(/\s+/)
      .map(id => cleanText(rootLookupById(el, doc, id)?.textContent, MAX_INSTRUCTIONS_LEN))
      .filter(Boolean);
    if (parts.length) instructions = cleanText(parts.join(' '), MAX_INSTRUCTIONS_LEN);
  }

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map(id => cleanText(rootLookupById(el, doc, id)?.textContent))
      .filter(Boolean);
    const joined = cleanText(parts.join(' '));
    if (joined && isUsableLabel(joined)) {
      candidates.push({
        text: joined,
        strategy: 'explicit-association',
        evidence: `aria-labelledby="${labelledBy}"`,
        source: 'aria-labelledby',
        score: 100
      });
    }
  }

  const ariaLabel = cleanText(el.getAttribute('aria-label'));
  if (ariaLabel && isUsableLabel(ariaLabel)) {
    candidates.push({
      text: ariaLabel,
      strategy: 'explicit-association',
      evidence: 'aria-label',
      source: 'aria-label',
      score: 96
    });
  }

  const id = el.getAttribute('id');
  if (id) {
    const root = el.getRootNode();
    const labelEl =
      (root instanceof ShadowRoot ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null) ||
      doc.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (labelEl) {
      const txt = cleanText(labelEl.textContent);
      const isGenericUpload =
        el instanceof HTMLInputElement && el.type.toLowerCase() === 'file' && GENERIC_UPLOAD_BTN_RE.test(txt);
      if (txt && !isGenericUpload && isUsableLabel(txt)) {
        candidates.push({
          text: txt,
          strategy: 'explicit-association',
          evidence: `label[for="${id}"]`,
          source: 'label-for',
          score: 98
        });
      }
    }
  }

  const wrapping = el.closest('label');
  if (wrapping) {
    const appLabel = wrapping.querySelector('.application-label');
    if (appLabel && !appLabel.contains(el)) {
      const txt = readCleanHeadingOrLabel(appLabel);
      if (txt && isUsableLabel(txt)) {
        candidates.push({
          text: txt,
          strategy: 'explicit-association',
          evidence: 'wrapping <label> (.application-label)',
          source: 'wrapping-label',
          score: 96
        });
      }
    } else {
      const clone = wrapping.cloneNode(true) as HTMLElement;
      clone
        .querySelectorAll(
          'input, textarea, select, [role="combobox"], [role="listbox"], button, a, svg, script, style, .application-field, .dropdown-container, .dropdown-no-results, [aria-live], [role="status"], [role="alert"], .resume-upload-failure, .resume-upload-working, .resume-upload-success, [style*="display: none"], [style*="display:none"]'
        )
        .forEach(child => child.remove());
      const txt = cleanText(clone.textContent);
      if (txt && isUsableLabel(txt)) {
        candidates.push({
          text: txt,
          strategy: 'explicit-association',
          evidence: 'wrapping <label>',
          source: 'wrapping-label',
          score: 94
        });
      }
    }
  }

  const fieldset = el.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  if (legend && (!fieldset?.querySelectorAll('input:not([type="hidden"]), textarea, select').length || fieldset.querySelectorAll('input:not([type="hidden"]), textarea, select').length === 1)) {
    const txt = cleanText(legend.textContent);
    if (txt && isUsableLabel(txt)) {
      candidates.push({
        text: txt,
        strategy: 'explicit-association',
        evidence: 'fieldset <legend>',
        source: 'legend',
        score: 88
      });
    }
  }

  return { candidates, instructions };
}

function ownControlCount(container: Element): number {
  return container.querySelectorAll(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, [role="radiogroup"], [role="listbox"], [role="combobox"], [contenteditable="true"]'
  ).length;
}

function readCleanHeadingOrLabel(node: Element): string {
  if (node.querySelector('input, select, textarea')) return '';
  const clone = node.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll('script, style, small, .help-text, [class*="hint"], [class*="description"], [class*="helper"], rec-form-tooltip, lyte-drop-box, lyte-dropdown, [role="tooltip"]')
    .forEach(n => n.remove());
  return cleanText(clone.textContent, 200);
}

const QUESTION_HEADING_SELECTOR='legend, [role="heading"], h1, h2, h3, h4, h5, h6, label:not(:has(input, select, textarea))';
function questionHeadings(container:Element):Element[]{
  return Array.from(container.querySelectorAll(QUESTION_HEADING_SELECTOR)).filter(h=>
    !h.closest('[role="option"], [role="radio"], [role="checkbox"]') &&
    !h.querySelector('input, select, textarea, [role="radio"], [role="checkbox"]') &&
    !(h instanceof HTMLLabelElement && h.htmlFor && /^(?:radio|checkbox)$/.test((rootLookupById(h,h.ownerDocument,h.htmlFor) as HTMLInputElement|null)?.type||'')) &&
    isUsableLabel(readCleanHeadingOrLabel(h))
  );
}
function questionHeadingIn(container:Element,before?:Element):Element|null{
  const headings=questionHeadings(container);
  if(before)return headings.filter(h=>!!(h.compareDocumentPosition(before)&Node.DOCUMENT_POSITION_FOLLOWING)).at(-1)||null;
  return headings.length===1?headings[0]:null;
}

function choiceBoundary(el:HTMLInputElement,kind:'radio'|'checkbox'):Element|null{
  let ancestor=el.parentElement;
  for(let depth=0;ancestor&&depth<6&&ancestor.tagName!=='BODY'&&ancestor.tagName!=='FORM';ancestor=ancestor.parentElement,depth++){
    const same=ancestor.querySelectorAll(`input[type="${kind}"]`);
    if(same.length<2||same.length>24)continue;
    const first=same[0],last=same[same.length-1];
    const heading=questionHeadingIn(ancestor,first);
    if(!heading)continue;
    if(questionHeadings(ancestor).some(h=>
      (first.compareDocumentPosition(h)&Node.DOCUMENT_POSITION_FOLLOWING)&&
      (h.compareDocumentPosition(last)&Node.DOCUMENT_POSITION_FOLLOWING)
    ))continue;
    const otherChoices=ancestor.querySelectorAll(`input[type="${kind==='radio'?'checkbox':'radio'}"]`);
    if(otherChoices.length)continue;
    if(heading.compareDocumentPosition(first)&Node.DOCUMENT_POSITION_FOLLOWING)return ancestor;
  }
  return null;
}

function auxiliaryChoiceOwner(el:Element):Element|null{
  if(!(el instanceof HTMLInputElement||el instanceof HTMLTextAreaElement))return null;
  if(el instanceof HTMLInputElement&&!['text','search'].includes(el.type))return null;
  const wrapping=el.closest('label');
  const nested=wrapping?.querySelector<HTMLInputElement>('input[type="radio"], input[type="checkbox"]');
  if(nested&&nested!==el)return nested;
  const ids=[el.id,el.parentElement?.id,el.parentElement?.parentElement?.id].filter(Boolean);
  if(ids.length){
    const root=el.getRootNode();
    const controls=(root instanceof ShadowRoot?root:el.ownerDocument).querySelectorAll<HTMLInputElement>('input[type="radio"][aria-controls], input[type="checkbox"][aria-controls], [role="radio"][aria-controls], [role="checkbox"][aria-controls]');
    for(const choice of controls)if(choice.getAttribute('aria-controls')?.split(/\s+/).some(ref=>ids.includes(ref)||rootLookupById(choice,el.ownerDocument,ref)?.contains(el)))return choice;
  }
  const detail=cleanText(el.getAttribute('aria-label')||el.getAttribute('placeholder')||el.labels?.[0]?.textContent);
  if(detail&&!/\b(other|specify|describe)\b/i.test(detail))return null;
  for(let box=el.parentElement;box&&!box.matches('body,form,main');box=box.parentElement){
    const choices=Array.from(box.querySelectorAll('input[type="radio"],input[type="checkbox"],[role="radio"],[role="checkbox"]'));
    if(!choices.length)continue;
    const others=choices.filter(c=>{
      const name=c instanceof HTMLInputElement?optionLabel(c.labels?.[0]?.textContent,c.getAttribute('aria-label'),c.value):ariaOptionText(c);
      return /^(?:other|other option|something else|not listed)(?:\s*\(.*\))?[:\s]*$/i.test(name);
    });
    if(others.length===1&&box.querySelectorAll('input:not([type]),input[type="text"],textarea').length===1&&
      !questionHeadings(box).some(h=>!!(others[0].compareDocumentPosition(h)&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(h.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)))return others[0];
    break;
  }
  return null;
}

/** Strategy B: structural parent/sibling/card analysis independent of portal registry. */
function structuralLabelCandidates(el: Element, doc: Document): {
  candidates: LabelCandidate[];
  instructions: string;
} {
  const candidates: LabelCandidate[] = [];
  let instructions = '';

  const wrapped = resolveWrapperLabel(el, doc, 'generic');
  if (wrapped?.label && isUsableLabel(wrapped.label)) {
    candidates.push({
      text: wrapped.label,
      strategy: 'structural-association',
      evidence: `wrapper container (${wrapped.source})`,
      source: wrapped.source,
      score: 84
    });
  }

  // A generic nested wrapper can own a single control without advertising a
  // framework class. Stop before an ancestor containing neighbouring fields.
  let owner:Element|null=el.parentElement;
  for(let depth=0;owner&&depth<5&&owner.tagName!=='BODY'&&owner.tagName!=='FORM';owner=owner.parentElement,depth++){
    if(ownControlCount(owner)!==1)break;
    const heading=questionHeadingIn(owner);
    if(!heading||!(heading.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING))continue;
    const txt=readCleanHeadingOrLabel(heading);
    if(txt){
      candidates.push({text:txt,strategy:'structural-association',evidence:'single-control ancestor heading',source:'wrapping-label',score:88-depth*2});
      break;
    }
  }

  // Question card heading inside [role="listitem"], [data-question-id], [data-automation-id*="formField"], etc.
  const card = el.closest('[role="listitem"], [data-question-id], [data-automation-id*="formField"], .question-card, .form-field, .application-question, .form-group, .field, [class*="fieldEntry"]');
  if (card) {
    const heading = Array.from(card.querySelectorAll('.application-label, [role="heading"], label:not(.w-file-upload-label), legend, .field-label, .question-title, h3, h4, strong')).find(h =>
      h.closest('[role="listitem"], [data-question-id], [data-automation-id*="formField"], .question-card, .form-field, .application-question, .form-group, .field, [class*="fieldEntry"]')===card && !h.contains(el)
    );
    if (heading && !heading.contains(el)) {
      const txt = readCleanHeadingOrLabel(heading);
      if (txt && isUsableLabel(txt) && !GENERIC_UPLOAD_BTN_RE.test(txt)) {
        candidates.push({
          text: txt,
          strategy: 'structural-association',
          evidence: `question card heading`,
          source: 'wrapping-label',
          score: /\?$/.test(txt) ? 104 : 82
        });
      }
    }
    const hint = card.querySelector('small, .help, .help-text, [class*="help"], [class*="hint"], [class*="description"], [class*="helper"], .caption');
    if (hint && hint !== el && !hint.contains(el)) {
      instructions = cleanText(hint.textContent, MAX_INSTRUCTIONS_LEN);
    }
  }

  // Inline leading text node inside same <td> / <p> / <div> (e.g. "Username:<br><input>")
  const directParent = el.parentElement;
  if (directParent && ['TD', 'P', 'DIV', 'DD'].includes(directParent.tagName)) {
    const leadParts: string[] = [];
    for (const child of Array.from(directParent.childNodes)) {
      if (child === el || (child instanceof Element && child.contains(el))) break;
      if (child.nodeType === Node.TEXT_NODE) {
        const t = cleanText(child.textContent, 120);
        if (t) leadParts.push(t);
      } else if (child instanceof Element && ['B', 'STRONG', 'SPAN', 'EM'].includes(child.tagName)) {
        const t = readCleanHeadingOrLabel(child);
        if (t) leadParts.push(t);
      }
    }
    const inlineTxt = cleanText(leadParts.join(' '), 120);
    if (inlineTxt && isUsableLabel(inlineTxt) && !GENERIC_UPLOAD_BTN_RE.test(inlineTxt)) {
      candidates.push({
        text: inlineTxt,
        strategy: 'structural-association',
        evidence: `inline text before control in <${directParent.tagName.toLowerCase()}>`,
        source: 'wrapping-label',
        score: 70
      });
    }
  }

  // Table-layout forms (<th> or preceding <td> label cell)
  const cell = el.closest('td, dd');
  if (cell) {
    const prev = cell.previousElementSibling;
    if (prev && ['TH', 'TD', 'DT'].includes(prev.tagName)) {
      const txt = readCleanHeadingOrLabel(prev);
      if (txt && isUsableLabel(txt)) {
        candidates.push({
          text: txt,
          strategy: 'structural-association',
          evidence: `preceding <${prev.tagName.toLowerCase()}> cell`,
          source: 'wrapping-label',
          score: 78
        });
      }
    }
  }

  // Walk up 1..5 wrapper ancestors to find a sibling label/heading owning this control
  let cur: Element | null = el;
  for (let depth = 0; depth < 5 && cur?.parentElement; depth++) {
    const prev = cur.previousElementSibling;
    if (
      prev &&
      ['LABEL', 'SPAN', 'P', 'DIV', 'H3', 'H4', 'H5', 'STRONG', 'B'].includes(prev.tagName) &&
      !prev.matches('[role="alert"], [role="status"], .alert, .notice, .banner')
    ) {
      const txt = readCleanHeadingOrLabel(prev);
      if (txt && txt.length <= 160 && isUsableLabel(txt) && !GENERIC_UPLOAD_BTN_RE.test(txt)) {
        candidates.push({
          text: txt,
          strategy: 'structural-association',
          evidence: `previous sibling <${prev.tagName.toLowerCase()}> (depth ${depth + 1})`,
          source: 'wrapping-label',
          score: 76 - depth * 3
        });
        break;
      }
    }
    const parent: Element | null = cur.parentElement;
    if (ownControlCount(parent) > 1 && !(el instanceof HTMLInputElement && el.type === 'file')) break;
    cur = parent;
  }

  // Placeholder / title / humanized name fallback (low score structural hint)
  const placeholder = cleanText(el.getAttribute('placeholder') || el.getAttribute('data-placeholder'));
  if (placeholder && isUsableLabel(placeholder)) {
    candidates.push({
      text: placeholder,
      strategy: 'structural-association',
      evidence: 'placeholder attribute',
      source: 'placeholder',
      score: 52
    });
  }
  const titleAttr = cleanText(el.getAttribute('title'));
  if (titleAttr && isUsableLabel(titleAttr)) {
    candidates.push({
      text: titleAttr,
      strategy: 'structural-association',
      evidence: 'title attribute',
      source: 'attribute',
      score: 50
    });
  }
  const rawAttr = el.getAttribute('name') || el.id || '';
  const humanized = cleanText(rawAttr.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.\-[\]]+/g, ' '));
  // Never invent a user-facing question from generated implementation IDs (e.g. select2-1250-container, file-2023).
  if (humanized && !isGeneratedIdLabel(humanized) && isUsableLabel(humanized) && !/^rec form/i.test(humanized)) {
    candidates.push({
      text: humanized,
      strategy: 'structural-association',
      evidence: `attribute "${rawAttr.slice(0, 40)}"`,
      source: 'attribute',
      score: 36
    });
  }

  return { candidates, instructions };
}

/** Strategy C: geometry-based spatial association using bounding rectangles inside the nearest container. */
function spatialLabelCandidates(el: Element, win: Window): LabelCandidate[] {
  const cRect = el.getBoundingClientRect();
  if (cRect.width === 0 && cRect.height === 0) return [];

  let scope: Element | null = el.parentElement;
  for (let i = 0; i < 2 && scope?.parentElement && scope.parentElement !== el.ownerDocument.body; i++) {
    if (ownControlCount(scope.parentElement) <= 4) scope = scope.parentElement;
    else break;
  }
  if (!scope) return [];

  const otherControls = Array.from(
    scope.querySelectorAll(
      'input:not([type="hidden"]), textarea, select, [role="listbox"], [role="combobox"], [role="radiogroup"], [contenteditable="true"], [contenteditable=""]'
    )
  ).filter(c => c !== el && !el.contains(c) && !c.contains(el));

  const claimedByOtherLabel = new Set<string>();
  const myId = el.getAttribute('id');
  for (const oc of otherControls) {
    const lblBy = oc.getAttribute('aria-labelledby');
    if (lblBy) {
      for (const id of lblBy.split(/\s+/)) {
        if (id) claimedByOtherLabel.add(id);
      }
    }
  }

  const nodes = Array.from(scope.querySelectorAll('label, span, p, div, h2, h3, h4, h5, strong, b, th')).slice(0, 80);
  const scored: LabelCandidate[] = [];

  for (const node of nodes) {
    if (node === el || node.contains(el) || el.contains(node)) continue;
    if (node.closest('nav, footer, [role="option"], [role="listbox"], [role="menu"]')) continue;
    if (node.children.length > 3) continue;
    if (node.id && claimedByOtherLabel.has(node.id)) continue;
    const myCard=el.closest('[role="listitem"], [data-question-id], .question-card, .form-field, .application-question');
    if(myCard && node.closest('[role="listitem"], [data-question-id], .question-card, .form-field, .application-question')!==myCard)continue;
    if (node.tagName === 'LABEL') {
      const htmlFor = node.getAttribute('for');
      if (htmlFor && htmlFor !== myId) continue;
    }
    const cs = win.getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const txt = readCleanHeadingOrLabel(node);
    if (!txt || txt.length > 140 || !isUsableLabel(txt)) continue;

    const tRect = node.getBoundingClientRect();
    if (tRect.width === 0 || tRect.height === 0) continue;

    // Candidate directly above control
    const verticalGap = cRect.top - tRect.bottom;
    const horizontalAligned = Math.abs(tRect.left - cRect.left) <= 80 || (tRect.left <= cRect.right && tRect.right >= cRect.left);
    if (verticalGap >= -6 && verticalGap <= 72 && horizontalAligned) {
      const blocked = otherControls.some(oc => {
        const r = oc.getBoundingClientRect();
        return r.bottom <= cRect.top + 2 && r.top >= tRect.bottom - 2 && r.left < cRect.right && r.right > cRect.left;
      });
      if (!blocked) {
        const distPenalty = Math.round(Math.max(0, verticalGap) / 2);
        scored.push({
          text: txt,
          strategy: 'spatial-association',
          evidence: `text positioned ${Math.round(verticalGap)}px above control`,
          source: 'none',
          score: Math.max(20, 68 - distPenalty)
        });
      }
      continue;
    }

    // Candidate directly to the left of control
    const horizGap = cRect.left - tRect.right;
    const tCenterY = (tRect.top + tRect.bottom) / 2;
    const cCenterY = (cRect.top + cRect.bottom) / 2;
    if (horizGap >= -6 && horizGap <= 180 && Math.abs(tCenterY - cCenterY) <= 28) {
      const blocked = otherControls.some(oc => {
        const r = oc.getBoundingClientRect();
        return r.right <= cRect.left + 2 && r.left >= tRect.right - 2 && r.top < cRect.bottom && r.bottom > cRect.top;
      });
      if (!blocked) {
        const distPenalty = Math.round(Math.max(0, horizGap) / 6);
        scored.push({
          text: txt,
          strategy: 'spatial-association',
          evidence: `text positioned ${Math.round(horizGap)}px left of control`,
          source: 'none',
          score: Math.max(20, 64 - distPenalty)
        });
      }
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, 3);
}

function detectRequired(el: Element, container: Element | null, labelText: string, instructions: string): RequiredStatus {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    if (el.required) return 'required';
  }
  if (el.getAttribute('aria-required') === 'true') return 'required';
  // Only check container-level required markers when the container owns a single logical field/group.
  // Never let one required field (or a form-wide "Required fields" header) taint optional siblings like Preferred Name or LinkedIn.
  if (container) {
    const isSingleFieldContainer =
      container.matches('.crc-form-row, [role="listitem"], [data-question-id]') ||
      ownControlCount(container) <= 1 ||
      (container.tagName === 'FIELDSET' && container.querySelectorAll('input[type="radio"], input[type="checkbox"]').length >= 2 && container.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]), textarea, select').length === 0);
    if (isSingleFieldContainer) {
      if (container.querySelector('.crc-form-mandatory, [aria-label*="Required" i], .vnumgf')) return 'required';
      if (container.querySelector('[aria-required="true"], input[required], select[required], textarea[required]')) {
        return 'required';
      }
    }
  }
  if (
    /[\*\u2731]\s*$/.test(labelText.trim()) ||
    /\(\s*required\s*\)|\brequired\s+field\b/i.test(labelText + ' ' + instructions)
  ) {
    return 'required';
  }
  if (el.getAttribute('role') === 'combobox') {
    const hiddenReq = el.closest('.select-shell, .select__control, [class*="select"]')?.parentElement?.querySelector('input[aria-hidden="true"][required]');
    if (hiddenReq) return 'required';
  }
  if (/\(\s*optional\s*\)/i.test(labelText + ' ' + instructions)) {
    return 'optional';
  }
  return 'unknown';
}

function extractSectionContext(el: Element): string {
  const fs = el.closest('fieldset');
  const legend = fs ? cleanText(fs.querySelector('legend')?.textContent, 100) : '';
  if (legend && ownControlCount(fs!) > 1) return legend;

  const repeatHost = el.closest('[data-repeat-index], .repeat-block, rec-tabular-component, [data-automation-id*="workExperience"], [data-automation-id*="education"]');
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

  const section = el.closest('section, [role="dialog"], rec-tabular-component, .cw-section, .application-section, .w-slide');
  if (section) {
    const h = section.querySelector('h1, h2, h3, [role="heading"]');
    const hTxt = readCleanHeadingOrLabel(h || section);
    if (h && hTxt && hTxt.length <= 100) return hTxt;
  }

  return '';
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10
};

function parseCountToken(tok: string): number | undefined {
  const lower = tok.toLowerCase();
  if (/^\d+$/.test(lower)) return Number(lower);
  return NUMBER_WORDS[lower];
}

function extractGroupInstructions(container: Element | null, inputs: Element[]): string {
  if (!container) return '';
  const parts: string[] = [];
  for (const el of container.querySelectorAll('p, small, [class*="help"], [class*="hint"], [class*="description"], .caption')) {
    if (inputs.some(inp => el.contains(inp))) continue;
    if (el.querySelector('input, select, textarea, label, legend, h1, h2, h3, h4, [role="heading"]')) continue;
    const t = cleanText(el.textContent, MAX_INSTRUCTIONS_LEN);
    if (t && !parts.includes(t)) parts.push(t);
  }
  return cleanText(parts.join(' '), MAX_INSTRUCTIONS_LEN);
}

function extractLimits(el: Element, text: string): QuestionLimits {
  const limits: QuestionLimits = {};
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.maxLength > 0) limits.maxLength = el.maxLength;
    if (el.minLength > 0) limits.minLength = el.minLength;
  }
  const wordMatch = text.match(/\b(?:max(?:imum)?|up to|limit(?: of)?|no more than)\s*[:\-]?\s*(\d{1,5})\s+words?\b/i)
    || text.match(/\b(\d{1,5})[\s-]+word\s+limit\b/i);
  if (wordMatch) limits.wordLimit = Number(wordMatch[1]);
  const charMatch = text.match(/\b(?:max(?:imum)?|up to|limit(?: of)?|no more than)\s*[:\-]?\s*(\d{1,6})\s+(?:characters?|chars?)\b/i)
    || text.match(/\b(\d{1,6})[\s-]+char(?:acter)?\s+limit\b/i);
  if (charMatch) limits.charLimit = Number(charMatch[1]);

  const numPat = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)';
  const rangeMatch = text.match(new RegExp(`\\b(?:choose|select|pick)\\s+${numPat}\\s*(?:-|to|–)\\s*${numPat}\\b`, 'i'));
  if (rangeMatch) {
    const lo = parseCountToken(rangeMatch[1]);
    const hi = parseCountToken(rangeMatch[2]);
    if (lo !== undefined) limits.minSelect = lo;
    if (hi !== undefined) limits.maxSelect = hi;
  }
  const maxMatch = text.match(new RegExp(`\\b(?:choose|select|pick|check)\\s+(?:your\\s+)?(?:top|up\\s+to|at\\s+most|no\\s+more\\s+than|max(?:imum)?(?:\\s+of)?)\\s+${numPat}\\b`, 'i'))
    || text.match(new RegExp(`\\b(?:max(?:imum)?|at\\s+most|up\\s+to)\\s+${numPat}\\s+(?:options?|choices?|items?|selections?|skills?|answers?)\\b`, 'i'));
  if (maxMatch) {
    const n = parseCountToken(maxMatch[1]);
    if (n !== undefined) limits.maxSelect = n;
  }
  const minMatch = text.match(new RegExp(`\\b(?:choose|select|pick|check)\\s+(?:at\\s+least|min(?:imum)?(?:\\s+of)?)\\s+${numPat}\\b`, 'i'))
    || text.match(new RegExp(`\\b(?:at\\s+least|min(?:imum)?)\\s+${numPat}\\s+(?:options?|choices?|items?|selections?|skills?|answers?)\\b`, 'i'));
  if (minMatch) {
    const n = parseCountToken(minMatch[1]);
    if (n !== undefined) limits.minSelect = n;
  }
  const exactMatch = text.match(new RegExp(`\\b(?:choose|select|pick)\\s+exactly\\s+${numPat}\\b`, 'i'));
  if(!maxMatch&&!exactMatch){
    const top=text.match(/\btop[ -]+(\d+|one|two|three|four|five)\b/i);
    if(top)limits.exactSelect=parseCountToken(top[1]);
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

function extractValidation(el: Element): QuestionValidation {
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

function isRatingScale(options: string[]): boolean {
  if (options.length < 3 || options.length > 11) return false;
  return options.every((o, i) => {
    const n = Number(o.trim());
    return Number.isInteger(n) && (i === 0 ? n === 0 || n === 1 : n === Number(options[i - 1].trim()) + 1);
  });
}

function inferQuestionType(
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

function answerStateForControl(el: Element, targets: Element[], adapter?: WidgetAdapter): {
  state: 'empty' | 'has-value' | 'unknown';
  currentValue?: string;
} {
  if((el instanceof HTMLButtonElement||el.getAttribute('role')==='button') && /\b(?:add|upload|attach)\s+(?:a\s+)?file\b/i.test(cleanText(el.textContent||el.getAttribute('aria-label')))){
    const host=el.closest('[role="listitem"], [data-question-id], .question-card, .form-field');
    const receipt=host?.querySelector('[data-uploaded-file], .uploaded-file, [class*="upload-success"]');
    if(receipt)return {state:'has-value',currentValue:cleanText(receipt.textContent,120)||'File attached'};
    return {state:'empty'};
  }
  if (isSensitiveControl(el)) return { state: 'unknown' };
  if (adapter === 'zoho-skills') {
    const chips = Array.from(
      el.closest('rec-skills-component, skills-tag')?.querySelectorAll('.skill-chip, .skillset-tag-item, lyte-chip') || []
    )
      .map(c => cleanText(c.textContent, 80))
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
      const checked = targets.find(x => x instanceof HTMLInputElement && x.checked) as HTMLInputElement | undefined;
      if (!checked) return { state: 'empty' };
      const label = checked.labels?.[0]?.textContent || checked.value;
      return { state: 'has-value', currentValue: cleanText(label, 120) || undefined };
    }
    if (t === 'checkbox') {
      if (targets.length > 1) {
        const checked = targets.filter(x => x instanceof HTMLInputElement && x.checked) as HTMLInputElement[];
        if (!checked.length) return { state: 'empty' };
        const vals = checked.map(c => cleanText(c.labels?.[0]?.textContent || c.value, 120)).filter(Boolean);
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
        .filter(o => o.value.trim().length > 0 && !o.disabled && !PLACEHOLDER_OPTION_RE.test(cleanText(o.textContent)))
        .map(o => cleanText(o.textContent || o.value, 80));
      return vals.length ? { state: 'has-value', currentValue: vals.join(', ') } : { state: 'empty' };
    }
    const opt = el.selectedOptions[0];
    const txt = optionLabel(opt?.textContent,opt?.value);
    const ok = !!opt && opt.value.trim().length > 0 && !opt.disabled && !PLACEHOLDER_OPTION_RE.test(txt);
    return ok ? { state: 'has-value', currentValue: txt } : { state: 'empty' };
  }
  if (adapter === 'aria-radiogroup') {
    const c = targets.find(r => r.getAttribute('aria-checked') === 'true');
    return c ? { state: 'has-value', currentValue: ariaOptionText(c) } : { state: 'empty' };
  }
  if (adapter === 'aria-checkbox' || adapter === 'aria-checkbox-group') {
    const c = targets.filter(r => r.getAttribute('aria-checked') === 'true');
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
    const raw = cleanText(el.textContent);
    return raw ? { state: 'has-value', currentValue: raw } : { state: 'empty' };
  }
  return { state: 'unknown' };
}

function autofillCompat(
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
  if (['text', 'textarea', 'email', 'phone', 'url', 'number', 'date', 'month', 'time', 'select', 'radio', 'checkbox', 'file'].includes(qType)) {
    return 'supported';
  }
  return 'manual-copy';
}

function detectRepeatInfo(el: Element, doc: Document): { isRepeated: boolean; repeatIndex?: number } {
  const repeatedHost = el.closest('rec-tabular-component, [data-automation-id*="workExperience"], [data-automation-id*="education"], [data-repeat-index], [class*="repeat"]');
  if (!repeatedHost) return { isRepeated: false };
  const idxAttr = repeatedHost.getAttribute('data-repeat-index');
  if (idxAttr && /^\d+$/.test(idxAttr)) return { isRepeated: true, repeatIndex: Number(idxAttr) + 1 };
  const siblings = Array.from(doc.querySelectorAll(repeatedHost.tagName)).filter(
    s => s.className === repeatedHost.className && s.parentElement === repeatedHost.parentElement
  );
  if (siblings.length > 1) return { isRepeated: true, repeatIndex: siblings.indexOf(repeatedHost) + 1 };
  return { isRepeated: true, repeatIndex: 1 };
}

function consolidateLabels(candidates: LabelCandidate[]): {
  text: string;
  rawText: string;
  source: RawFieldDescriptor['labelSource'];
  strategies: ExtractionStrategy[];
  evidence: string[];
  certainty: ExtractionCertainty;
  uncertainCandidates?: string[];
  duplicatesMerged: number;
} {
  if (!candidates.length) {
    return {
      text: '',
      rawText: '',
      source: 'none',
      strategies: [],
      evidence: ['no associated label found'],
      certainty: 'unresolved',
      duplicatesMerged: 0
    };
  }
  const byNorm = new Map<string, { best: LabelCandidate; strategies: Set<ExtractionStrategy>; evidence: string[]; count: number }>();
  for (const c of candidates) {
    const key = normalizeQuestionText(c.text);
    if (!key) continue;
    const prev = byNorm.get(key);
    if (!prev) {
      byNorm.set(key, { best: c, strategies: new Set([c.strategy]), evidence: [c.evidence], count: 1 });
    } else {
      prev.count++;
      prev.strategies.add(c.strategy);
      if (!prev.evidence.includes(c.evidence)) prev.evidence.push(c.evidence);
      if (c.score > prev.best.score) prev.best = c;
    }
  }
  const ranked = [...byNorm.values()].sort((a, b) => b.best.score - a.best.score);
  const top = ranked[0];
  if (!top) {
    return {
      text: '',
      rawText: '',
      source: 'none',
      strategies: [],
      evidence: ['no usable label text'],
      certainty: 'unresolved',
      duplicatesMerged: 0
    };
  }
  const runnerUp = ranked[1];
  const closeTie = runnerUp && top.best.score - runnerUp.best.score <= 8 && top.best.score < 90;
  const certainty: ExtractionCertainty =
    top.best.score >= 60 && !closeTie ? 'clear' : top.best.score >= 30 ? 'uncertain' : 'unresolved';

  return {
    text: stripTrailingMarkers(top.best.text),
    rawText: top.best.text,
    source: top.best.source,
    strategies: [...top.strategies],
    evidence: top.evidence,
    certainty,
    uncertainCandidates: closeTie ? ranked.slice(1, 3).map(r => stripTrailingMarkers(r.best.text)) : undefined,
    duplicatesMerged: candidates.length - ranked.length
  };
}

/** Strategy E: text-first fallback for visible application prompts without detected controls. */
function extractTextFallbackCandidates(
  doc: Document,
  win: Window,
  roots: Array<Document | ShadowRoot>,
  matchedNorms: Set<string>,
  frameId: number,
  frameUrl: string,
  documentId: string,
  startOrder: number
): UniversalQuestion[] {
  const candidates: UniversalQuestion[] = [];
  const seen = new Set<string>(matchedNorms);
  const nodes = qAll(roots, 'p, li, h2, h3, h4, h5, label, dt, div, span');
  let order = startOrder;

  for (const node of nodes) {
    if (candidates.length >= 25) break;
    if (node.closest('nav, footer, script, style, noscript, [data-applypilot-indicator], [role="option"], [role="radio"], [role="checkbox"], [role="menu"]')) continue;
    if (node.querySelector('input, textarea, select, [role="radiogroup"], [role="listbox"], button, a')) continue;
    if (node.children.length > 2) continue;
    if (!isRenderedVisible(node, win)) continue;

    const raw = cleanText(node.textContent, 220);
    if (raw.length < 4 || raw.length > 200) continue;
    const isInterrogative = raw.endsWith('?') && raw.length >= 8;
    const hasPromptCue = TEXT_PROMPT_CUE_RE.test(stripTrailingMarkers(raw));
    if (!isInterrogative && !hasPromptCue) continue;
    if (NON_LABEL_UI_RE.test(stripTrailingMarkers(raw))) continue;
    if (SENSITIVE_NAME_RE.test(raw)) continue;

    const norm = normalizeQuestionText(raw);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);

    candidates.push({
      id: `${documentId}:text:${order}`,
      order: order++,
      originalText: stripTrailingMarkers(raw),
      normalizedText: norm,
      questionType: 'open-prompt',
      options: [],
      required: /\*\s*$|\(\s*required\s*\)/i.test(raw) ? 'required' : /\(\s*optional\s*\)/i.test(raw) ? 'optional' : 'unknown',
      instructions: '',
      sectionContext: extractSectionContext(node),
      validation: {},
      limits: extractLimits(node, raw),
      hasControl: false,
      frameId,
      frameUrl,
      documentId,
      strategies: ['text-fallback'],
      evidence: [isInterrogative ? 'interrogative visible prompt without matched control' : 'application prompt cue without matched control'],
      certainty: 'uncertain',
      answerState: 'unknown',
      autofillStatus: 'no-control'
    });
  }
  return candidates;
}

export interface UniversalExtractOptions {
  sessionId?: string;
  frameId?: number;
  scanMode?: 'full' | 'incremental';
  incrementalRescans?: number;
  preferredRegionId?: string;
  checkSubmission?: boolean;
}

/**
 * Pure, read-only, framework-independent universal question extractor.
 * Never filters out questions based on portal recognition or autofill support.
 */
export function extractUniversalDocument(
  doc: Document,
  opts: UniversalExtractOptions = {}
): UniversalExtractionResult {
  const start = performance.now();
  const win = doc.defaultView || window;
  const frameId = opts.frameId ?? 0;
  const frameUrl = doc.location?.href || '';
  const documentId = `${docEpoch}-f${frameId}`;
  const sessionId = opts.sessionId || `${documentId}-${Date.now()}`;

  clearUniversalLocators();
  const { roots, shadowRootsTraversed, inaccessibleComponents } = walkDocumentRoots(doc);
  const { activeRegion, regions, activeElement: activeRegionEl } = discoverApplicationRegions(
    doc,
    win,
    roots,
    opts.preferredRegionId
  );
  const isInActiveRegion = (el: Element): boolean => {
    if (!activeRegionEl) return true;
    return activeRegionEl.contains(el);
  };
  const strategiesUsed = new Set<ExtractionStrategy>();
  const limitations: string[] = [];
  let duplicatesMerged = 0;
  let sensitiveControlsExcluded = 0;
  const sensitiveMeta: Array<{ label: string; kind: 'password' | 'verification' }> = [];
  let nativeControlsDiscovered = 0;
  let customControlsDiscovered = 0;

  const forms = qAll(roots, 'form');
  const claimed = new Set<Element>();
  const rawRecords: Array<{
    anchor: Element;
    targets: Element[];
    question: UniversalQuestion;
    detected?: DetectedField;
  }> = [];

  // Helper for recording questions cleanly.
  const pushRecord = (
    anchor: Element,
    targets: Element[],
    q: UniversalQuestion,
    detected?: DetectedField
  ) => {
    rawRecords.push({ anchor, targets, question: q, detected });
    if (q.controlKey) {
      elementLocators.set(q.controlKey, targets);
      if (q.widgetAdapter) widgetAdapters.set(q.controlKey, q.widgetAdapter);
    }
    for (const s of q.strategies) strategiesUsed.add(s);
  };

  // --- Matrix / Grid Detection (part of Strategy D) ---
  try {
    for (const table of qAll(roots, 'table, [role="grid"]')) {
      if (!isRenderedVisible(table, win)) continue;
      const rows = Array.from(table.querySelectorAll('tr, [role="row"]'));
      if (rows.length < 3) continue;
      const headerCells = Array.from(rows[0].querySelectorAll('th, [role="columnheader"], td')).slice(1);
      const colHeaders = headerCells.map(c => cleanText(c.textContent, 60)).filter(Boolean);
      if (colHeaders.length < 2) continue;

      const matrixSubs: QuestionSubField[] = [];
      const allMatrixTargets: Element[] = [];
      const rowAnswered: boolean[] = [];
      const rowAnswers: string[] = [];
      for (const row of rows.slice(1)) {
        const radios = Array.from(row.querySelectorAll('input[type="radio"], [role="radio"], input[type="checkbox"], [role="checkbox"]'));
        if (radios.length < 2) continue;
        const rowHead = row.querySelector('th, [role="rowheader"], td');
        const rowLabel = cleanText(rowHead?.textContent, 120);
        if (!rowLabel) continue;
        const isCheckbox = radios[0].getAttribute('role') === 'checkbox' || (radios[0] instanceof HTMLInputElement && radios[0].type === 'checkbox');
        const selected=radios.filter(r => (r instanceof HTMLInputElement && r.checked) || r.getAttribute('aria-checked') === 'true');
        rowAnswered.push(selected.length > 0);
        const selectedLabels=selected.map(r=>{
          const index=radios.indexOf(r);
          return colHeaders[index]||cleanText(r.getAttribute('aria-label') || (r instanceof HTMLInputElement ? r.value : r.textContent), 80);
        });
        if(selectedLabels.length)rowAnswers.push(`${rowLabel}: ${selectedLabels.join(', ')}`);
        matrixSubs.push({
          label: rowLabel,
          questionType: isCheckbox ? 'checkbox-group' : 'radio',
          options: colHeaders,
          required: radios.some(r => (r instanceof HTMLInputElement && r.required) || r.getAttribute('aria-required') === 'true') ? 'required' : 'unknown',
          currentValue: selectedLabels.join(', ') || undefined
        });
        for (const r of radios) {
          allMatrixTargets.push(r);
        }
      }
      if (matrixSubs.length >= 2) {
        for(const r of allMatrixTargets)claimed.add(r);
        const key = stableKey(table);
        const exp = explicitLabelCandidates(table, doc);
        const str = structuralLabelCandidates(table, doc);
        const cons = consolidateLabels([...exp.candidates, ...str.candidates]);
        duplicatesMerged += cons.duplicatesMerged;
        customControlsDiscovered += matrixSubs.length;
        const caption = cleanText(table.querySelector('caption')?.textContent, 120);
        const label = caption || cons.text || 'Matrix question';
        pushRecord(table, allMatrixTargets, {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: label,
          normalizedText: normalizeQuestionText(label),
          questionType: 'matrix',
          options: colHeaders,
          required: matrixSubs.some(s => s.required === 'required') ? 'required' : 'unknown',
          instructions: exp.instructions || str.instructions,
          sectionContext: extractSectionContext(table),
          validation: {},
          limits: {},
          hasControl: true,
          controlTag: table.tagName.toLowerCase(),
          controlKey: key,
          frameId,
          frameUrl,
          documentId,
          strategies: [...new Set<ExtractionStrategy>(['grouped-extraction', ...cons.strategies])],
          evidence: [...cons.evidence, `matrix with ${matrixSubs.length} rows × ${colHeaders.length} columns`],
          certainty: cons.text ? 'clear' : 'uncertain',
          answerState: rowAnswered.every(Boolean) ? 'has-value' : 'empty',
          currentValue: rowAnswers.join('; ') || undefined,
          autofillStatus: 'manual-copy',
          subFields: matrixSubs
        });
      }
    }
  } catch (e) {
    limitations.push(`Matrix extraction skipped: ${e instanceof Error ? e.message : String(e)}`);
  }

  const auxiliaryOwners=new Map<HTMLInputElement|HTMLTextAreaElement,Element>();
  for(const candidate of qAll(roots,'input:not([type]), input[type="text"], input[type="search"], textarea')){
    const owner=auxiliaryChoiceOwner(candidate);
    if(owner&&(candidate instanceof HTMLInputElement||candidate instanceof HTMLTextAreaElement)&&!isSensitiveControl(candidate))auxiliaryOwners.set(candidate,owner);
  }
  // --- Strategy D: Widget & ARIA Groups (domain-independent!) ---
  try {
    const widgetDiscovery = discoverWidgets(
      doc,
      win,
      'generic',
      forms,
      isRenderedVisible,
      (el, d) => {
        const e = explicitLabelCandidates(el, d);
        const s = structuralLabelCandidates(el, d);
        const sp = spatialLabelCandidates(el, win);
        const cons = consolidateLabels([...e.candidates, ...s.candidates, ...sp]);
        return { label: cons.text, source: cons.source };
      }
    );
    for (const c of widgetDiscovery.claimedElements) claimed.add(c);

    for (const w of widgetDiscovery.widgets) {
      if (isSensitiveControl(w.element)) {
        sensitiveControlsExcluded++;
        continue;
      }
      if (!isInActiveRegion(w.element)) continue;
      const exp = explicitLabelCandidates(w.element, doc);
      const str = structuralLabelCandidates(w.element, doc);
      const sp = spatialLabelCandidates(w.element, win);
      const seed: LabelCandidate[] = w.label && isUsableLabel(w.label)
        ? [{ text: w.label, strategy: w.labelSource === 'aria-labelledby' || w.labelSource === 'aria-label' ? 'explicit-association' : 'structural-association', evidence: `widget ${w.labelSource}`, source: w.labelSource, score: 85 }]
        : [];
      const grouped=w.adapter==='aria-radiogroup'||w.adapter==='aria-checkbox-group';
      const card=w.element.closest('[role="listitem"],fieldset,[data-question-id]')||w.element;
      const heading=grouped?questionHeadingIn(card,w.targets[0]):null;
      if(heading)seed.unshift({text:readCleanHeadingOrLabel(heading),strategy:'grouped-extraction',source:'wrapping-label',score:115,evidence:'Shared choice heading'});
      const cons = consolidateLabels([...seed, ...exp.candidates, ...str.candidates, ...sp]);
      if (cons.text && SENSITIVE_NAME_RE.test(cons.text)) {
        sensitiveControlsExcluded++;
        continue;
      }
      customControlsDiscovered++;
      duplicatesMerged += cons.duplicatesMerged;

      const options = (w.options || []).map(o=>optionLabel(o)).filter(o => o&&!PLACEHOLDER_OPTION_RE.test(o)).slice(0, MAX_OPTIONS);
      const qType = inferQuestionType(w.tag, w.type, w.role, options, w.adapter, false);
      const instructions = exp.instructions || (grouped&&extractGroupInstructions(card,w.targets)) || str.instructions;
      const limits=extractLimits(w.element,cons.text+' '+instructions);
      const req = w.required||card.getAttribute('aria-required')==='true'?'required':detectRequired(w.element, card, cons.rawText || w.label, instructions);
      const ans = answerStateForControl(w.element, w.targets, w.adapter);
      const details=[...auxiliaryOwners].filter(([,owner])=>w.targets.includes(owner));
      for(const [aux,owner] of details)if(owner.getAttribute('aria-checked')==='true'){
        if(aux.value.trim())ans.currentValue+=' — '+aux.value.trim();
        else ans.state='empty';
      }
      const repeat = detectRepeatInfo(w.element, doc);
      const key = stableKey(w.element);

      const rawDesc: RawFieldDescriptor = {
        key,
        tag: w.tag,
        type: w.type,
        role: w.role,
        label: cons.text || w.label,
        labelSource: cons.source,
        name: w.name,
        id: w.id,
        autocomplete: '',
        placeholder: '',
        required: req === 'required',
        multiple: w.multiple,
        limits, instructions, options,
        currentValue: ans.currentValue,
        existingValue: ans.state === 'has-value',
        isCustomWidget: !!w.isCustomWidget,
        widgetAdapter: w.adapter,
        formIndex: w.formIndex
      };
      const detected = classifyField(rawDesc);

      pushRecord(
        w.element,
        w.targets,
        {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: cons.text || w.label || 'Unlabeled field',
          normalizedText: normalizeQuestionText(cons.text || w.label),
          questionType: qType,
          options,
          required: req,
          multiple: w.multiple,
          isConsent: detected.canonical === 'consent' || undefined,
          instructions,
          sectionContext: extractSectionContext(w.element),
          validation: {},
          limits,
          subFields:details.length?details.map(([aux])=>({label:optionLabel(aux.getAttribute('aria-label'),aux.placeholder)||'Other response',questionType:'text',controlKey:stableKey(aux),required:aux.required?'required':'optional',currentValue:aux.value||undefined})):undefined,
          hasControl: true,
          controlTag: w.tag,
          controlType: w.type,
          controlRole: w.role,
          controlKey: key,
          widgetAdapter: w.adapter,
          frameId,
          frameUrl,
          documentId,
          strategies: [...new Set<ExtractionStrategy>([
            ...(w.targets.length > 1 || qType === 'rating-scale' || qType === 'radio' || qType === 'checkbox-group' ? ['grouped-extraction' as const] : []),
            ...cons.strategies
          ])],
          evidence: cons.evidence,
          certainty: cons.text
            ? cons.certainty
            : detected.status === 'recognized' && detected.reason.startsWith('autocomplete="')
              ? 'clear'
              : 'unresolved',
          answerState: ans.state,
          currentValue: ans.currentValue,
          autofillStatus: autofillCompat(qType, true, w.adapter, !!w.isCustomWidget),
          isRepeatedGroup: repeat.isRepeated || undefined,
          repeatIndex: repeat.repeatIndex,
          canonical: detected.canonical,
          uncertainCandidates: cons.uncertainCandidates
        },
        detected
      );
    }
  } catch (e) {
    limitations.push(`Widget extraction partial: ${e instanceof Error ? e.message : String(e)}`);
  }

  // --- Strategy D (cont.): ARIA toggle-button groups (e.g. Yes/No <button aria-pressed>) ---
  try {
    for (const grp of qAll(roots, '[role="group"]')) {
      if (!isRenderedVisible(grp, win)) continue;
      const hasVisibleNative = Array.from(
        grp.querySelectorAll('input:not([type="hidden"]), textarea, select, [role="radio"], [role="checkbox"]')
      ).some(c => isRenderedVisible(c, win));
      if (hasVisibleNative) continue;
      const buttons = Array.from(grp.querySelectorAll('button')).filter(
        b => isRenderedVisible(b, win) && b.hasAttribute('aria-pressed')
      );
      if (buttons.length < 2 || buttons.length > 8) continue;
      const options = buttons.map(b => cleanText(b.textContent, 80)).filter(Boolean);
      if (options.length < 2) continue;

      const exp = explicitLabelCandidates(grp, doc);
      const str = structuralLabelCandidates(grp, doc);
      const sp = spatialLabelCandidates(grp, win);
      const cons = consolidateLabels([...exp.candidates, ...str.candidates, ...sp]);
      if (cons.text && SENSITIVE_NAME_RE.test(cons.text)) {
        sensitiveControlsExcluded++;
        continue;
      }
      duplicatesMerged += cons.duplicatesMerged;
      customControlsDiscovered++;
      const selected = buttons.find(b => b.getAttribute('aria-pressed') === 'true');
      const key = stableKey(grp);
      const instructions = exp.instructions || str.instructions || extractGroupInstructions(grp, buttons);
      const req = detectRequired(grp, grp.closest('[class*="fieldEntry"], .question-card, .application-question, fieldset'), cons.rawText, instructions);

      pushRecord(grp, buttons, {
        id: `${documentId}:${key}`,
        order: rawRecords.length,
        originalText: cons.text || 'Unresolved toggle group',
        normalizedText: normalizeQuestionText(cons.text),
        questionType: isRatingScale(options) ? 'rating-scale' : 'radio',
        options,
        required: req,
        instructions,
        sectionContext: extractSectionContext(grp),
        validation: {},
        limits: {},
        hasControl: true,
        controlTag: grp.tagName.toLowerCase(),
        controlRole: 'group',
        controlKey: key,
        frameId,
        frameUrl,
        documentId,
        strategies: [...new Set<ExtractionStrategy>(['grouped-extraction', ...cons.strategies])],
        evidence: [...cons.evidence, `toggle button group (${buttons.length} aria-pressed buttons)`],
        certainty: cons.text ? cons.certainty : 'unresolved',
        answerState: selected ? 'has-value' : 'empty',
        currentValue: selected ? cleanText(selected.textContent, 80) : undefined,
        autofillStatus: 'manual-copy',
        uncertainCandidates: cons.uncertainCandidates
      });
    }
  } catch (e) {
    limitations.push(`Toggle-group extraction partial: ${e instanceof Error ? e.message : String(e)}`);
  }

  // --- Native & Remaining Custom Controls (Strategies A, B, C, D) ---
  const controlSelector =
    'input, textarea, select, [role="combobox"], [role="listbox"], [role="textbox"], [role="spinbutton"], [contenteditable="true"], [contenteditable=""]';
  const radioGroups = new Map<string, { inputs: HTMLInputElement[]; container:Element|null; formIndex: number }>();
  const checkboxGroups = new Map<string, { inputs: HTMLInputElement[]; container: Element; formIndex: number }>();

  try {
    for (const el of qAll(roots, controlSelector)) {
      if (claimed.has(el)) continue;
      if(auxiliaryOwners.has(el as HTMLInputElement))continue;
      if (isExcludedUiControl(el)) continue;
      if (isSensitiveControl(el)) {
        sensitiveControlsExcluded++;
        if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'password' && isRenderedVisible(el, win)) {
          const lbl = cleanText(explicitLabelCandidates(el, doc).candidates[0]?.text || 'Password', 80);
          sensitiveMeta.push({ label: isGeneratedIdLabel(lbl) ? 'Password' : stripTrailingMarkers(lbl), kind: 'password' });
        } else if (el.closest('rec-captcha-component, .g-recaptcha, .h-captcha, .cf-turnstile') && isRenderedVisible(el, win)) {
          if (!sensitiveMeta.some(m => m.kind === 'verification')) {
            sensitiveMeta.push({ label: 'Verification check', kind: 'verification' });
          }
        }
        continue;
      }
      if (el instanceof HTMLInputElement && el.disabled) continue;
      if (el instanceof HTMLTextAreaElement && el.disabled) continue;
      if (el instanceof HTMLSelectElement && el.disabled) continue;
      if (!isRenderedVisible(el, win)) continue;
      if (!isInActiveRegion(el)) continue;

      const isNative = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
      if (isNative) nativeControlsDiscovered++;
      else customControlsDiscovered++;

      const form = el.closest('form');
      const formIndex = form ? forms.indexOf(form) : -1;

      if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'radio' && (el.name||choiceBoundary(el,'radio'))) {
        const boundary=choiceBoundary(el,'radio');
        const gKey = boundary?`boundary:${stableKey(boundary)}`:`name:${formIndex}:${el.name}`;
        const prev = radioGroups.get(gKey);
        if (prev) prev.inputs.push(el);
        else radioGroups.set(gKey, { inputs: [el], container:boundary, formIndex });
        continue;
      }

      if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'checkbox') {
        const boundary=choiceBoundary(el,'checkbox');
        if(boundary){
          const gKey=`boundary:${stableKey(boundary)}`;
          const prev=checkboxGroups.get(gKey);
          if(prev)prev.inputs.push(el);
          else checkboxGroups.set(gKey,{inputs:[el],container:boundary,formIndex});
          continue;
        }
        if (el.name) {
          const scopeRoot = form || doc;
          const sameName = scopeRoot.querySelectorAll(`input[type="checkbox"][name="${CSS.escape(el.name)}"]`);
          if (sameName.length >= 2) {
            const gKey = `name:${formIndex}:${el.name}`;
            const prev = checkboxGroups.get(gKey);
            if (prev) prev.inputs.push(el);
            else {
              let common: Element = el.parentElement || el;
              while (common.parentElement && common.parentElement !== doc.body && common.querySelectorAll(`input[type="checkbox"][name="${CSS.escape(el.name)}"]`).length < sameName.length) {
                common = common.parentElement;
              }
              checkboxGroups.set(gKey, { inputs: [el], container: common, formIndex });
            }
            continue;
          }
        }
        const fs = el.closest('fieldset, [role="group"], [role="listitem"], [id*="Wrapper"], .form-group, li.application-question, [data-question-id], td');
        if (fs && fs.querySelectorAll('input[type="checkbox"]').length >= 2) {
          const otherControls = Array.from(
            fs.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"]), textarea, select')
          ).filter(c => !auxiliaryOwners.has(c as HTMLInputElement));
          if (otherControls.length === 0) {
            const gKey = stableKey(fs);
            const prev = checkboxGroups.get(gKey);
            if (prev) prev.inputs.push(el);
            else checkboxGroups.set(gKey, { inputs: [el], container: fs, formIndex });
            continue;
          }
        }
        // Fallback: climb up to a nearest wrapper that owns >= 2 checkboxes, no unrelated inputs, and a shared heading.
        let anc = el.parentElement;
        let groupedAnc: Element | null = null;
        for (let depth = 0; depth < 3 && anc && anc !== doc.body && anc.tagName !== 'FORM' && anc.tagName !== 'MAIN' && anc.tagName !== 'DIALOG'; depth++, anc = anc.parentElement) {
          const cbs = anc.querySelectorAll('input[type="checkbox"]');
          if (cbs.length >= 2) {
            const otherControls = Array.from(
              anc.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"]), textarea, select')
            ).filter(c => !auxiliaryOwners.has(c as HTMLInputElement));
            if (otherControls.length === 0 && questionHeadingIn(anc, el)) {
              groupedAnc = anc;
            }
            break;
          }
        }
        if (groupedAnc) {
          const gKey = `anc:${stableKey(groupedAnc)}`;
          const prev = checkboxGroups.get(gKey);
          if (prev) prev.inputs.push(el);
          else checkboxGroups.set(gKey, { inputs: [el], container: groupedAnc, formIndex });
          continue;
        }
      }

      const tag = el.tagName.toLowerCase();
      const type = el instanceof HTMLInputElement ? (el.type || 'text').toLowerCase() : tag;
      const role = el.getAttribute('role') || undefined;
      const isCE = el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === '';
      let adapter: WidgetAdapter | undefined;
      if (el instanceof HTMLInputElement && el.closest('lyte-autocomplete')) adapter = 'zoho-autocomplete';
      else if (el instanceof HTMLInputElement && el.closest('rec-skills-component, skills-tag')) adapter = 'zoho-skills';
      else if (
        role === 'combobox' &&
        !el.closest('.select2-container, lyte-dropdown') &&
        (el.hasAttribute('aria-controls') || el.hasAttribute('aria-owns'))
      ) {
        adapter = 'generic-combobox';
      } else if (isCE) {
        adapter = 'contenteditable';
      }

      const isCustomUnadapted = !adapter && !isNative && (!!role || isCE);
      const exp = explicitLabelCandidates(el, doc);
      const str = structuralLabelCandidates(el, doc);
      const sp = spatialLabelCandidates(el, win);
      const cons = consolidateLabels([...exp.candidates, ...str.candidates, ...sp]);
      // Re-check resolved label text so payment/SSN/secret fields are excluded even with obfuscated attributes.
      if (cons.text && SENSITIVE_NAME_RE.test(cons.text)) {
        sensitiveControlsExcluded++;
        continue;
      }
      duplicatesMerged += cons.duplicatesMerged;

      const options =
        el instanceof HTMLSelectElement
          ? Array.from(el.options)
              .filter(o => !o.disabled && o.value.trim() !== '')
              .map(o => optionLabel(o.textContent,o.value))
              .filter(t => t && !PLACEHOLDER_OPTION_RE.test(t))
              .slice(0, MAX_OPTIONS)
          : [];
      const isMultiple = el instanceof HTMLSelectElement ? el.multiple : false;
      const instructions = exp.instructions || str.instructions;
      const req = detectRequired(el, el.closest('.crc-form-row, .form-group, [role="listitem"], fieldset'), cons.rawText, instructions);
      const qType = inferQuestionType(tag, type, role, options, adapter, isCE);
      const ans = answerStateForControl(el, [el], adapter);
      const repeat = detectRepeatInfo(el, doc);
      const key = stableKey(el);
      const fieldLimits = extractLimits(el, `${cons.text} ${instructions}`);

      const rawDesc: RawFieldDescriptor = {
        key,
        tag,
        type,
        role,
        label: cons.text,
        labelSource: cons.source,
        name: el.getAttribute('name') || '',
        id: el.id || '',
        autocomplete: el.getAttribute('autocomplete') || '',
        placeholder: el.getAttribute('placeholder') || '',
        required: req === 'required',
        multiple: isMultiple || undefined,
        accept: el instanceof HTMLInputElement && type === 'file' ? el.accept || undefined : undefined,
        maxLength: (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.maxLength > 0 ? el.maxLength : undefined,
        options: options.length ? options : undefined,
        instructions: instructions || undefined,
        limits: Object.keys(fieldLimits).length ? fieldLimits : undefined,
        currentValue: ans.currentValue,
        existingValue: ans.state === 'has-value',
        isCustomWidget: isCustomUnadapted,
        widgetAdapter: adapter,
        formIndex
      };
      const detected = classifyField(rawDesc);

      pushRecord(
        el,
        [el],
        {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: cons.text || 'Unlabeled field',
          normalizedText: normalizeQuestionText(cons.text),
          questionType: qType,
          options,
          required: req,
          multiple: isMultiple || undefined,
          isConsent: detected.canonical === 'consent' || undefined,
          instructions,
          sectionContext: extractSectionContext(el),
          validation: extractValidation(el),
          limits: extractLimits(el, `${cons.text} ${instructions}`),
          hasControl: true,
          controlTag: tag,
          controlType: type,
          controlRole: role,
          controlKey: key,
          widgetAdapter: adapter,
          frameId,
          frameUrl,
          documentId,
          strategies: cons.strategies,
          evidence: cons.evidence,
          certainty: cons.text
            ? cons.certainty
            : detected.status === 'recognized' && detected.reason.startsWith('autocomplete="')
              ? 'clear'
              : 'unresolved',
          answerState: ans.state,
          currentValue: ans.currentValue,
          autofillStatus: autofillCompat(qType, true, adapter, isCustomUnadapted),
          isRepeatedGroup: repeat.isRepeated || undefined,
          repeatIndex: repeat.repeatIndex,
          canonical: detected.canonical,
          uncertainCandidates: cons.uncertainCandidates
        },
        detected
      );
    }

    // Native radio groups
    for (const [, group] of radioGroups) {
      const first = group.inputs[0];
      const fs = group.container||first.closest('fieldset, [role="group"]');
      const heading=fs?questionHeadingIn(fs,first):null;
      const headingText=heading?readCleanHeadingOrLabel(heading):'';
      const exp = fs ? explicitLabelCandidates(fs, doc) : { candidates: [], instructions: '' };
      const str = structuralLabelCandidates(fs || first, doc);
      const sp = spatialLabelCandidates(fs || first, win);
      const seed: LabelCandidate[] = headingText
        ? [{ text: headingText, strategy: 'grouped-extraction', evidence: 'shared question heading', source: heading?.tagName==='LEGEND'?'legend':'wrapping-label', score: 104 }]
        : [];
      const cons = consolidateLabels([...seed, ...exp.candidates, ...str.candidates, ...sp]);
      duplicatesMerged += cons.duplicatesMerged;

      const options = group.inputs
        .map(inp => {
          const e = explicitLabelCandidates(inp, doc);
          return optionLabel(e.candidates[0]?.text,inp.labels?.[0]?.textContent,inp.value);
        })
        .filter(Boolean);
      const groupLabel=cons.text&&!options.some(o=>normalizeQuestionText(o)===normalizeQuestionText(cons.text))?cons.text:'';
      if(groupLabel&&SENSITIVE_NAME_RE.test(groupLabel)){sensitiveControlsExcluded+=group.inputs.length;continue;}
      const qType = isRatingScale(options) ? 'rating-scale' : 'radio';
      const instructions = exp.instructions || str.instructions || extractGroupInstructions(fs, group.inputs);
      const radioLimits = extractLimits(fs || first, `${groupLabel} ${instructions}`);
      const req: RequiredStatus =
        group.inputs.some(inp => inp.required || inp.getAttribute('aria-required') === 'true')
          ? 'required'
          : detectRequired(first, fs, cons.rawText, instructions);
      const checked = group.inputs.find(inp => inp.checked);
      const auxiliaries=[...auxiliaryOwners].filter(([,owner])=>group.inputs.some(inp=>inp===owner));
      const checkedBaseLabel = checked ? optionLabel(explicitLabelCandidates(checked, doc).candidates[0]?.text,checked.labels?.[0]?.textContent,checked.value) : undefined;
      const checkedAuxEntry = checked ? auxiliaries.find(([, owner]) => owner === checked) : undefined;
      const checkedAuxText = checkedAuxEntry ? cleanText((checkedAuxEntry[0] as HTMLInputElement | HTMLTextAreaElement).value, 200) : '';
      const checkedLabel = checkedBaseLabel ? (checkedAuxText ? `${checkedBaseLabel}: ${checkedAuxText}` : checkedBaseLabel) : undefined;
      const key = stableKey(first);
      const subFields:QuestionSubField[]=auxiliaries.map(([aux])=>({label:cleanText(aux.getAttribute('aria-label')||aux.getAttribute('placeholder'))||'Additional response',questionType:aux instanceof HTMLTextAreaElement?'textarea':'text',controlKey:stableKey(aux),required:aux.hasAttribute('required')?'required':'optional',currentValue:(aux as HTMLInputElement|HTMLTextAreaElement).value||undefined}));
      const awaitingAux=!!checked&&auxiliaries.some(([aux,owner])=>owner===checked&&(aux.required||checkedBaseLabel==='Other')&&!(aux as HTMLInputElement|HTMLTextAreaElement).value.trim());
      const rawDesc: RawFieldDescriptor = {
        key,
        tag: 'input',
        type: 'radio',
        label: groupLabel,
        labelSource: cons.source,
        name: first.name,
        id: first.id || '',
        autocomplete: '',
        placeholder: '',
        required: req === 'required',
        options,
        instructions: instructions || undefined,
        limits: Object.keys(radioLimits).length ? radioLimits : undefined,
        currentValue: checkedLabel,
        existingValue: !!checked,
        isCustomWidget: false,
        formIndex: group.formIndex
      };
      const detected = classifyField(rawDesc);

      pushRecord(
        fs || first,
        [...group.inputs,...auxiliaries.map(([aux])=>aux)],
        {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: groupLabel || 'Question text unavailable',
          normalizedText: normalizeQuestionText(groupLabel),
          questionType: qType,
          options,
          required: req,
          instructions,
          sectionContext: extractSectionContext(first),
          validation: {},
          limits: radioLimits,
          hasControl: true,
          controlTag: 'input',
          controlType: 'radio',
          controlKey: key,
          frameId,
          frameUrl,
          documentId,
          strategies: [...new Set<ExtractionStrategy>(['grouped-extraction', ...cons.strategies])],
          evidence: cons.evidence,
          certainty: groupLabel ? cons.certainty : 'unresolved',
          answerState: checked&&!awaitingAux ? 'has-value' : 'empty',
          currentValue: checkedLabel,
          autofillStatus: 'supported',
          subFields:subFields.length?subFields:undefined,
          canonical: detected.canonical,
          uncertainCandidates: cons.uncertainCandidates
        },
        detected
      );
    }

    // Native multi-checkbox groups inside <fieldset> / [role="group"]
    for (const [, group] of checkboxGroups) {
      const { inputs, container } = group;
      const heading=questionHeadingIn(container,inputs[0]);
      const headingText=heading?readCleanHeadingOrLabel(heading):'';
      const exp = explicitLabelCandidates(container, doc);
      const str = structuralLabelCandidates(container, doc);
      const seed: LabelCandidate[] = headingText
        ? [{ text: headingText, strategy: 'grouped-extraction', evidence: 'shared question heading', source: heading?.tagName==='LEGEND'?'legend':'wrapping-label', score: 104 }]
        : [];
      const cons = consolidateLabels([...seed, ...exp.candidates, ...str.candidates]);
      duplicatesMerged += cons.duplicatesMerged;

      const options = inputs
        .map(inp => optionLabel(explicitLabelCandidates(inp, doc).candidates[0]?.text,inp.labels?.[0]?.textContent,inp.value))
        .filter(Boolean);
      const auxiliaries=[...auxiliaryOwners].filter(([,owner])=>inputs.some(inp=>inp===owner));
      const checked = inputs.filter(inp => inp.checked).map(inp => {
        const base = optionLabel(explicitLabelCandidates(inp, doc).candidates[0]?.text,inp.labels?.[0]?.textContent,inp.value);
        const auxEntry = auxiliaries.find(([, owner]) => owner === inp);
        const auxVal = auxEntry ? cleanText((auxEntry[0] as HTMLInputElement | HTMLTextAreaElement).value, 200) : '';
        return auxVal ? `${base}: ${auxVal}` : base;
      });
      const awaitingAux=auxiliaries.some(([aux,owner])=>owner instanceof HTMLInputElement&&owner.checked&&(aux.required||/other/i.test(owner.value))&&!(aux as HTMLInputElement|HTMLTextAreaElement).value.trim());
      const key = stableKey(container);

      let containerLead: LabelCandidate[] = [];
      if (['TD', 'DIV', 'P', 'DD'].includes(container.tagName)) {
        const leadParts: string[] = [];
        for (const child of Array.from(container.childNodes)) {
          if (child instanceof Element && (child.matches('input, label, br') || child.querySelector('input'))) {
            if (child.tagName === 'BR') continue;
            break;
          }
          if (child.nodeType === Node.TEXT_NODE) {
            const t = cleanText(child.textContent, 120);
            if (t) leadParts.push(t);
          }
        }
        const leadTxt = cleanText(leadParts.join(' '), 120);
        if (leadTxt && isUsableLabel(leadTxt)) {
          containerLead = [{ text: leadTxt, strategy: 'structural-association', evidence: `inline text before checkboxes in <${container.tagName.toLowerCase()}>`, source: 'wrapping-label', score: 74 }];
        }
      }
      const groupCons = consolidateLabels([...seed, ...containerLead, ...exp.candidates, ...str.candidates]);
      const finalCons = groupCons.text ? groupCons : cons;
      const groupLabel=finalCons.text&&!options.some(o=>normalizeQuestionText(o)===normalizeQuestionText(finalCons.text))?finalCons.text:'';
      if(groupLabel&&SENSITIVE_NAME_RE.test(groupLabel)){sensitiveControlsExcluded+=inputs.length;continue;}

      const groupInstructions = exp.instructions || str.instructions || extractGroupInstructions(container, inputs);
      const groupLimits = extractLimits(container, `${groupLabel} ${groupInstructions}`);
      const groupRequired: RequiredStatus =
        inputs.some(inp => inp.required || inp.getAttribute('aria-required') === 'true')
          ? 'required'
          : detectRequired(inputs[0], container, finalCons.rawText, groupInstructions);

      pushRecord(container, [...inputs,...auxiliaries.map(([aux])=>aux)], {
        id: `${documentId}:${key}`,
        order: rawRecords.length,
        originalText: groupLabel || 'Question text unavailable',
        normalizedText: normalizeQuestionText(groupLabel),
        questionType: 'checkbox-group',
        options,
        required: groupRequired,
        instructions: groupInstructions,
        sectionContext: extractSectionContext(container),
        validation: {},
        limits: groupLimits,
        hasControl: true,
        controlTag: 'input',
        controlType: 'checkbox',
        controlKey: key,
        frameId,
        frameUrl,
        documentId,
        strategies: [...new Set<ExtractionStrategy>(['grouped-extraction', ...finalCons.strategies])],
        evidence: finalCons.evidence,
        certainty: groupLabel ? finalCons.certainty : 'unresolved',
        answerState: checked.length&&!awaitingAux ? 'has-value' : 'empty',
        currentValue: checked.join(', ') || undefined,
        autofillStatus: 'supported',
        subFields:auxiliaries.length?auxiliaries.map(([aux])=>({label:cleanText(aux.getAttribute('aria-label')||aux.getAttribute('placeholder'))||'Additional response',questionType:aux instanceof HTMLTextAreaElement?'textarea':'text',controlKey:stableKey(aux),required:aux.hasAttribute('required')?'required':'optional',currentValue:(aux as HTMLInputElement|HTMLTextAreaElement).value||undefined})):undefined,
        multiple:true
      },classifyField({key,tag:'input',type:'checkbox',label:groupLabel,labelSource:finalCons.source,name:'',id:'',autocomplete:'',placeholder:'',required:groupRequired==='required',multiple:true,options,instructions:groupInstructions||undefined,limits:Object.keys(groupLimits).length?groupLimits:undefined,currentValue:checked.join(', '),existingValue:checked.length>0,isCustomWidget:false,formIndex:group.formIndex}));
    }
  } catch (e) {
    limitations.push(`Control extraction partial: ${e instanceof Error ? e.message : String(e)}`);
  }

  // --- Strategy F: Consolidation & Visual/DOM Ordering ---
  rawRecords.sort((a, b) => {
    if (a.anchor === b.anchor) return 0;
    const pos = a.anchor.compareDocumentPosition(b.anchor);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });

  // --- Strategy D (cont.): Composite date component grouping ---
  const DATE_PART_RE = /^(?:day|dd|month|mm|year|yyyy|from\s+month|from\s+year|to\s+month|to\s+year)$/i;
  const isDateOptionSelect = (q: UniversalQuestion): boolean => {
    if (q.questionType !== 'select' || q.options.length < 3) return false;
    const first = q.options.slice(0, 4).join(' ').toLowerCase();
    return /\b(?:month|jan|january|day|year)\b/.test(first) || /^(?:01\s+02\s+03|1\s+2\s+3|(?:19|20)\d\d)/.test(first);
  };
  const dateConsumed = new Set<string>();
  const finalRecords: typeof rawRecords = [];
  for (let i = 0; i < rawRecords.length; i++) {
    const rec = rawRecords[i];
    if (dateConsumed.has(rec.question.id)) continue;
    const partText = rec.question.originalText.trim();
    const isPartLabel = DATE_PART_RE.test(partText) && ['number', 'text', 'select'].includes(rec.question.questionType);
    const isDateLabelSelect = /date|birth|dob|expir/i.test(partText) && isDateOptionSelect(rec.question);
    if (!isPartLabel && !isDateLabelSelect) {
      finalRecords.push(rec);
      continue;
    }
    const parent = rec.anchor.closest('fieldset, .date-group, .date-fields, .cw-tabular-field, [class*="date"]') || rec.anchor.parentElement;
    const siblings = parent
      ? rawRecords.filter(
          other =>
            !dateConsumed.has(other.question.id) &&
            parent.contains(other.anchor) &&
            ((DATE_PART_RE.test(other.question.originalText.trim()) && ['number', 'text', 'select'].includes(other.question.questionType)) ||
              (isDateLabelSelect &&
                other.question.normalizedText === rec.question.normalizedText &&
                isDateOptionSelect(other.question)))
        )
      : [];
    if (siblings.length >= 2 && siblings.length <= 4 && parent && parent !== doc.body) {
      const fsLegend = parent.tagName === 'FIELDSET' ? cleanText(parent.querySelector('legend')?.textContent, 100) : '';
      const headingText = fsLegend || cleanText(parent.querySelector('label, h3, h4, .date-label')?.textContent, 100) || extractSectionContext(parent) || 'Date';
      const groupLabel = DATE_PART_RE.test(headingText) ? '' : stripTrailingMarkers(headingText);
      if(!groupLabel || !isUsableLabel(groupLabel)){
        finalRecords.push(rec);
        continue;
      }
      for (const s of siblings) dateConsumed.add(s.question.id);
      const gKey = stableKey(parent);
      const subFields: QuestionSubField[] = siblings.map((s, idx) => ({
        label: DATE_PART_RE.test(s.question.originalText) ? s.question.originalText : `${s.question.originalText} (part ${idx + 1})`,
        questionType: s.question.questionType,
        controlKey: s.question.controlKey,
        options: s.question.options.length ? s.question.options : undefined,
        required: s.question.required
      }));
      finalRecords.push({
        anchor: parent,
        targets: siblings.flatMap(s => s.targets),
        question: {
          id: `${documentId}:${gKey}`,
          order: i,
          originalText: groupLabel,
          normalizedText: normalizeQuestionText(groupLabel),
          questionType: 'composite-date',
          options: [],
          required: siblings.some(s => s.question.required === 'required') ? 'required' : 'unknown',
          instructions: '',
          sectionContext: extractSectionContext(parent),
          validation: {},
          limits: {},
          hasControl: true,
          controlTag: parent.tagName.toLowerCase(),
          controlKey: gKey,
          frameId,
          frameUrl,
          documentId,
          strategies: ['grouped-extraction'],
          evidence: [`grouped ${siblings.length} date component controls (${siblings.map(s => s.question.originalText).join(', ')})`],
          certainty: groupLabel !== 'Date' ? 'clear' : 'uncertain',
          answerState: siblings.every(s => s.question.answerState === 'has-value') ? 'has-value' : 'empty',
          currentValue: siblings.filter(s=>s.question.currentValue).map(s=>`${s.question.originalText}: ${s.question.currentValue}`).join('; ') || undefined,
          autofillStatus: 'manual-copy',
          subFields
        }
      });
      strategiesUsed.add('grouped-extraction');
    } else {
      finalRecords.push(rec);
    }
  }

  // Deduplicate exact identical element sets that slipped through separate strategies.
  const seenKeys = new Set<string>();
  const questions: UniversalQuestion[] = [];
  const detectedFields: DetectedField[] = [];
  const matchedNorms = new Set<string>();

  for (const rec of finalRecords) {
    const k = rec.question.controlKey || rec.question.id;
    if (seenKeys.has(k)) {
      duplicatesMerged++;
      continue;
    }
    seenKeys.add(k);
    rec.question.order = questions.length;
    questions.push(rec.question);
    if (rec.question.normalizedText) matchedNorms.add(rec.question.normalizedText);
    for(const text of [...rec.question.options,rec.question.instructions])if(text)matchedNorms.add(normalizeQuestionText(text));
    if (rec.detected && rec.detected.status !== 'ignored') {
      detectedFields.push(rec.detected);
    }
  }

  // --- Strategy E: Text-first fallback (kept separate!) ---
  let textCandidates: UniversalQuestion[] = [];
  try {
    textCandidates = extractTextFallbackCandidates(
      doc,
      win,
      roots,
      matchedNorms,
      frameId,
      frameUrl,
      documentId,
      questions.length
    );
    if (textCandidates.length) strategiesUsed.add('text-fallback');
  } catch (e) {
    limitations.push(`Text fallback skipped: ${e instanceof Error ? e.message : String(e)}`);
  }

  const unresolvedControls = questions.filter(q => q.certainty === 'unresolved').length;
  if (inaccessibleComponents.length) {
    limitations.push(`${inaccessibleComponents.length} embedded frame(s) were inaccessible from this frame.`);
  }
  if (questions.some(q => q.autofillStatus === 'file-manual')) {
    limitations.push('Custom file-picker upload buttons require manual upload in the page dialog.');
  }
  if (textCandidates.length) {
    limitations.push(`${textCandidates.length} visible prompt(s) had no matched control and are listed separately.`);
  }
  if (!questions.length && !textCandidates.length) {
    limitations.push('No form fields or application prompts were visible in the rendered DOM right now.');
  }

  let origin = '';
  try {
    origin = new URL(frameUrl).origin;
  } catch {
    origin = frameUrl;
  }

  const diagnostics: ExtractionDiagnostics = {
    frameId,
    frameOrigin: origin,
    documentTitle: cleanText(doc.title, 120),
    durationMs: Number((performance.now() - start).toFixed(2)),
    nativeControlsDiscovered,
    customControlsDiscovered,
    shadowRootsTraversed,
    sensitiveControlsExcluded,
    candidatesIdentified: questions.length + textCandidates.length + duplicatesMerged,
    strategiesUsed: [...strategiesUsed],
    duplicatesMerged,
    unresolvedControls,
    textFallbackCandidates: textCandidates.length,
    inaccessibleComponents,
    limitations,
    incrementalRescans: opts.incrementalRescans ?? 0,
    lastScanMode: opts.scanMode ?? 'full'
  };

  const actions = discoverApplicationActions(
    doc,
    win,
    roots,
    activeRegionEl,
    activeRegion.id,
    frameId,
    documentId,
    stableKey
  );
  const validationIssues = detectValidationIssues(
    doc,
    win,
    activeRegionEl,
    questions,
    elementLocators
  );
  let submissionOutcome = detectSubmissionOutcome(
    doc,
    win,
    !!opts.checkSubmission
  );
  if (submissionOutcome.status === 'verified') {
    const incompleteRequired = questions.some(q => q.required === 'required' && q.answerState === 'empty');
    const pendingUpload = !!activeRegionEl?.querySelector('[role="progressbar"], [aria-busy="true"], .uploading, [class*="upload-progress"], [class*="upload-working"]');
    if (validationIssues.length || incompleteRequired || pendingUpload) {
      submissionOutcome = {status:'unconfirmed',evidence:[validationIssues.length?'The page still shows validation errors.':incompleteRequired?'A required question is still empty.':'A document upload is still in progress.']};
    }
  }

  const optionalJob = extractJobContext(doc, questions.length > 0, frameUrl);
  return {
    sessionId,
    application: applicationContext(doc),
    url: frameUrl,
    title: doc.title || '',
    extractedAt: new Date().toISOString(),
    questions,
    textCandidates,
    sensitiveMeta,
    detectedFields,
    activeRegion,
    regions,
    actions,
    validationIssues,
    submissionOutcome,
    diagnostics,
    optionalContext: {
      portalLabel: optionalJob.portalLabel,
      jobTitle: optionalJob.jobTitle,
      company: optionalJob.company,
      descriptionPreview: optionalJob.descriptionPreview,
      pageKind: optionalJob.pageKind,
      applyCtaText: optionalJob.applyCtaText
    }
  };
}
