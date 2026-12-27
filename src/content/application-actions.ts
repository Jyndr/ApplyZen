import type {
  ActionCategory,
  ApplicationAction,
  ApplicationRegionInfo,
  SubmissionOutcome,
  UniversalQuestion,
  ValidationIssue
} from '../core/questions/question-model';

const actionLocators = new Map<string, Element>();
const regionLocators = new Map<string, Element>();

export function getActionLocators(): Map<string, Element> {
  return actionLocators;
}

export function getRegionLocators(): Map<string, Element> {
  return regionLocators;
}

export function clearActionAndRegionLocators(): void {
  actionLocators.clear();
  regionLocators.clear();
}

function clean(raw: string | null | undefined, max = 140): string {
  return (raw || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function isVisible(el: Element, win: Window): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (cur instanceof HTMLElement) {
      if (cur.hidden) return false;
      if (
        cur.getAttribute('aria-hidden') === 'true' &&
        cur.matches('.w-slide, [role="tabpanel"], [aria-roledescription="slide"], [role="dialog"]')
      ) {
        return false;
      }
      const cs = win.getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    const parent: Element | null = cur.parentElement;
    if (!parent && cur.getRootNode() instanceof ShadowRoot) {
      cur = (cur.getRootNode() as ShadowRoot).host;
    } else {
      cur = parent;
    }
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

function countInteractiveControls(root: Element | ShadowRoot, win: Window): number {
  const nodes = root.querySelectorAll(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), textarea, select, [role="combobox"], [role="listbox"], [role="radiogroup"], [contenteditable="true"]'
  );
  let count = 0;
  for (const el of nodes) {
    if (el.closest('nav, [role="search"], .select2-search')) continue;
    if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'password') continue;
    if (isVisible(el, win)) count++;
  }
  for (const host of root.querySelectorAll('*')) {
    if (host.shadowRoot) count += countInteractiveControls(host.shadowRoot, win);
  }
  return count;
}

function isChromeOrSearchForm(el: Element): boolean {
  if (el.closest('nav, [role="search"], [role="banner"]')) return true;
  if (el.matches('form[role="search"]')) return true;
  const meta =
    `${el.id} ${el.getAttribute('name') || ''} ${el.getAttribute('action') || ''} ${el.getAttribute('aria-label') || ''} ${el.className || ''}`.toLowerCase();
  if (/\b(?:newsletter|subscribe|cookie|consent-banner|site-search|header-search|search-form)\b/.test(meta)) {
    return true;
  }
  const hasPassword = !!el.querySelector('input[type="password"]');
  const inputs = el.querySelectorAll(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select'
  ).length;
  if (hasPassword && inputs <= 3) return true;
  return false;
}

function regionHeading(el: Element, doc: Document): string {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const t = labelledBy
      .split(/\s+/)
      .map((id) => clean(doc.getElementById(id)?.textContent, 80))
      .filter(Boolean)
      .join(' ');
    if (t) return t;
  }
  const ariaLabel = clean(el.getAttribute('aria-label'), 80);
  if (ariaLabel) return ariaLabel;
  const heading = el.querySelector('h1, h2, h3, [role="heading"], legend');
  const hTxt = clean(heading?.textContent, 80);
  if (hTxt) return hTxt;
  const nameAttr = clean(el.getAttribute('name') || el.id, 60).replace(/[_-]+/g, ' ');
  if (nameAttr && !/^(?:form|app|main|modal|dialog|\d+)$/i.test(nameAttr)) return nameAttr;
  return '';
}

function zIndexOf(el: Element, win: Window): number {
  const cs = win.getComputedStyle(el);
  if (cs.position !== 'fixed' && cs.position !== 'absolute' && cs.position !== 'sticky') return 0;
  const z = Number.parseInt(cs.zIndex, 10);
  return Number.isFinite(z) ? z : 0;
}

export interface DiscoveredRegions {
  activeRegion: ApplicationRegionInfo;
  regions: ApplicationRegionInfo[];
  activeElement: Element | null;
}

