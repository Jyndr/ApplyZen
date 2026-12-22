// Minimal MV3 service worker: stays completely inactive during normal browsing.
// Badges reflect ONLY explicitly user-started scan sessions.

function configureSidePanel() {
  void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  if (chrome.sidePanel?.setPanelBehavior) {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
      // Older Chromium builds may reject setPanelBehavior.
    });
  }
  void chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
}

function clearBadge(tabId: number) {
  void chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
  void chrome.action.setTitle({ tabId, title: 'Open ApplyPilot' }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(configureSidePanel);
chrome.runtime.onStartup.addListener(configureSidePanel);
configureSidePanel();

chrome.tabs.onRemoved.addListener(tabId => {
  clearBadge(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') {
    clearBadge(tabId);
  }
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'applypilot:session-badge') {
    const tabId = msg.tabId ?? sender.tab?.id;
    if (typeof tabId !== 'number') return false;
    const count = Number(msg.count) || 0;
    if (msg.active && count > 0) {
      void chrome.action.setBadgeText({ tabId, text: String(count) }).catch(() => {});
      void chrome.action
        .setTitle({ tabId, title: `ApplyPilot: ${count} question${count === 1 ? '' : 's'} extracted (active scan)` })
        .catch(() => {});
    } else {
      clearBadge(tabId);
    }
  }
  return false;
});
