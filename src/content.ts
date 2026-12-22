import { applicationContext, applyFill, focusSubmitButton } from './detect';
import {
  clearUniversalLocators,
  extractUniversalDocument,
  getUniversalLocators
} from './universal-extract';

const FLAG = '__applypilotUniversalInstalled';
const globalObj = window as unknown as Record<string, unknown>;

if (!globalObj[FLAG]) {
  globalObj[FLAG] = true;

  let active = false;
  let sessionId = '';
  let frameId = 0;
  let incrementalRescans = 0;
  let observer: MutationObserver | undefined;
  let mutationTimer: ReturnType<typeof setTimeout> | undefined;
  let inputTimer: ReturnType<typeof setTimeout> | undefined;
  let clickTimer: ReturnType<typeof setTimeout> | undefined;
  let lastUrl = '';

  const RELEVANT_NODE_RE =
    'input, textarea, select, form, fieldset, [role="dialog"], [role="listitem"], [role="radiogroup"], [role="listbox"], [role="combobox"], [role="checkbox"], [contenteditable="true"], lyte-dropdown, rec-form-component';

  function isRelevantMutation(mutation: MutationRecord): boolean {
    const target = mutation.target;
    if (target instanceof Element && target.closest('[data-applypilot-indicator]')) return false;
    if (mutation.type === 'childList') {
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
      return !!target.parentElement.closest('label, legend, [role="heading"], [role="listitem"], form, [role="dialog"], main');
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
      incrementalRescans
    });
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

  const onClick = (event: Event) => {
    if (!active) return;
    const t = event.target;
    if (t instanceof Element && t.closest('[data-applypilot-indicator]')) return;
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

  function startMonitoring() {
    if (observer || !document.body) return;
    observer = new MutationObserver(mutations => {
      if (!active) return;
      if (!mutations.some(isRelevantMutation)) return;
      if (mutationTimer) clearTimeout(mutationTimer);
      mutationTimer = setTimeout(() => emitUpdate('incremental'), 350);
    });
    observer.observe(document.body, {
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
        'open',
        'required',
        'aria-required',
        'disabled',
        'data-job-id',
        'data-application-id',
        'action'
      ]
    });
    document.addEventListener('input', onInput, true);
    document.addEventListener('change', onInput, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
  }

  function stopMonitoring() {
    active = false;
    sessionId = '';
    incrementalRescans = 0;
    if (observer) {
      observer.disconnect();
      observer = undefined;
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
      if (!active) {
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
        .then(results => {
          const updated = active ? runExtraction('incremental') : undefined;
          sendResponse({ ok: true, results, result: updated });
        })
        .catch(() => sendResponse({ ok: false, reason: 'Autofill failed on this page.' }));
      return true;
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