/**
 * Discovers the most relevant interactive application region using general frontend evidence
 * (active dialogs/modals/drawers, dominant non-search forms, main content) — zero domain rules.
 */
export function discoverApplicationRegions(
  doc: Document,
  win: Window,
  roots: Array<Document | ShadowRoot>,
  preferredRegionId?: string
): DiscoveredRegions {
  regionLocators.clear();
  const candidates: Array<{ el: Element; info: ApplicationRegionInfo; score: number }> = [];
  const seen = new Set<Element>();

  const consider = (el: Element, kind: ApplicationRegionInfo['kind'], baseScore: number, idx: number) => {
    if (seen.has(el) || !isVisible(el, win)) return;
    if (kind !== 'dialog' && isChromeOrSearchForm(el)) return;
    const controlCount = countInteractiveControls(el, win);
    if (controlCount === 0) return;
    if (kind === 'dialog' && isChromeOrSearchForm(el) && controlCount < 3) return;
    seen.add(el);
    const id = `region-${kind}-${idx}`;
    const rawLabel = regionHeading(el, doc);
    const fallbackLabel =
      kind === 'dialog'
        ? 'Active dialog'
        : kind === 'form'
          ? `Form (${controlCount} field${controlCount === 1 ? '' : 's'})`
          : kind === 'main'
            ? 'Main page form'
            : 'Current page';
    const zBonus = kind === 'dialog' ? Math.min(40, zIndexOf(el, win) / 20) : 0;
    const score = baseScore + Math.min(controlCount * 3, 60) + zBonus;
    regionLocators.set(id, el);
    candidates.push({
      el,
      score,
      info: {
        id,
        label: rawLabel || fallbackLabel,
        kind,
        controlCount,
        isActive: false
      }
    });
  };

  let idx = 0;
  for (const root of roots) {
    for (const el of root.querySelectorAll('dialog[open], [role="dialog"], [aria-modal="true"]')) {
      consider(el, 'dialog', 200, idx++);
    }
    for (const el of root.querySelectorAll('form')) {
      consider(el, 'form', 100, idx++);
    }
  }

  const dialogs = candidates.filter((c) => c.info.kind === 'dialog');
  let filtered = candidates;
  if (dialogs.length > 0) {
    const maxDialog = dialogs.sort((a, b) => b.score - a.score)[0];
    filtered = candidates.filter((c) => c.info.kind === 'dialog' || maxDialog.el.contains(c.el));
    filtered = filtered.filter((c) => c.info.kind === 'dialog' || !dialogs.some((d) => d.el.contains(c.el)));
  }

  if (filtered.length === 0) {
    const main = doc.querySelector('main, [role="main"]');
    if (main) consider(main, 'main', 50, idx++);
    filtered = candidates;
  }

  if (filtered.length === 0) {
    const bodyEl = doc.body;
    const total = bodyEl ? countInteractiveControls(bodyEl, win) : 0;
    const docRegion: ApplicationRegionInfo = {
      id: 'region-document-0',
      label: clean(doc.title, 80) || 'Current page',
      kind: 'document',
      controlCount: total,
      isActive: true
    };
    return { activeRegion: docRegion, regions: [docRegion], activeElement: null };
  }

  filtered.sort((a, b) => b.score - a.score);
  const chosen = (preferredRegionId && filtered.find((c) => c.info.id === preferredRegionId)) || filtered[0];
  chosen.info.isActive = true;

  const shouldScope =
    chosen.info.kind === 'dialog' ||
    filtered.length > 1 ||
    (chosen.info.kind === 'form' && !!doc.querySelector('header input, nav input, form[role="search"]'));

  return {
    activeRegion: chosen.info,
    regions: filtered.map((c) => c.info),
    activeElement: shouldScope ? chosen.el : null
  };
}

// --- Semantic application action discovery (platform-independent & multilingual) ---

