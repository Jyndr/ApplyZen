import { hasVisibleUploadWrapper, isInternalWidgetControl } from '../../content/widget-adapters';

export const SENSITIVE_NAME_RE =
  /\b(?:password|passwd|passcode|current-password|new-password|one-time-code|otp|pin\s*number|card\s*number|credit\s*card(?:\s*type|\s*number)?|debit\s*card|card\s*verification(?:\s*code)?|card\s*expir(?:ation|y)(?:\s*date)?|card\s*user\s*name|card\s*issuing\s*bank|card\s*customer\s*service|cvv|cvc|iban|routing\s*number|bank\s*account|social\s*security(?:\s*number)?|ssn|aadhaar|passport\s*number|driver'?s?\s*license(?:\s*number)?|session\s*token|auth\s*token|access\s*token|csrf|xsrf|api\s*key|secret|captcha|recaptcha|hcaptcha|turnstile|cf-turnstile|type\s+below\s+image\s+text)\b/i;
const SENSITIVE_AUTOCOMPLETE_RE =
  /\b(?:current-password|new-password|one-time-code|cc-[a-z-]+|transaction-[a-z-]+)\b/i;
export const PLACEHOLDER_OPTION_RE =
  /^(?:select\s+an?\s+option|choose\s+an?\s+option|please\s+select(?:\s+an?\s+option)?|select\s+one\.{0,3}|choose\.{0,3}|select\.{0,3}|--\s*select.*|--\s*choose.*|-?none-?)$/i;
export const NON_LABEL_UI_RE =
  /^(?:submit|next|previous|back|continue|cancel|clear|reset|close|dismiss|skip|save|edit|delete|remove|add|done|ok|apply|sign in|log in|loading|no results found|choose|select|select one\.{0,3}|select an? option|choose an? option|please select|your answer|other response|type your answer|enter your answer|browse|upload file|choose file|select file|attach file|add file|required|optional|\*)$/i;
export const GENERIC_UPLOAD_BTN_RE =
  /^(?:upload\s*file|choose\s*file|browse|select\s*file|attach\s*file|add\s*file|drag\s*and\s*drop)$/i;
const TECHNICAL_ID_RE =
  /^(?:select2[\s_-].*|.*[\s_-]container$|.*[\s_-]wrapper$|.*[\s_-]dropdown$|file[\s_-]*\d+(?:[\s_-]*\d+)*|field[\s_-]*\d+(?:[\s_-]*\d+)*|input[\s_-]*\d*(?:[\s_-]*\d+)*|q[\s_-]*\d+|question[\s_-]*\d+|entry[\s._-]*\d+|rec[\s_-]*form[\s_-]*\d+|\d+(?:[\s_-]+\d+)*|text[\s_-]*\d+|select[\s_-]*\d+|untitled|control[\s_-]*\d+|checkbox[\s_-]*\d*|radio[\s_-]*\d*|[a-f0-9]{16,})$/i;

export function isGeneratedIdLabel(raw: string): boolean {
  const cleaned = stripTrailingMarkers(raw);
  if (!cleaned) return true;
  if (/^select2[\s_-]/i.test(cleaned)) return true;
  if (/\b(?:container|wrapper|rendered|results|selection|listbox|dropdown)\b/i.test(cleaned) && /\d/.test(cleaned))
    return true;
  if (TECHNICAL_ID_RE.test(cleaned)) return true;
  if (PLACEHOLDER_OPTION_RE.test(cleaned)) return true;
  return false;
}

export const TEXT_PROMPT_CUE_RE =
  /^(?:full\s+name|first\s+name|last\s+name|your\s+name|email(?:\s+address)?|phone(?:\s+number)?|mobile(?:\s+number)?|current\s+location|address|city|country|linked\s*-?\s*in(?:\s+url|\s+profile)?|git\s*-?\s*hub(?:\s+url|\s+profile)?|portfolio(?:\s+url|\s+website)?|expected\s+(?:salary|ctc|compensation|lpa)|current\s+(?:salary|ctc|compensation|lpa)|notice\s+period|expected\s+graduation(?:\s+year)?|graduation\s+year|cgpa|gpa|university|college|institution|degree|skills?|work\s+authori[sz]ation|visa\s+sponsorship|willing\s+to\s+relocate|earliest\s+start\s+date|availability|cover\s+letter|resume|upload\s+(?:your\s+)?(?:resume|cv|cover\s+letter)|tell\s+us\s+(?:about|more)|describe\s+your|explain\s+(?:your|how|why)|share\s+(?:your|a\s+link)|why\s+(?:do\s+you|should\s+we|are\s+you|this)|what\s+(?:is|are|makes|projects?|motivates?)|how\s+many\s+years|are\s+you\s+(?:available|authorized|eligible|willing|legally))/i;

const MAX_TEXT_LEN = 400;
export const MAX_INSTRUCTIONS_LEN = Infinity;
export const MAX_OPTIONS = 250;

export function cleanText(raw: string | null | undefined, max = MAX_TEXT_LEN): string {
  return (raw || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function stripTrailingMarkers(text: string): string {
  return text
    .replace(/\s*\(\s*(?:required|optional)\s*\)\s*$/i, '')
    .replace(/\s*[*\u2731:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeQuestionText(raw: string): string {
  return stripTrailingMarkers(raw)
    .toLowerCase()
    .replace(/[?!.,;:()[\]"'’]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isUsableLabel(text: string, max = 220): boolean {
  const cleaned = stripTrailingMarkers(text);
  if (!cleaned || cleaned.length < 2 || cleaned.length > max || /\S{4001}/.test(cleaned)) return false;
  if (NON_LABEL_UI_RE.test(cleaned)) return false;
  if (/^__.*__$/.test(cleaned) || isGeneratedIdLabel(cleaned)) return false;
  if (/^\d+$/.test(cleaned)) return false;
  return true;
}

export function rootLookupById(el: Element, doc: Document, id: string): Element | null {
  const root = el.getRootNode();
  if (root instanceof ShadowRoot) {
    const inside = root.getElementById(id);
    return inside;
  }
  return doc.getElementById(id);
}

interface RootWalk {
  roots: Array<Document | ShadowRoot>;
  shadowRootsTraversed: number;
  inaccessibleComponents: string[];
}

export function walkDocumentRoots(doc: Document): RootWalk {
  const roots: Array<Document | ShadowRoot> = [doc];
  let shadowRootsTraversed = 0;
  const inaccessibleComponents: string[] = [];
  const seenIframes = new Set<string>();

  const visit = (root: Document | ShadowRoot, depth: number) => {
    if (depth > 32) return;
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

export function inComposedRegion(region: Element | null, el: Element): boolean {
  if (!region) return true;
  while (!region.contains(el)) {
    const root = el.getRootNode();
    if (!(root instanceof ShadowRoot)) return false;
    el = root.host;
  }
  return true;
}

export function qAll(roots: Array<Document | ShadowRoot>, selector: string): Element[] {
  const out: Element[] = [];
  for (const root of roots) {
    for (const el of root.querySelectorAll(selector)) out.push(el);
  }
  return out;
}

export function isRenderedVisible(el: Element, win: Window): boolean {
  if (hasVisibleUploadWrapper(el, win)) return true;
  let cur: Element | null = el;
  while (cur) {
    if (cur instanceof HTMLElement) {
      if (cur.hidden || cur.inert) return false;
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

export function isSensitiveControl(el: Element): boolean {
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

export function isExcludedUiControl(el: Element): boolean {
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
export function ownControlCount(container: Element): number {
  return container.querySelectorAll(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, [role="radiogroup"], [role="listbox"], [role="combobox"], [contenteditable="true"]'
  ).length;
}

export function readCleanHeadingOrLabel(node: Element): string {
  if (node.closest('[hidden],[aria-hidden=true],aside,[role=complementary],nav,footer') ||
      node.querySelector('input, select, textarea')) return '';
  const clone = node.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll(
      'script, style, aside, [role=complementary], [hidden], [aria-hidden=true], small, .help-text, [class*="hint"], [class*="description"], [class*="helper"], rec-form-tooltip, lyte-drop-box, lyte-dropdown, [role="tooltip"]'
    )
    .forEach((n) => n.remove());
  return cleanText(clone.textContent, Infinity);
}
