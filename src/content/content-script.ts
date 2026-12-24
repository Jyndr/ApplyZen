import {
  clearUniversalLocators,
  extractUniversalDocument,
  getUniversalLocators
} from '../extraction/questions/question-extractor';
import { clickApplicationAction, detectSubmissionOutcome } from './application-actions';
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
  let submissionBaseline = '';
  let observer: MutationObserver | undefined;
  let mutationTimer: ReturnType<typeof setTimeout> | undefined;
  let inputTimer: ReturnType<typeof setTimeout> | undefined;
  let clickTimer: ReturnType<typeof setTimeout> | undefined;
  let actionTimers: Array<ReturnType<typeof setTimeout>> = [];
  let lastUrl = '';

  const RELEVANT_NODE_RE =
    'input, textarea, select, form, fieldset, dialog, h1, h2, [data-job-id], [data-application-id], [role="dialog"], [role="alert"], [aria-live], [aria-invalid], [role="listitem"], [role="radiogroup"], [role="radio"], [role="listbox"], [role="option"], [role="combobox"], [role="checkbox"], [aria-checked], [aria-selected], [contenteditable="true"], lyte-dropdown, rec-form-component';

  function isRelevantMutation(mutation: MutationRecord): boolean {
    const target = mutation.target;
    if (target instanceof Element && target.closest('[data-applypilot-indicator]')) return false;
    if (mutation.type === 'childList') {
      if (
        target instanceof Element &&
        target.matches('h1, h2, label, legend, [role="heading"], [data-job-id], [data-application-id]')
      ) {
        return true;
      }
      for (const n of [...mutation.addedNodes, ...mutation.removedNodes]) {
        if (n instanceof Element) {
          if (n.matches(RELEVANT_NODE_RE) || n.querySelector(RELEVANT_NODE_RE) || n.shadowRoot) {
            return true;
          }
          if (/^H[1-4]$|^LABEL$|^LEGEND$|^P$/.test(n.tagName) && n.textContent?.trim()) return true;
        }
      }
      return false;
    }
    if (mutation.type === 'attributes' && target instanceof Element) {
      return (
        target.matches(RELEVANT_NODE_RE) ||
        target.matches('.w-slide, [role="tabpanel"], [aria-roledescription="slide"]') ||
        !!target.querySelector(RELEVANT_NODE_RE)
      );
    }
    if (mutation.type === 'characterData' && target.parentElement) {
      return !!target.parentElement.closest(
        'h1, h2, [data-job-id], [data-application-id], label, legend, [role="heading"], [role="listitem"], form, [role="dialog"], main'
      );
    }
    return false;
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
      checkSubmission: checkSubmissionPending
    });
    if (
      result.submissionOutcome?.status === 'verified' &&
      submissionBaseline &&
      result.submissionOutcome.message === submissionBaseline
    ) {
      result.submissionOutcome = {
        status: 'unconfirmed',
        evidence: ['Confirmation text was already visible before submission.']
      };
    }
    lastUrl = location.href;
    return result;
  }

  function emitUpdate(scanMode: 'incremental' | 'full' = 'incremental') {
    if (!active) return;
    try {
      const result = runExtraction(scanMode);
      if (!result) return;
      void chrome.runtime
        .sendMessage({
          type: 'applypilot:extraction-update',
          sessionId,
          frameId,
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
    if (inputTimer) clearTimeout(inputTimer);
    inputTimer = setTimeout(() => emitUpdate('incremental'), 200);
  };

  const onReset = (event: Event) => {
    if (!active) return;
    const t = event.target;
    if (t instanceof Element && t.closest('[data-applypilot-indicator]')) return;
    if (inputTimer) clearTimeout(inputTimer);
    inputTimer = setTimeout(() => emitUpdate('incremental'), 120);
  };

  const onClick = (event: Event) => {
    if (!active) return;
    const t = event.target;
    if (t instanceof Element && t.closest('[data-applypilot-indicator]')) return;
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
    const isFinal =
      !!button &&
      (/^(?:submit|send)\s+(?:application|my application|your application)$/i.test(label) ||
        (/^(?:submit|send)$/i.test(label) &&
          !!form &&
          form.querySelectorAll(
            'input:not([type="hidden"]):not([type="submit"]), textarea, select, [role="listitem"]'
          ).length >= 2));
    if (isFinal) {
      submissionBaseline = detectSubmissionOutcome(document, window, true).message || '';
      checkSubmissionPending = true;
      emitUpdate('incremental');
      void chrome.runtime
        .sendMessage({ type: 'applypilot:website-submit', sessionId, frameId, origin: location.origin })
        .catch(() => {});
    } else if (
      button &&
      (/^(?:next|continue|proceed|previous|back)(?:\s+(?:step|page|section|application))?$/i.test(
        label.replace(/[→←›‹»«]/g, '').trim()
      ) ||
        button.matches('[rel="next"],[rel="prev"]'))
    ) {
      preferredRegionId = undefined;
      void chrome.runtime
        .sendMessage({ type: 'applypilot:website-step-nav', sessionId, frameId, origin: location.origin })
        .catch(() => {});
    }
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = setTimeout(() => emitUpdate('incremental'), 450);
  };

  const onRouteChange = () => {
    if (!active) return;
    if (location.href !== lastUrl) {
      const prevUrl = lastUrl;
      lastUrl = location.href;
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
      if (!mutations.some(isRelevantMutation)) return;
      if (mutationTimer) clearTimeout(mutationTimer);
      mutationTimer = setTimeout(() => emitUpdate('incremental'), 350);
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
    document.addEventListener('reset', onReset, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
  }

  function stopMonitoring() {
    active = false;
    sessionId = '';
    incrementalRescans = 0;
    preferredRegionId = undefined;
    checkSubmissionPending = false;
    submissionBaseline = '';
    for (const t of actionTimers) clearTimeout(t);
    actionTimers = [];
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
    document.removeEventListener('reset', onReset, true);
    document.removeEventListener('click', onClick, true);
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

    if (msg?.type === 'applypilot:fill' && Array.isArray(msg.items)) {
      if (!active || (msg.sessionId && msg.sessionId !== sessionId)) {
        sendResponse({ ok: false, reason: 'Scan session is stopped or changed — click Start Scan.' });
        return false;
      }
      if (msg.applicationSession && msg.applicationSession !== applicationContext(document).session) {
        sendResponse({ ok: false, reason: 'Application changed — click Rescan.' });
        return false;
      }
      const { elements, adapters } = getUniversalLocators();
      void applyFill(document, msg.items, elements, adapters)
        .then((results) => {
          const updated = active ? runExtraction('incremental') : undefined;
          sendResponse({ ok: true, results, result: updated });
        })
        .catch(() => sendResponse({ ok: false, reason: 'Autofill failed on this page.' }));
      return true;
    }

    if (msg?.type === 'applypilot:click-action') {
      if (!active || (msg.sessionId && msg.sessionId !== sessionId)) {
        sendResponse({ ok: false, reason: 'Session changed — rescan before clicking.' });
        return false;
      }
      if (msg.applicationSession && msg.applicationSession !== applicationContext(document).session) {
        sendResponse({ ok: false, reason: 'Application changed — rescan before clicking.' });
        return false;
      }
      if (msg.isFinalSubmission)
        submissionBaseline = detectSubmissionOutcome(document, window, true).message || '';
      const clickRes = clickApplicationAction(String(msg.actionKey || ''), String(msg.expectedLabel || ''));
      if (clickRes.ok) {
        if (msg.isFinalSubmission) {
          checkSubmissionPending = true;
        } else {
          // Reset preferredRegionId when advancing to a new step so the new dialog/form wins.
          preferredRegionId = undefined;
          checkSubmissionPending = false;
        }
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