const EXCLUDE_ACTION_RE =
  /\b(?:cancel|dismiss|close|skip|clear|reset|delete|remove|trash|upload|choose\s+file|attach|browse|add\s+(?:another|more|row|section|education|experience|skill|language|certificate|file|link)|sign\s+in|log\s+in|sign\s+up|register|create\s+account|cookie|accept\s+all|reject\s+all|decline|search|filter|sort|share|copy|download|print|export|help|info|toggle|expand|collapse|show\s+more|read\s+more|learn\s+more|unsubscribe|subscribe|cookie\s+preferences|manage\s+preferences|forgot\s+password|discard|withdraw)\b/i;

const FINAL_SUBMIT_RE =
  /^(?:submit(?:\s+(?:application|form|now|my\s+application|candidacy))?|send(?:\s+(?:application|my\s+application|form))?|apply(?:\s+(?:now|for\s+this\s+(?:job|role|position)|today))?|complete\s+(?:application|submission)|finish(?:\s+(?:and\s+submit|application))?|confirm\s+(?:and\s+submit|submission)|preview\s+completion|soumettre(?:\s+la\s+candidature)?|envoyer(?:\s+la\s+candidature)?|postuler|enviar(?:\s+(?:solicitud|candidatura|aplicación))?|postularse|absenden|bewerbung\s+absenden|bewerben|enviar\s+candidatura|invia(?:\s+candidatura)?|indienen|verzenden)$/i;

const REVIEW_RE =
  /^(?:review(?:\s+(?:application|your\s+answers|summary))?|preview(?:\s+application)?|summary|vérifier|revisar|überprüfen|prüfen|revisão|rivedi)$/i;

const SAVE_CONTINUE_RE =
  /^(?:save\s*(?:&|and)\s*continue|save\s*(?:&|and)\s*next|save\s*(?:&|and)\s*proceed|enregistrer\s+et\s+continuer|guardar\s+y\s+continuar|speichern\s+und\s+weiter|salvar\s+e\s+continuar)$/i;

const CONTINUE_RE =
  /^(?:continue(?:\s+(?:application|to\s+next\s+step|to\s+review))?|proceed(?:\s+to\s+next\s+step)?|continuer|continuar|fortfahren|weitergehen|prossimo\s+passo|prosseguir|avance|avanzar|avanti)$/i;

const NEXT_RE =
  /^(?:next(?:\s+(?:step|page|section|question)(?:\s+\d+)?)?|step\s+\d+|go\s+to\s+next|suivant|siguiente|weiter|nächster\s+schritt|próximo|avançar|volgende|seguente)$/i;

const BACK_RE =
  /^(?:back|previous(?:\s+(?:step|page|section)(?:\s+\d+)?)?|prev|go\s+back|return|précédent|retour|atrás|anterior|volver|zurück|voltar|indietro|vorige)$/i;

const SAVE_ONLY_RE = /^(?:save(?:\s+(?:draft|progress|for\s+later))?|enregistrer|guardar|speichern|salvar)$/i;

const AMBIGUOUS_RE = /^(?:ok|okay|done|go|confirm|yes|start|begin|proceed)$/i;

function buttonLabel(el: Element): string {
  const aria = clean(el.getAttribute('aria-label'), 80);
  if (aria && !/^(?:button|submit)$/i.test(aria)) return aria;
  if (el instanceof HTMLInputElement) return clean(el.value || el.getAttribute('title'), 80);
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('svg, [aria-hidden="true"]').forEach((n) => n.remove());
  return clean(clone.textContent || el.getAttribute('title'), 80);
}

function isNativeSubmitter(el: Element): boolean {
  return (el instanceof HTMLButtonElement && el.type === 'submit' && !!el.form) ||
    (el instanceof HTMLInputElement && ['submit', 'image'].includes(el.type) && !!el.form);
}

