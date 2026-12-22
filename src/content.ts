import { applyFill, focusSubmitButton, scanDocument } from './detect';

const FLAG = '__applypilotScannerInstalled';
const globalObj = window as unknown as Record<string, unknown>;

if (!globalObj[FLAG]) {
  globalObj[FLAG] = true;
  let observer: MutationObserver | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let popupDismissed = false;
  let popupHost: HTMLElement | undefined;

  const isTopFrame = (() => {
    try {
      return window === window.top;
    } catch {
      return false;
    }
  })();

  function canShowPopupHere(): boolean {
    // Allow top frame or substantial embedded ATS frames (e.g. Greenhouse/Lever iframes).
    return isTopFrame || (window.innerWidth >= 320 && window.innerHeight >= 240);
  }

  function updatePopup(active: number, recognized: number, isForm: boolean) {
    if (popupDismissed || !isForm || !canShowPopupHere()) {
      popupHost?.remove();
      popupHost = undefined;
      return;
    }
    if (!document.body) return;
    if (!popupHost) {
      popupHost = document.createElement('div');
      popupHost.setAttribute('data-applypilot-indicator', 'true');
      popupHost.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;';
      const shadow = popupHost.attachShadow({ mode: 'open' });

      const card = document.createElement('div');
      card.setAttribute('role', 'region');
      card.setAttribute('aria-label', 'ApplyPilot form detection');
      card.style.cssText =
        'display:flex;flex-direction:column;gap:10px;min-width:236px;max-width:280px;padding:13px 14px;border-radius:14px;background:#0f172a;color:#f8fafc;font:500 13px/1.4 system-ui,-apple-system,sans-serif;box-shadow:0 12px 32px rgba(15,23,42,.32);border:1px solid rgba(148,163,184,.25);';

      const top = document.createElement('div');
      top.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:10px;';

      const info = document.createElement('div');
      info.style.cssText = 'display:flex;flex-direction:column;gap:2px;';

      const brand = document.createElement('div');
      brand.style.cssText = 'display:flex;align-items:center;gap:6px;font-weight:700;font-size:12.5px;color:#fff;';
      const dot = document.createElement('span');
      dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#38bdf8;flex-shrink:0;';
      const brandLabel = document.createElement('span');
      brandLabel.textContent = 'ApplyPilot';
      brand.append(dot, brandLabel);

      const subtitle = document.createElement('span');
      subtitle.id = 'ap-count';
      subtitle.style.cssText = 'font-size:12px;color:#cbd5e1;';
      info.append(brand, subtitle);

      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '×';
      close.title = 'Dismiss';
      close.setAttribute('aria-label', 'Dismiss ApplyPilot popup');
      close.style.cssText =
        'border:0;background:transparent;color:#94a3b8;font:700 16px/1 system-ui;cursor:pointer;padding:0 2px;';
      close.onclick = () => {
        popupDismissed = true;
        popupHost?.remove();
        popupHost = undefined;
      };
      top.append(info, close);

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.id = 'ap-open';
      openBtn.textContent = 'Open ApplyPilot';
      openBtn.style.cssText =
        'width:100%;border:0;border-radius:8px;padding:8px 12px;background:#2563eb;color:#fff;font:600 12.5px/1.2 system-ui,-apple-system,sans-serif;cursor:pointer;';
      openBtn.onclick = () => {
        void chrome.runtime
          .sendMessage({ type: 'applypilot:open-panel' })
          .then((res?: { ok?: boolean }) => {
            if (res?.ok) {
              popupDismissed = true;
              popupHost?.remove();
              popupHost = undefined;
            } else {
              openBtn.textContent = 'Click ApplyPilot icon in toolbar ↑';
              openBtn.style.background = '#334155';
            }
          })
          .catch(() => {
            openBtn.textContent = 'Click ApplyPilot icon in toolbar ↑';
            openBtn.style.background = '#334155';
          });
      };

      card.append(top, openBtn);
      shadow.append(card);
      document.body.append(popupHost);
    }

    const label = popupHost.shadowRoot?.getElementById('ap-count');
    if (label) {
      label.textContent = 'Job application detected';
    }
  }

  function emitScan() {
    try {
      const result = scanDocument(document);
      updatePopup(result.summary.active, result.summary.recognized, result.summary.isApplicationForm);
      void chrome.runtime.sendMessage({ type: 'applypilot:scan-update', result }).catch(() => {
        // Side panel may be closed; toolbar badge still updates via service worker.
      });
      return result;
    } catch {
      return undefined;
    }
  }

  function ensureObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(mutations => {
      const relevant = mutations.some(
        m => !(m.target instanceof Element && m.target.closest('[data-applypilot-indicator]'))
      );
      if (!relevant) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        emitScan();
      }, 350);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'style', 'class', 'aria-hidden', 'disabled']
    });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'applypilot:hide-popup') {
      popupDismissed = true;
      popupHost?.remove();
      popupHost = undefined;
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.type === 'applypilot:scan') {
      if (msg.panelOpen) {
        popupDismissed = true;
        popupHost?.remove();
        popupHost = undefined;
      }
      const result = scanDocument(document);
      ensureObserver();
      updatePopup(result.summary.active, result.summary.recognized, result.summary.isApplicationForm);
      sendResponse({ ok: true, result });
      return true;
    }
    if (msg?.type === 'applypilot:fill' && Array.isArray(msg.items)) {
      void applyFill(document,msg.items).then(results=>sendResponse({ok:true,results,scan:scanDocument(document)})).catch(()=>sendResponse({ok:false}));
      return true;
    }
    if (msg?.type === 'applypilot:focus-submit') {
      sendResponse(focusSubmitButton(document));
      return false;
    }
    return false;
  });

  let inputTimer:ReturnType<typeof setTimeout>|undefined;
  const observeInput=(event:Event)=>{const target=event.target;if(!(target instanceof Element)||target.closest('[data-applypilot-indicator]'))return;if(inputTimer)clearTimeout(inputTimer);inputTimer=setTimeout(emitScan,180);};
  document.addEventListener('input',observeInput,true);document.addEventListener('change',observeInput,true);
  // Always attach the observer so SPA/React job portals that hydrate after document_idle are detected.
  emitScan();
  ensureObserver();
}
