import './ai-messages';
import { completedKey, readTabSession, saveTabSession, tabKey } from '../storage/tab-session';
// Minimal MV3 service worker: stays completely inactive during normal browsing.
// Clicking the toolbar icon IS the explicit user authorization to open the side panel
// and immediately scan the clicked tab. Zero automatic background detection.
interface PendingStepNav {
  tabId: number;
  sessionId: string;
  origin: string;
  isFinalSubmission: boolean;
  expiresAt: number;
}

const stepKey = (id: number) => 'applypilotStep:' + id;
const pendingNavByTab = {
  set(id: number, nav: PendingStepNav) {
    void chrome.storage.session.set({ [stepKey(id)]: nav });
  },
  delete(id: number) {
    void chrome.storage.session.remove(stepKey(id));
  },
  async get(id: number) {
    return (await chrome.storage.session.get(stepKey(id)))[stepKey(id)] as PendingStepNav | undefined;
  }
};

function configureSidePanel() {
  void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  if (chrome.storage.session?.setAccessLevel) {
    void chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});
  }
  if (chrome.sidePanel?.setPanelBehavior) {
    // Use action.onClicked instead of openPanelOnActionClick: true so clicking the
    // toolbar icon reliably grants MV3 activeTab access on the clicked tab in Chrome & Brave.
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {
      // Older Chromium builds may reject setPanelBehavior.
    });
  }
  void chrome.action.setBadgeBackgroundColor({ color: '#171717' });
}

function recordToolbarActivation(tabId: number, windowId: number, url?: string) {
  if (!chrome.storage.session) return;
  void chrome.storage.session
    .set({
      applypilotActivation: {
        tabId,
        windowId,
        url: url || '',
        activatedAt: Date.now()
      }
    })
    .catch(() => {});
}

chrome.action.onClicked.addListener((tab) => {
  const tabId = tab.id;
  if (tabId === undefined) return;
  // Record explicit user authorization before opening the panel.
  recordToolbarActivation(tabId, tab.windowId, tab.url);
  // Call sidePanel.open synchronously inside the user gesture so Chrome/Brave preserves it.
  if (chrome.sidePanel?.open) {
    void chrome.sidePanel.open({ tabId }).catch(() => {
      if (tab.windowId !== undefined) {
        void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      }
    });
  } else {
    void chrome.tabs.create({ url: chrome.runtime.getURL('index.html?view=full&activate=1&tabId=' + tabId) });
  }
  // Preload the dormant content.js listener ONLY on the explicitly clicked tab
  // (zero scanning, zero observers, zero popups until the panel sends applypilot:start-scan).
  if (!tab.url || /^https?:\/\//i.test(tab.url)) {
    void chrome.scripting
      .executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] })
      .catch(() =>
        chrome.scripting
          .executeScript({ target: { tabId, frameIds: [0] }, files: ['content.js'] })
          .catch(() => {})
      );
  }
});