function classifyAction(
  el: Element,
  label: string,
  hasNextInRegion: boolean
): { category: ActionCategory; evidence: string[] } | undefined {
  const trimmed = label.replace(/[→➔➜›»↗←‹«]+/g, '').trim();
  if (!trimmed || trimmed.length > 60) return undefined;
  if (EXCLUDE_ACTION_RE.test(trimmed)) return undefined;

  const evidence: string[] = [];
  const isSubmitType = isNativeSubmitter(el);

  if (isSubmitType) evidence.push('native form submit control');
  if (el.getAttribute('role') === 'button') evidence.push('role="button"');
  if (el.closest('form')) evidence.push('inside form');

  if (FINAL_SUBMIT_RE.test(trimmed) || /^review\s+and\s+submit$/i.test(trimmed)) {
    return { category: 'submit', evidence: [...evidence, 'matched final-submission wording'] };
  }
  if (isSubmitType && [SAVE_CONTINUE_RE, REVIEW_RE, BACK_RE, NEXT_RE, CONTINUE_RE].some(re => re.test(trimmed))) {
    return { category: 'ambiguous', evidence: [...evidence, 'can submit the form — activate directly on the website'] };
  }
  if (SAVE_CONTINUE_RE.test(trimmed)) {
    return { category: 'continue', evidence: [...evidence, 'matched save-and-continue wording'] };
  }
  if (REVIEW_RE.test(trimmed)) {
    return { category: 'review', evidence: [...evidence, 'matched review wording'] };
  }
  if (BACK_RE.test(trimmed)) {
    return { category: 'back', evidence: [...evidence, 'matched back/previous wording'] };
  }
  if (NEXT_RE.test(trimmed)) {
    return { category: 'next', evidence: [...evidence, 'matched next-step wording'] };
  }
  if (CONTINUE_RE.test(trimmed)) {
    return { category: 'continue', evidence: [...evidence, 'matched continue wording'] };
  }
  if (SAVE_ONLY_RE.test(trimmed)) {
    return { category: 'save', evidence: [...evidence, 'matched save-draft wording'] };
  }
  if (AMBIGUOUS_RE.test(trimmed)) {
    return { category: 'ambiguous', evidence: [...evidence, 'ambiguous action label'] };
  }
  if (isSubmitType && !hasNextInRegion) {
    return {
      category: 'ambiguous',
      evidence: [...evidence, 'submit button with non-standard label — confirm manually']
    };
  }
  return undefined;
}

export function discoverApplicationActions(
  doc: Document,
  win: Window,
  roots: Array<Document | ShadowRoot>,
  activeRegionEl: Element | null,
  regionId: string,
  frameId: number,
  documentId: string,
  stableKeyFn: (el: Element) => string
): ApplicationAction[] {
  actionLocators.clear();
  const seen = new Set<Element>();
  const scopeRoots: Array<Element | Document | ShadowRoot> = activeRegionEl ? [activeRegionEl] : roots;
  const raw: Array<{ el: Element; label: string }> = [];

  for (const sr of scopeRoots) {
    const candidates = sr.querySelectorAll(
      'button, input[type="submit"], input[type="button"], [role="button"], a[role="button"], lyte-button button'
    );
    for (const el of candidates) {
      if (seen.has(el)) continue;
      if (
        el.closest(
          '[data-applypilot-indicator], .select2-container, .select2-dropdown, [role="listbox"], [role="menu"], [role="tablist"], [role="group"], nav, header'
        )
      ) {
        continue;
      }
      if (el.hasAttribute('aria-pressed')) continue;
      if (!isVisible(el, win)) continue;
      if (el.tagName === 'A' && el.getAttribute('role') !== 'button') continue;
      const label = buttonLabel(el);
      if (!label) continue;
      seen.add(el);
      raw.push({ el, label });
    }
  }

  const hasExplicitForward = raw.some((r) => {
    const t = r.label.replace(/[→➔➜›»↗←‹«]+/g, '').trim();
    return NEXT_RE.test(t) || CONTINUE_RE.test(t) || SAVE_CONTINUE_RE.test(t) || REVIEW_RE.test(t);
  });

  const actions: ApplicationAction[] = [];
  for (const { el, label } of raw) {
    const cls = classifyAction(el, label, hasExplicitForward);
    if (!cls) continue;
    const key = stableKeyFn(el);
    const disabled =
      (el instanceof HTMLButtonElement && el.disabled) ||
      (el instanceof HTMLInputElement && el.disabled) ||
      el.getAttribute('aria-disabled') === 'true' ||
      el.hasAttribute('disabled');
    actionLocators.set(key, el);
    actions.push({
      id: `${documentId}:action:${key}`,
      key,
      label,
      category: cls.category,
      regionId,
      frameId,
      documentId,
      enabled: !disabled,
      disabledReason: disabled ? 'Disabled on the website — complete required fields first.' : undefined,
      evidence: cls.evidence,
      isFinalSubmission: cls.category === 'submit',
      isNavigation: ['next', 'continue', 'review', 'back'].includes(cls.category)
    });
  }

  void doc;
  return actions;
}

