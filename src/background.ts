// Track per-tab/per-frame scan results so embedded ATS iframes (e.g. Greenhouse/Lever)
// are never clobbered by an empty top frame.
const frameScans = new Map<number, Map<number, { active: number; recognized: number; isApplicationForm: boolean }>>();

function configureSidePanel() {
  void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  if (chrome.sidePanel?.setPanelBehavior) {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
      // Older Chromium builds may reject setPanelBehavior.
    });
  }
  void chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
}

function updateBadgeForTab(tabId: number) {
  const frames = frameScans.get(tabId);
  if (!frames) return;
  let best: { active: number; recognized: number; isApplicationForm: boolean } | undefined;
  for (const s of frames.values()) {
    if (s.isApplicationForm && (!best || s.active > best.active)) best = s;
  }
  if (best) {
    void chrome.action.setBadgeText({ tabId, text: String(best.active) });
    void chrome.action.setTitle({
      tabId,
      title: `ApplyPilot: job application detected — click to open`
    });
  } else {
    void chrome.action.setBadgeText({ tabId, text: '' });
    void chrome.action.setTitle({ tabId, title: 'Open ApplyPilot' });
  }
}

chrome.runtime.onInstalled.addListener(configureSidePanel);
chrome.runtime.onStartup.addListener(configureSidePanel);
configureSidePanel();

chrome.tabs.onRemoved.addListener(tabId => {
  frameScans.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') {
    frameScans.delete(tabId);
    void chrome.action.setBadgeText({ tabId, text: '' });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'applypilot:scan-update' && msg.result && sender.tab?.id !== undefined) {
    const tabId = sender.tab.id;
    const frameId = sender.frameId ?? 0;
    const summary = msg.result.summary;
    if (summary) {
      let map = frameScans.get(tabId);
      if (!map) {
        map = new Map();
        frameScans.set(tabId, map);
      }
      map.set(frameId, {
        active: Number(summary.active) || 0,
        recognized: Number(summary.recognized) || 0,
        isApplicationForm: !!summary.isApplicationForm
      });
      updateBadgeForTab(tabId);
    }
    return false;
  }

  if (msg?.type === 'applypilot:open-panel' && sender.tab?.id !== undefined) {
    const tabId = sender.tab.id;
    void chrome.storage.session?.set({ openToScannerTabId: tabId }).catch(() => {});
    if (chrome.sidePanel?.open) {
      chrome.sidePanel
        .open({ tabId })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false, reason: 'gesture' }));
      return true;
    }
    sendResponse({ ok: false, reason: 'unsupported' });
    return false;
  }

  if (msg?.type === 'applypilot:has-form' && msg.tabId !== undefined) {
    const frames = frameScans.get(msg.tabId);
    const hasForm = !!frames && Array.from(frames.values()).some(s => s.isApplicationForm);
    sendResponse({ hasForm });
    return false;
  }

  return false;
});