function clearBadge(tabId: number) {
  void chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
  void chrome.action.setTitle({ tabId, title: 'Open ApplyZen' }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(configureSidePanel);
chrome.runtime.onStartup.addListener(configureSidePanel);
configureSidePanel();

chrome.tabs.onRemoved.addListener((tabId) => {
  pendingNavByTab.delete(tabId);
  void chrome.storage.session.remove([tabKey(tabId), completedKey(tabId)]);
  clearBadge(tabId);
});

function originOf(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.url && !info.status) {
    const meta = await readTabSession(tabId);
    if (meta?.tabId === tabId && !meta.stopped && meta.sessionId) {
      const curOrigin = originOf(info.url);
      if (curOrigin && curOrigin === originOf(meta.url)) {
        await saveTabSession({ ...meta, url: info.url, updatedAt: Date.now() });
      }
    }
    return;
  }
  if (info.status === 'loading') {
    clearBadge(tabId);
    return;
  }
  if (info.status === 'complete') {
    const curOrigin = originOf(tab.url);
    const nav = await pendingNavByTab.get(tabId);
    const meta = await readTabSession(tabId);
    if (nav) {
      pendingNavByTab.delete(tabId);
      if (Date.now() > nav.expiresAt) {
        // Fall through to active session check below if the same-origin session is still active.
      } else {
        if (!curOrigin || curOrigin !== nav.origin) return;
        if (meta?.tabId !== tabId || meta.sessionId !== nav.sessionId || meta.stopped) return;
        await saveTabSession({
          ...meta,
          url: tab.url || meta.url,
          checkSubmission: nav.isFinalSubmission,
          updatedAt: Date.now()
        });
        void chrome.runtime
          .sendMessage({
            type: 'applypilot:step-navigation-complete',
            tabId,
            sessionId: nav.sessionId,
            url: tab.url || '',
            isFinalSubmission: nav.isFinalSubmission
          })
          .catch(() => {});
        return;
      }
    }
    // Preserve an explicitly activated session across ordinary same-origin navigation even when
    // the button label was unconventional, the worker suspended, or pending nav timed out.
    if (
      meta?.tabId === tabId &&
      meta.sessionId &&
      !meta.stopped &&
      curOrigin &&
      curOrigin === originOf(meta.url)
    ) {
      await saveTabSession({
        ...meta,
        url: tab.url || meta.url,
        checkSubmission: false,
        updatedAt: Date.now()
      });
      void chrome.runtime
        .sendMessage({
          type: 'applypilot:step-navigation-complete',
          tabId,
          sessionId: meta.sessionId,
          url: tab.url || '',
          isFinalSubmission: false
        })
        .catch(() => {});
    }
  }
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  const isTrustedUi =
    typeof sender.url === 'string' &&
    sender.url.startsWith(`chrome-extension://${chrome.runtime.id}/`) &&
    sender.url.includes('/index.html');
  if (msg?.type === 'applypilot:session-badge') {
    if (!isTrustedUi) return false;
    const tabId = msg.tabId;
    if (typeof tabId !== 'number') return false;
    const count = Number(msg.count) || 0;
    if (msg.active && count > 0) {
      void chrome.action.setBadgeText({ tabId, text: String(count) }).catch(() => {});
      void chrome.action
        .setTitle({
          tabId,
          title: `ApplyZen: ${count} question${count === 1 ? '' : 's'} extracted (active scan)`
        })
        .catch(() => {});
    } else {
      clearBadge(tabId);
    }
  }
  if (msg?.type === 'applypilot:expect-step-nav') {
    if (!isTrustedUi) return false;
    const tabId = Number(msg.tabId);
    if (!Number.isFinite(tabId) || typeof msg.origin !== 'string' || !msg.origin) return false;
    pendingNavByTab.set(tabId, {
      tabId,
      sessionId: String(msg.sessionId || ''),
      origin: msg.origin,
      isFinalSubmission: !!msg.isFinalSubmission,
      expiresAt: Date.now() + 30_000
    });
  }
  if (
    msg?.type === 'applypilot:website-submit' &&
    sender.tab?.id !== undefined &&
    typeof msg.origin === 'string' &&
    originOf(sender.url) === originOf(msg.origin)
  ) {
    pendingNavByTab.set(sender.tab.id, {
      tabId: sender.tab.id,
      sessionId: String(msg.sessionId || ''),
      origin: originOf(msg.origin),
      isFinalSubmission: true,
      expiresAt: Date.now() + 30_000
    });
  }
  if (
    msg?.type === 'applypilot:website-step-nav' &&
    sender.tab?.id !== undefined &&
    typeof msg.origin === 'string' &&
    originOf(sender.url) === originOf(msg.origin)
  ) {
    pendingNavByTab.set(sender.tab.id, {
      tabId: sender.tab.id,
      sessionId: String(msg.sessionId || ''),
      origin: originOf(msg.origin),
      isFinalSubmission: false,
      expiresAt: Date.now() + 30_000
    });
  }
  if (msg?.type === 'applypilot:clear-step-nav') {
    if (!isTrustedUi) return false;
    const tabId = Number(msg.tabId);
    if (Number.isFinite(tabId)) pendingNavByTab.delete(tabId);
  }
  return false;
});