export function pickPrimaryAndBackActions(actions: ApplicationAction[]): {
  primary?: ApplicationAction;
  back?: ApplicationAction;
} {
  const back = actions.find((a) => a.category === 'back');
  const order: ActionCategory[] = ['continue', 'next', 'review', 'submit'];
  let primary: ApplicationAction | undefined;
  for (const cat of order) {
    const matches = actions.filter((a) => a.category === cat);
    if (!matches.length) continue;
    primary = matches.find((a) => a.enabled) || matches[0];
    break;
  }
  return { primary, back };
}

export function clickApplicationAction(
  key: string,
  expectedLabel: string,
  focusOnly = false
): { ok: boolean; reason?: string; clickedLabel?: string } {
  const el = actionLocators.get(key);
  if (!el || !el.isConnected) {
    return { ok: false, reason: 'That button is no longer on the page — rescanning.' };
  }
  const win = el.ownerDocument.defaultView || window;
  if (!isVisible(el, win)) {
    return { ok: false, reason: 'That button is currently hidden on the page.' };
  }
  const liveLabel = buttonLabel(el);
  if (expectedLabel && liveLabel.toLowerCase() !== expectedLabel.toLowerCase()) {
    return { ok: false, reason: 'The page button changed — review the updated action before clicking.' };
  }
  const disabled =
    (el instanceof HTMLButtonElement && el.disabled) ||
    (el instanceof HTMLInputElement && el.disabled) ||
    el.getAttribute('aria-disabled') === 'true' ||
    el.hasAttribute('disabled');
  if (disabled) {
    return { ok: false, reason: 'That button is disabled — complete the required fields first.' };
  }
  const category = classifyAction(el, liveLabel, false)?.category;
  if (focusOnly && category === 'submit' && el instanceof HTMLElement) {
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
    return { ok: true };
  }
  if (focusOnly || !category || !['next', 'continue', 'review', 'back'].includes(category))
    return { ok: false, reason: 'Activate this action directly on the website.' };
  try {
    (el as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
    (el as HTMLElement).focus({ preventScroll: true });
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    if (el instanceof HTMLElement) el.click();
    else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return { ok: true, clickedLabel: liveLabel };
  } catch {
    return { ok: false, reason: 'Could not activate the website button — click it directly on the page.' };
  }
}

// --- Universal validation error detection (no site-specific CSS rules) ---

const ERROR_TEXT_RE =
  /\b(?:required|is\s+required|field\s+is\s+required|cannot\s+be\s+(?:empty|blank)|must\s+(?:not\s+be\s+empty|be\s+valid|be\s+at\s+least|match|select|accept|agree)|please\s+(?:enter|provide|select|choose|fill|upload|complete|accept|agree|enter\s+a\s+valid)|invalid|not\s+valid|format\s+is\s+invalid|too\s+short|too\s+long|fix\s+(?:the\s+)?errors?)\b/i;

export function detectValidationIssues(
  doc: Document,
  win: Window,
  activeRegionEl: Element | null,
  questions: UniversalQuestion[],
  elementLocators: Map<string, Element[]>
): ValidationIssue[] {
  const scope: Element | Document = activeRegionEl || doc;
  const issues: ValidationIssue[] = [];
  const seenMsg = new Set<string>();
  const addIssue = (
    message: string,
    source: ValidationIssue['source'],
    fieldKey?: string,
    questionLabel?: string
  ) => {
    const cleaned = clean(message, 220);
    if (!cleaned || cleaned.length < 3) return;
    const dedupe = `${fieldKey || ''}|${cleaned.toLowerCase()}`;
    if (seenMsg.has(dedupe)) return;
    seenMsg.add(dedupe);
    issues.push({
      id: `val-${issues.length}`,
      fieldKey,
      questionLabel,
      message: cleaned,
      source
    });
  };

  for (const q of questions) {
    if (!q.controlKey) continue;
    const el = elementLocators.get(q.controlKey)?.[0];
    if (!el || !el.isConnected) continue;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      if (el.validity && !el.validity.valid && el.validationMessage) {
        addIssue(el.validationMessage, 'native', q.controlKey, q.originalText);
      }
    }
    if (el.getAttribute('aria-invalid') === 'true') {
      const errIds = (el.getAttribute('aria-errormessage') || el.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter(Boolean);
      let foundAria = false;
      for (const id of errIds) {
        const node = doc.getElementById(id);
        const msg = clean(node?.textContent, 200);
        if (msg && isVisible(node!, win) && ERROR_TEXT_RE.test(msg)) {
          addIssue(msg, 'aria', q.controlKey, q.originalText);
          foundAria = true;
        }
      }
      if (!foundAria) {
        const nearby = el.parentElement?.parentElement?.querySelector(
          '[role="alert"], .error, .invalid-feedback, .field-error, [data-error]'
        );
        const msg = clean(nearby?.textContent, 200);
        if (msg && isVisible(nearby!, win)) {
          addIssue(msg, 'nearby-text', q.controlKey, q.originalText);
        } else {
          addIssue('Please check this field.', 'aria', q.controlKey, q.originalText);
        }
      }
    }
  }

  for (const alertEl of scope.querySelectorAll(
    '[role="alert"], [aria-live="assertive"], .invalid-feedback, .error-message, .field-error'
  )) {
    if (alertEl.closest('[data-applypilot-indicator]') || !isVisible(alertEl, win)) continue;
    const msg = clean(alertEl.textContent, 200);
    if (!msg || !ERROR_TEXT_RE.test(msg)) continue;
    let matchedQ: UniversalQuestion | undefined;
    for (const q of questions) {
      if (!q.controlKey) continue;
      const el = elementLocators.get(q.controlKey)?.[0];
      if (!el) continue;
      const container = el.closest('fieldset, [role="listitem"], .form-group, .field, .row, div');
      if (container && container.contains(alertEl) && container !== doc.body && container !== activeRegionEl) {
        matchedQ = q;
        break;
      }
    }
    addIssue(
      msg,
      alertEl.getAttribute('role') === 'alert' ? 'dom-alert' : 'nearby-text',
      matchedQ?.controlKey,
      matchedQ?.originalText
    );
  }

  return issues.slice(0, 20);
}

export function classifyNavOrSubmitLabel(
  rawLabel: string,
  opts?: { isSubmitType?: boolean; hasMultipleControlsInForm?: boolean; hasForwardSibling?: boolean }
): 'final' | 'step' | 'none' {
  const trimmed = rawLabel.replace(/[→➔➜›»↗←‹«]+/g, '').trim();
  if (!trimmed || trimmed.length > 60) return 'none';
  if (EXCLUDE_ACTION_RE.test(trimmed)) return 'none';
  if (SAVE_CONTINUE_RE.test(trimmed) || CONTINUE_RE.test(trimmed) || NEXT_RE.test(trimmed) || BACK_RE.test(trimmed) || REVIEW_RE.test(trimmed)) {
    return 'step';
  }
  if (FINAL_SUBMIT_RE.test(trimmed)) {
    if (
      /^(?:submit|send)$/i.test(trimmed) &&
      opts?.hasForwardSibling
    ) {
      return 'step';
    }
    return 'final';
  }
  if (opts?.isSubmitType && !opts?.hasForwardSibling && opts?.hasMultipleControlsInForm) {
    return 'final';
  }
  if (opts?.isSubmitType && opts?.hasForwardSibling) {
    return 'step';
  }
  return 'none';
}

// --- Conservative, evidence-based submission verification ---

const CONFIRM_RE =
  /\b(?:(?:application|form|response|submission|answers?)\s+(?:has\s+been\s+|have\s+been\s+|was\s+|were\s+|is\s+)?(?:successfully\s+)?(?:submitted|recorded|received|completed)|(?:thank\s+you|thanks)\s+for\s+(?:applying|your\s+(?:application|response|submission)|submitting|completing(?:\s+(?:this|the)\s+(?:form|application))?)|we\s+(?:have\s+)?received\s+your\s+(?:application|response|submission|details)|(?:submission|response|application)\s+(?:confirmed|received|recorded|successful|complete)|successfully\s+submitted|candidature\s+(?:a\s+été\s+)?(?:envoyée|reçue|enregistrée)|r[eé]ponse\s+(?:a\s+été\s+)?enregistr[eé]e|solicitud\s+(?:ha\s+sido\s+)?(?:enviada|recibida)|respuesta\s+(?:ha\s+sido\s+)?registrada|bewerbung\s+(?:wurde\s+)?(?:erfolgreich\s+)?(?:gesendet|eingegangen|abgeschickt)|antwort\s+(?:wurde\s+)?(?:erfolgreich\s+)?(?:gespeichert|gesendet|übermittelt)|candidatura\s+(?:enviada|recebida|inviata))\b/i;

const NEGATION_OR_FUTURE_RE =
  /\b(?:not\s+(?:yet\s+)?(?:been\s+)?(?:submitted|recorded|received|complete)|hasn['’]t\s+been|haven['’]t\s+been|wasn['’]t\s+|weren['’]t\s+|cannot\s+(?:be\s+)?(?:submitted|recorded)|could\s+not\s+(?:be\s+)?(?:submitted|recorded)|unable\s+to\s+(?:submit|record)|failed\s+to\s+(?:submit|record)|before\s+(?:you\s+submit|submitting|your\s+(?:application|response)\s+is)|once\s+(?:submitted|your\s+(?:application|response)\s+is)|after\s+(?:you\s+submit|submitting)|when\s+(?:you\s+submit|your\s+(?:application|response)\s+is)|if\s+(?:your\s+(?:application|response)\s+is|submission\s+fail)|please\s+(?:submit|complete\s+and\s+submit)|click\s+submit|draft\s+saved|progress\s+saved|saved\s+as\s+draft|for\s+later)\b/i;

const SUBMIT_ERROR_RE =
  /\b(?:submission\s+(?:failed|error|unsuccessful)|failed\s+to\s+submit|could\s+not\s+(?:submit|record\s+your\s+response|send\s+your\s+(?:application|response|form))|unable\s+to\s+(?:submit|record\s+your\s+response|send\s+your\s+(?:application|response|form))|error\s+(?:while\s+)?submitting|something\s+went\s+wrong\s+(?:while\s+)?(?:submitting|sending))\b/i;

const REF_NUM_RE =
  /\b(?:reference|confirmation|application|tracking)\s*(?:number|no\.?|id|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,24})/i;

