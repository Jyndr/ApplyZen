import { changeGenerated, forgetGenerated } from './generated-fill';
import {
  clearUniversalLocators,
  extractUniversalDocument,
  getUniversalLocators
} from '../extraction/questions/question-extractor';
import {
  classifyNavOrSubmitLabel,
  clickApplicationAction,
  detectSubmissionOutcome
} from './application-actions';
import { applicationContext, applyFill, focusSubmitButton } from './dom-interaction';

const FLAG = '__applypilotUniversalInstalled';
const globalObj = window as unknown as Record<string, unknown>;

if (!globalObj[FLAG]) {
  globalObj[FLAG] = true;

  let active = false;
  let sessionId = '';
  let frameId = 0;
  let incrementalRescans = 0;
  let preferredRegionId: string | undefined;
  let checkSubmissionPending = false;
  let submissionReset = false;
  let writeVersion = 0;
  let awaitingNativeValidation = false;
  const submissionBaseline = new Set<string>();
  function captureBaseline() {
    submissionBaseline.clear();
    detectSubmissionOutcome(document, window, true, { roots: [document, ...observedRoots], collect: submissionBaseline });
  }
  let hadFormFields = false;
  let observer: MutationObserver | undefined;
  let mutationTimer: ReturnType<typeof setTimeout> | undefined;
  let inputTimer: ReturnType<typeof setTimeout> | undefined;
  let clickTimer: ReturnType<typeof setTimeout> | undefined;
  let urlPollTimer: ReturnType<typeof setInterval> | undefined;
  let actionTimers: Array<ReturnType<typeof setTimeout>> = [];
  let settleTimers: Array<ReturnType<typeof setTimeout>> = [];
  let lastUrl = '';

  const RELEVANT_NODE_RE =
    'input, textarea, select, form, fieldset, dialog, main, section, article, h1, h2, h3, [data-job-id], [data-application-id], [role="dialog"], [role="alert"], [role="status"], [aria-live], [aria-invalid], [role="listitem"], [role="radiogroup"], [role="radio"], [role="listbox"], [role="option"], [role="combobox"], [role="checkbox"], [aria-checked], [aria-selected], [contenteditable="true"], [class*="confirm"], [class*="success"], [class*="complete"], [class*="error"], lyte-dropdown, rec-form-component';

  function isRelevantMutation(mutation: MutationRecord): boolean {
    const target = mutation.target;
    if (target instanceof Element && target.closest('[data-applypilot-indicator]')) return false;
    if (mutation.type === 'childList') {
      if (
        target instanceof Element &&
        target.matches(
          'p, li, h1, h2, h3, h4, h5, label, legend, [role="heading"], [role="status"], [role="alert"], [aria-live], [data-job-id], [data-application-id]'
        )
      ) {
        return true;
      }
      for (const n of [...mutation.addedNodes, ...mutation.removedNodes]) {
        if (n instanceof Element) {
          if (n.matches(RELEVANT_NODE_RE) || n.querySelector(RELEVANT_NODE_RE) || n.shadowRoot) {
            return true;
          }
          if (/^H[1-4]$|^LABEL$|^LEGEND$|^P$|^STRONG$/.test(n.tagName) && n.textContent?.trim()) return true;
        }
      }
      return false;
    }
    if (mutation.type === 'attributes' && target instanceof Element) {
      return (
        target.matches(RELEVANT_NODE_RE) ||
        target.matches('label,legend,[role=heading],.w-slide, [role="tabpanel"], [aria-roledescription="slide"]') ||
        !!target.querySelector(RELEVANT_NODE_RE)
      );
    }
    if (mutation.type === 'characterData' && target.parentElement) {
      return !!target.parentElement.closest(
        'h1, h2, h3, [data-job-id], [data-application-id], label, legend, [role="heading"], [role="listitem"], [role="status"], [role="alert"], [aria-live], form, [role="dialog"], main, section, article'
      );
    }
    return false;
  }

  function clearSettleTimers() {
    for (const t of settleTimers) clearTimeout(t);
    settleTimers = [];
  }

  function scheduleDelayedRenderChecks() {
    clearSettleTimers();
    settleTimers = [280, 800, 1700].map((delay) =>
      setTimeout(() => {
        if (!active) return;
        const result = runExtraction('incremental');
        if (!result) return;
        if (
          result.questions.length > 0 ||
          result.submissionOutcome?.status === 'verified' ||
          result.submissionOutcome?.status === 'failed'
        ) {
          clearSettleTimers();
          void chrome.runtime
            .sendMessage({ type: 'applypilot:extraction-update', sessionId, frameId, result })
            .catch(() => {});
        }
      }, delay)
    );
  }

  function runExtraction(scanMode: 'full' | 'incremental') {
    if (!active) return undefined;
    if (scanMode === 'incremental') incrementalRescans++;
    const result = extractUniversalDocument(document, {
      sessionId,
      frameId,
      scanMode,
      incrementalRescans,
      preferredRegionId,
      checkSubmission: checkSubmissionPending,
      submissionBaseline
    });
    const formDisappeared = hadFormFields && result.questions.length === 0;
    if (result.questions.length > 0) hadFormFields = true;
    // Also detect form-replaced confirmation views even if the submit click label was unconventional.
    if (!checkSubmissionPending && formDisappeared) {
      const outcome = detectSubmissionOutcome(document, window, true, { formReplaced: true, roots: [document, ...observedRoots], baseline: submissionBaseline });
      if (outcome.status === 'verified' || outcome.status === 'failed') result.submissionOutcome = outcome;
    }
    if (checkSubmissionPending && result.submissionOutcome?.status === 'unconfirmed' &&
        !submissionReset && result.validationIssues?.length && result.questions.some(q => q.answerState === 'has-value')) {
      result.submissionOutcome.validationBlocked = true;
    }
    lastUrl = location.href;
    return result;
  }

  // Serialize readback windows across panel, AI and automatic fills. Otherwise
  // a second authorized edit looks like collateral damage to the first one.
  let writing = Promise.resolve();
  const committed = new Set<Element>();
  const typed = new Set<Element>();
  function emitUpdate(scanMode: 'incremental' | 'full' = 'incremental', beforeSubmit = false) {
    if (!active) return;
    try {
      const result = runExtraction(scanMode);
      if (!result) return;
      const { elements } = getUniversalLocators();
      const keysFor = (edits: Set<Element>) => {
        const keys: string[] = [];
        if (!edits.size) return keys;
        for (const { controlKey } of result.questions) {
          if (controlKey && elements.get(controlKey)?.some(el => [...edits].some(node => el.contains(node))))
            keys.push(controlKey);
        }
        return keys;
      };
      const editedKeys = keysFor(committed);
      const userEdits = [...new Set([...editedKeys, ...keysFor(typed)])];
      committed.clear();
      typed.clear();
      void chrome.runtime
        .sendMessage({
          type: 'applypilot:extraction-update',
          sessionId,
          frameId,
          editedKeys,
          userEdits,
          beforeSubmit,
          result
        })
        .catch(() => {
          // Panel may have closed; keep silent without leaking errors to page.
        });
    } catch {
      // Fault isolation: never break host page execution.
    }
  }

  const onInput = (event: Event) => {
    if (!active) return;
    const t = event.target;
    if (t instanceof Element && t.closest('[data-applypilot-indicator]')) return;
    const target = event.composedPath()[0];
    if (event.isTrusted && target instanceof Element && event.type !== 'focusout') {
      forgetGenerated(target);
      typed.add(target);
    }
    if (event.type === 'focusout' && !(target instanceof Element && target.matches('[contenteditable=true]'))) return;
    if (event.isTrusted && target instanceof Element &&
        (event.type === 'change' || (event.type === 'focusout' && target.matches('[contenteditable=true]'))))
      committed.add(target);
    if (inputTimer) clearTimeout(inputTimer);
    inputTimer = setTimeout(() => emitUpdate('incremental'), 200);
  };

  const onReset = (event: Event) => {
    if (!active) return;
    const t = event.target;
    if (t instanceof Element && t.closest('[data-applypilot-indicator]')) return;
    if (checkSubmissionPending) submissionReset = true;
    if (inputTimer) clearTimeout(inputTimer);
    inputTimer = setTimeout(() => emitUpdate('incremental'), 120);
  };

  function markStepNavIntent() {
    preferredRegionId = undefined;
    submissionReset = awaitingNativeValidation = checkSubmissionPending = false;
    void chrome.runtime
      .sendMessage({ type: 'applypilot:website-step-nav', sessionId, frameId, origin: location.origin })
      .catch(() => {});
  }

  function markFinalSubmitIntent(submitted = false) {
    // Capture the last trusted edit before site handlers clear or replace the form.
    // A click and its native submit are one attempt, with a shared baseline.
    awaitingNativeValidation = !submitted;
    if (!submitted) setTimeout(() => { awaitingNativeValidation = false; }, 0);
    if (!submitted || !checkSubmissionPending) {
      writeVersion++;
      captureBaseline();
      submissionReset = false;
      checkSubmissionPending = true;
      emitUpdate('incremental', true);
    }
    void chrome.runtime
      .sendMessage({ type: 'applypilot:website-submit', sessionId, frameId, origin: location.origin, submitted })
      .catch(() => {});
  }

  const onInvalid = () => {
    if (!active || !checkSubmissionPending || !awaitingNativeValidation) return;
    awaitingNativeValidation = checkSubmissionPending = false;
    void chrome.runtime.sendMessage({ type: 'applypilot:website-invalid', sessionId }).catch(() => {});
  };

  function hasForwardStepButton(scope: Element | null): boolean {
    if (!scope) return false;
    for (const el of scope.querySelectorAll('button, input[type="button"], input[type="submit"], [role="button"]')) {
      const lbl = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('value') || '').trim();
      if (/^(?:next|continue|save\s*(?:&|and)\s*(?:continue|next)|proceed|review)\b/i.test(lbl)) return true;
    }
    return false;
  }

  const onClick = (event: Event) => {
    if (!active) return;
    const t = event.target;
    if (t instanceof Element && t.closest('[data-applypilot-indicator]')) return;
    if (event.isTrusted) {
      const choice = event.composedPath().find(el => el instanceof Element &&
        el.matches('[role=option], [role=radio], [role=checkbox]'));
      if (choice instanceof Element) {
        committed.add(choice);
        const list = choice.closest('[role=listbox]');
        if (list?.id) {
          const root = list.getRootNode() as Document | ShadowRoot;
          for (const owner of root.querySelectorAll('[aria-controls], [aria-owns]'))
            if ([owner.getAttribute('aria-controls'), owner.getAttribute('aria-owns')].some(ids =>
              ids?.split(/\s+/).includes(list.id))) committed.add(owner);
        }
      }
    }
    const button =
      t instanceof Element
        ? t.closest('button, input[type="submit"], input[type="button"], [role="button"], a[href]')
        : null;
    const label = (
      button?.getAttribute('aria-label') ||
      button?.textContent ||
      button?.getAttribute('value') ||
      ''
    ).trim();
    const form = button?.closest('form,[role="form"],main') || document.body;
    const controlCount = form
      ? form.querySelectorAll(
          'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select, [role="listitem"]'
        ).length
      : 0;
    const isSubmitType =
      (button instanceof HTMLButtonElement || button instanceof HTMLInputElement) &&
      (button.getAttribute('type') || '').toLowerCase() === 'submit';
    const intent = button
      ? classifyNavOrSubmitLabel(label, {
          isSubmitType,
          hasMultipleControlsInForm: controlCount >= 1,
          hasForwardSibling:
            !!button && !/^(?:next|continue|save\s*(?:&|and)\s*(?:continue|next)|proceed|review)\b/i.test(label)
              ? hasForwardStepButton(form)
              : false
        })
      : 'none';
    if (intent === 'final') {
      markFinalSubmitIntent();
    } else if (intent === 'step' || button?.matches('[rel="next"],[rel="prev"]')) {
      markStepNavIntent();
    }
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      if (location.href !== lastUrl) onRouteChange();
      else emitUpdate('incremental');
    }, 450);
  };

  const onSubmit = (event: SubmitEvent) => {
    if (!active) return;
    const form = event.target instanceof Element ? event.target : null;
    const submitter = event.submitter;
    const label = (
      submitter?.getAttribute('aria-label') ||
      submitter?.textContent ||
      submitter?.getAttribute('value') ||
      ''
    ).trim();
    const forwardSibling = hasForwardStepButton(form);
    const intent = label
      ? classifyNavOrSubmitLabel(label, {
          isSubmitType: true,
          hasMultipleControlsInForm: true,
          hasForwardSibling: forwardSibling && !/^(?:next|continue|proceed|save)/i.test(label)
        })
      : forwardSibling
        ? 'step'
        : 'final';
    if (intent === 'final') markFinalSubmitIntent(true);
    else if (intent === 'step') markStepNavIntent();
  };

  const onRouteChange = () => {
    if (!active) return;
    if (location.href !== lastUrl) {
      const prevUrl = lastUrl;
      lastUrl = location.href;
      preferredRegionId = undefined;
      void chrome.runtime
        .sendMessage({
          type: 'applypilot:session-navigated',
          sessionId,
          frameId,
          fromUrl: prevUrl,
          toUrl: location.href
        })
        .catch(() => {});
      emitUpdate('full');
      scheduleDelayedRenderChecks();
    }
  };

  // A document observer does not cross shadow boundaries. Reuse the same observer
  // for accessible roots, so disconnect() releases every observation on Stop Scan.
  const observedRoots = new Set<ShadowRoot>();
  function observeOpenRoots(root: ParentNode, options: MutationObserverInit) {
    for (const element of root.querySelectorAll('*')) {
      if (!element.shadowRoot) continue;
      if (!observedRoots.has(element.shadowRoot)) {
        observer?.observe(element.shadowRoot, options);
        observedRoots.add(element.shadowRoot);
      }
      observeOpenRoots(element.shadowRoot, options);
    }
  }

  function startMonitoring() {
    if (observer || !document.body) return;
    let options: MutationObserverInit;
    observer = new MutationObserver((mutations) => {
      if (!active) return;
      if (location.href !== lastUrl) onRouteChange();
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.shadowRoot && !observedRoots.has(node.shadowRoot)) {
            observer?.observe(node.shadowRoot, options);
            observedRoots.add(node.shadowRoot);
          }
          observeOpenRoots(node, options);
        }
      }
      if (!checkSubmissionPending && !mutations.some(isRelevantMutation)) return;
      if (checkSubmissionPending && mutationTimer) return;
      if (mutationTimer) clearTimeout(mutationTimer);
      mutationTimer = setTimeout(() => {
        mutationTimer = undefined;
        emitUpdate('incremental');
      }, checkSubmissionPending ? 60 : 350);
    });
    options = {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        'hidden',
        'style',
        'class',
        'aria-hidden',
        'aria-expanded',
        'aria-checked',
        'aria-selected',
        'aria-invalid',
        'aria-label', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'for', 'placeholder', 'maxlength', 'minlength', 'inert',
        'open',
        'required',
        'aria-required',
        'disabled',
        'data-job-id',
        'data-application-id',
        'action'
      ]
    };
    observer.observe(document.body, options);
    observeOpenRoots(document.body, options);
    document.addEventListener('input', onInput, true);
    document.addEventListener('change', onInput, true);
    document.addEventListener('focusout', onInput, true);
    document.addEventListener('reset', onReset, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('invalid', onInvalid, true);
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    // Catch History API pushState/replaceState transitions that emit no popstate or immediate DOM mutation.
    // Runs strictly while this explicitly activated session is active; cleared in stopMonitoring().
    urlPollTimer = setInterval(() => {
      if (active && location.href !== lastUrl) onRouteChange();
    }, 500);
  }

  function stopMonitoring() {
    writeVersion++;
    awaitingNativeValidation = false;
    committed.clear();
    typed.clear();
    active = false;
    sessionId = '';
    incrementalRescans = 0;
    preferredRegionId = undefined;
    checkSubmissionPending = false;
    submissionReset = false;
    submissionBaseline.clear();
    hadFormFields = false;
    for (const t of actionTimers) clearTimeout(t);
    actionTimers = [];
    clearSettleTimers();
    if (urlPollTimer) {
      clearInterval(urlPollTimer);
      urlPollTimer = undefined;
    }
    if (observer) {
      observer.disconnect();
      observer = undefined;
      observedRoots.clear();
    }
    if (mutationTimer) {
      clearTimeout(mutationTimer);
      mutationTimer = undefined;
    }
    if (inputTimer) {
      clearTimeout(inputTimer);
      inputTimer = undefined;
    }
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = undefined;
    }
    document.removeEventListener('input', onInput, true);
    document.removeEventListener('change', onInput, true);
    document.removeEventListener('focusout', onInput, true);
    document.removeEventListener('reset', onReset, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('submit', onSubmit, true);
    document.removeEventListener('invalid', onInvalid, true);
    window.removeEventListener('popstate', onRouteChange);
    window.removeEventListener('hashchange', onRouteChange);
    clearUniversalLocators();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'applypilot:ping') {
      sendResponse({ ok: true, active, sessionId, frameId });
      return false;
    }

    if (msg?.type === 'applypilot:start-scan') {
      stopMonitoring();
      active = true;
      sessionId = typeof msg.sessionId === 'string' && msg.sessionId ? msg.sessionId : crypto.randomUUID();
      checkSubmissionPending = !!msg.checkSubmission;
      frameId = typeof msg.frameId === 'number' ? msg.frameId : 0;
      incrementalRescans = 0;
      lastUrl = location.href;
      try {
        const result = runExtraction('full');
        startMonitoring();
        if (!checkSubmissionPending) captureBaseline();
        if (result && result.questions.length === 0 && !checkSubmissionPending) {
          scheduleDelayedRenderChecks();
        }
        sendResponse({ ok: true, result });
      } catch (e) {
        stopMonitoring();
        sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) });
      }
      return true;
    }

    if (msg?.type === 'applypilot:rescan') {
      if (!active || (msg.sessionId && msg.sessionId !== sessionId)) {
        sendResponse({ ok: false, reason: 'Scan session is not active — click Start Scan.' });
        return false;
      }
      try {
        const result = runExtraction('full');
        sendResponse({ ok: true, result });
      } catch (e) {
        sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) });
      }
      return true;
    }

    if (msg?.type === 'applypilot:stop-scan') {
      stopMonitoring();
      sendResponse({ ok: true, stopped: true });
      return false;
    }

    if (msg?.type === 'applypilot:generated-fill') {
      if (!active || msg.sessionId !== sessionId || msg.applicationSession !== applicationContext(document).session) {
        sendResponse({ ok: false, reason: 'Application changed. Rescan before continuing.' });
        return false;
      }
      const version = writeVersion;
      writing = writing.then(async () => {
        if (!active || msg.sessionId !== sessionId || msg.applicationSession !== applicationContext(document).session)
          return sendResponse({ ok: false, reason: 'Application changed. Rescan before continuing.' });
        const scan = runExtraction('incremental');
        const { elements } = getUniversalLocators();
        const editing = elements.get(msg.key)?.some(el => [...typed].some(node => el === node || el.contains(node)));
        if (editing || version !== writeVersion || submissionReset || scan?.submissionOutcome?.status === 'verified')
          return sendResponse({ ok: false, reason: 'The website field changed.' });
        // A trusted edit can arrive during the delayed readback. Record only a
        // witnessed insertion here, never report acceptance until verification.
        const target = elements.get(msg.key)?.[0];
        const native = target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
        const blank = native && !target.value;
        const changing = changeGenerated(msg, scan, elements);
        if (!msg.undo && blank && target.value === msg.value)
          void chrome.runtime.sendMessage({ type: 'applypilot:draft-inserted', sessionId, key: msg.key,
            documentId: msg.documentId }).catch(() => {});
        const result = await changing;
        sendResponse({ ...result, result: active && msg.sessionId === sessionId ? runExtraction('incremental') : undefined });
      })
        .catch(() => sendResponse({ ok: false, reason: 'Complete this field on the website.' }));
      return true;
    }
    if (msg?.type === 'applypilot:focus-field') {
      const unavailable = { ok: false, reason: 'This field moved or is unavailable. Use the current field on the website.' };
      if (!active || sessionId !== msg.sessionId || msg.applicationSession !== applicationContext(document).session) {
        sendResponse(unavailable);
        return false;
      }
      const live = runExtraction('incremental')?.questions.find(q =>
        q.controlKey === msg.key && q.documentId === msg.documentId && q.originalText === msg.label);
      const elements = live?.controlKey ? getUniversalLocators().elements.get(live.controlKey) || [] : [];
      const targets = elements.filter((el): el is HTMLElement => el instanceof HTMLElement &&
        el.isConnected && !!el.getClientRects().length && !el.matches(':disabled, [aria-disabled="true"]') &&
        !el.closest('[inert], [aria-hidden="true"]') && getComputedStyle(el).visibility === 'visible');
      const target = targets.find(el => el.matches(':checked, [aria-checked="true"]')) || targets[0];
      if (!target) { sendResponse(unavailable); return false; }
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
      target.focus({ preventScroll: true });
      target.animate([{ outline: '3px solid #bd603e' }, { outline: '3px solid transparent' }], 1800);
      sendResponse(target.matches(':focus, :focus-within') ? { ok: true } : unavailable);
      return false;
    }

    if (msg?.type === 'applypilot:fill' && Array.isArray(msg.items)) {
      if (!active || (msg.sessionId && msg.sessionId !== sessionId)) {
        sendResponse({ ok: false, reason: 'Scan session is stopped or changed — click Start Scan.' });
        return false;
      }
      if (msg.applicationSession && msg.applicationSession !== applicationContext(document).session) {
        sendResponse({ ok: false, reason: 'Application changed — click Rescan.' });
        return false;
      }
      const requestedSession = sessionId;
      const version = writeVersion;
      writing = writing.then(async () => {
        if (!active || requestedSession !== sessionId ||
            (msg.applicationSession && msg.applicationSession !== applicationContext(document).session))
          return sendResponse({ ok: false, reason: 'Application changed. Rescan before continuing.' });
        // An application can change steps between planning and delivery,
        // even with the same URL, form, DOM node and scan session.
        const scan = runExtraction('incremental');
        if (version !== writeVersion || submissionReset || scan?.submissionOutcome?.status === 'verified')
          return sendResponse({ ok: false, reason: 'Submission in progress.' });
        const { elements, adapters } = getUniversalLocators();
        const results = await applyFill(document, msg.items, new Map(elements), new Map(adapters),
          () => active && version === writeVersion && requestedSession === sessionId);
        const updated = active && requestedSession === sessionId ? runExtraction('incremental') : undefined;
        sendResponse({ ok: true, results, result: updated });
      })
        .catch(() => sendResponse({ ok: false, reason: 'Autofill failed on this page.' }));
      return true;
    }

    if (msg?.type === 'applypilot:click-action' || msg?.type === 'applypilot:focus-action') {
      const focusOnly = msg.type === 'applypilot:focus-action' || msg.isFinalSubmission === true;
      if (!active || (msg.sessionId && msg.sessionId !== sessionId)) {
        sendResponse({ ok: false, reason: 'Session changed — rescan before clicking.' });
        return false;
      }
      if (msg.applicationSession && msg.applicationSession !== applicationContext(document).session) {
        sendResponse({ ok: false, reason: 'Application changed — rescan before clicking.' });
        return false;
      }
      const clickRes = clickApplicationAction(String(msg.actionKey || ''), String(msg.expectedLabel || ''), focusOnly);
      if (clickRes.ok && !focusOnly) {
        preferredRegionId = undefined;
        submissionReset = awaitingNativeValidation = checkSubmissionPending = false;
        for (const t of actionTimers) clearTimeout(t);
        actionTimers = [250, 700, 1400].map((delay) =>
          setTimeout(() => {
            if (active) emitUpdate('full');
          }, delay)
        );
      }
      sendResponse(clickRes);
      return false;
    }

    if (msg?.type === 'applypilot:select-region') {
      if (!active) {
        sendResponse({ ok: false });
        return false;
      }
      preferredRegionId = typeof msg.regionId === 'string' && msg.regionId ? msg.regionId : undefined;
      const result = runExtraction('full');
      sendResponse({ ok: true, result });
      return false;
    }

    if (msg?.type === 'applypilot:focus-submit') {
      if (!active) {
        sendResponse({ ok: false });
        return false;
      }
      sendResponse(focusSubmitButton(document));
      return false;
    }

    return false;
  });
}