export function detectSubmissionOutcome(
  doc: Document,
  win: Window,
  checkSubmission: boolean,
  opts?: {
    formReplaced?: boolean;
    baseline?: ReadonlySet<string>;
    collect?: Set<string>;
    roots?: Array<Document | ShadowRoot>;
  }
): SubmissionOutcome {
  if (!checkSubmission) return { status: 'none', evidence: [] };
  // Prefer specific status/heading/paragraph nodes before broader container wrappers
  // so message text does not concatenate adjacent block elements without spaces.
  const orderedSelectors = [
    '[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]',
    'h1, h2, h3, h4, p, [role="heading"], span, strong, output',
    '[role="dialog"], main, section, article, div'
  ];
  const seen = new Set<Element>();
  const candidates: Element[] = [];
  for (const sel of orderedSelectors) {
    for (const el of (opts?.roots || [doc]).flatMap(root => [...root.querySelectorAll(sel)])) {
      if (!seen.has(el)) {
        seen.add(el);
        candidates.push(el);
      }
    }
  }
  const evidence: string[] = [];
  const failureEvidence: string[] = [];
  let message: string | undefined;
  let failureMessage: string | undefined;
  let referenceNumber: string | undefined;

  const baseline = [...(opts?.baseline || [])];
  for (const el of candidates) {
    if (el.closest('[data-applypilot-indicator], nav, header, footer, script, style, [contenteditable=true], textarea, select')) continue;
    const isStatusNode = el.matches('[role="status"], [role="alert"], [aria-live]');
    const isHeadingOrPara = el.matches('h1, h2, h3, h4, p');
    const visible = el instanceof HTMLElement ? el.innerText : el.textContent;
    const txt = clean(visible?.trim() || (isStatusNode ? el.getAttribute('aria-label') : ''), 400);
    if (!txt || txt.length > 360) continue;
    if (!isStatusNode && !isHeadingOrPara && el.children.length > 8) continue;
    // Skip large wrappers that still contain active inputs.
    if (!isStatusNode && !isHeadingOrPara && el.querySelector('input:not([type="hidden"]), textarea, select')) continue;
    if (!isVisible(el, win)) continue;

    // Ignore banners (and their enclosing wrappers) that predate this attempt.
    if (baseline.some(old => txt.includes(old))) continue;
    if (SUBMIT_ERROR_RE.test(txt)) {
      opts?.collect?.add(txt);
      if (!failureMessage) failureMessage = txt;
      const e = `${isStatusNode ? 'accessible error announcement' : 'visible submission error'}: "${txt.slice(0, 120)}"`;
      if (!failureEvidence.includes(e)) failureEvidence.push(e);
      continue;
    }

    if (CONFIRM_RE.test(txt) && !NEGATION_OR_FUTURE_RE.test(txt) &&
        !/\b(?:not|never|hasn['’]t|wasn['’]t)\s+(?:been\s+)?successfully submitted\b/i.test(txt) &&
        !/\b(?:profile|feedback|survey|newsletter|payment|upload|test|draft)\s+(?:was\s+)?successfully submitted\b/i.test(txt) &&
        (opts?.formReplaced || opts?.collect || !/\b(?:application|submission|response|form)\s+(?:is\s+)?complete(?:d)?\b/i.test(txt)) &&
        !/\b(?:if|when|once|until|after|example|sample|previous|prior|last|already|not successfully)\b/i.test(txt.split(/[.!?]/)[0])) {
      opts?.collect?.add(txt);
      if (!message) message = txt;
      const kind = isStatusNode ? 'accessible status announcement' : 'visible confirmation text';
      const e = `${kind}: "${txt.slice(0, 120)}"`;
      if (!evidence.includes(e)) evidence.push(e);
    }
    const refMatch = txt.match(REF_NUM_RE);
    if (refMatch && /\d/.test(refMatch[1]) && !NEGATION_OR_FUTURE_RE.test(txt)) {
      opts?.collect?.add(txt);
      if (referenceNumber) continue;
      referenceNumber = refMatch[1];
      evidence.push(`reference identifier: ${referenceNumber}`);
    }
    if (!opts?.collect && evidence.length >= 4) break;
  }

  if (failureEvidence.length > 0) {
    return {
      status: 'failed',
      evidence: failureEvidence,
      message: failureMessage,
      formReplaced: opts?.formReplaced
    };
  }

  if (opts?.formReplaced && referenceNumber &&
      /\/(?:thank-?you|confirmed|confirmation|submitted|success)\/?$/i.test(win.location.pathname)) {
    return { status: 'verified', referenceNumber, evidence: [...evidence, 'confirmation route with receipt and no remaining form'], formReplaced: true };
  }
  if (
    evidence.some(
      (e) => e.startsWith('visible confirmation text:') || e.startsWith('accessible status announcement:')
    )
  ) {
    if (opts?.formReplaced) evidence.push('form replaced by confirmation view');
    return { status: 'verified', evidence, referenceNumber, message, formReplaced: opts?.formReplaced };
  }
  return {
    status: 'unconfirmed',
    evidence: [
      opts?.formReplaced
        ? 'The form disappeared, but no unambiguous confirmation message was detected.'
        : 'No explicit confirmation or thank-you message was detected on the page.'
    ],
    formReplaced: opts?.formReplaced
  };
}
