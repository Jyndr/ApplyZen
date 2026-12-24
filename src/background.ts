// Minimal MV3 service worker: stays completely inactive during normal browsing.
// Clicking the toolbar icon IS the explicit user authorization to open the side panel
// and immediately scan the clicked tab. Zero automatic background detection.
import {aiStatus,discoverModels,saveAiConfig,changeAiModel,unlockAi,removeAiConfig} from './ai/provider-manager';
import {assist,assistBatch,interpretResume} from './ai/orchestrator';
import type {ProviderId} from './ai/types';

interface PendingStepNav {
  tabId: number;
  sessionId: string;
  origin: string;
  isFinalSubmission: boolean;
  expiresAt: number;
}

const stepKey=(id:number)=>'applypilotStep:'+id;
const pendingNavByTab={
  set(id:number,nav:PendingStepNav){void chrome.storage.session.set({[stepKey(id)]:nav});},
  delete(id:number){void chrome.storage.session.remove(stepKey(id));},
  async get(id:number){return (await chrome.storage.session.get(stepKey(id)))[stepKey(id)] as PendingStepNav|undefined;}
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

function recordToolbarActivation(tabId: number, url?: string) {
  if (!chrome.storage.session) return;
  void chrome.storage.session
    .set({
      applypilotActivation: {
        tabId,
        url: url || '',
        activatedAt: Date.now()
      }
    })
    .catch(() => {});
}

chrome.action.onClicked.addListener(tab => {
  const tabId = tab.id;
  if (tabId === undefined) return;
  // Record explicit user authorization before opening the panel.
  recordToolbarActivation(tabId, tab.url);
  // Call sidePanel.open synchronously inside the user gesture so Chrome/Brave preserves it.
  if (chrome.sidePanel?.open) {
    void chrome.sidePanel.open({ tabId }).catch(() => {
      if (tab.windowId !== undefined) {
        void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      }
    });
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
  void chrome.action.setTitle({ tabId, title: 'Open ApplyPilot' }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(configureSidePanel);
chrome.runtime.onStartup.addListener(configureSidePanel);
configureSidePanel();

chrome.tabs.onRemoved.addListener(tabId => {
  pendingNavByTab.delete(tabId);
  clearBadge(tabId);
});

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status === 'loading') {
    clearBadge(tabId);
    return;
  }
  if (info.status === 'complete') {
    const nav = await pendingNavByTab.get(tabId);
    if (!nav) return;
    if (Date.now() > nav.expiresAt) {
      pendingNavByTab.delete(tabId);
      return;
    }
    let curOrigin = '';
    try {
      curOrigin = tab.url ? new URL(tab.url).origin : '';
    } catch {
      curOrigin = '';
    }
    // Preserve authorized session ONLY across same-origin step transitions triggered by the user clicking Next/Continue/Submit.
    if (!curOrigin || curOrigin !== nav.origin) {
      pendingNavByTab.delete(tabId);
      return;
    }
    pendingNavByTab.delete(tabId);
    const meta=(await chrome.storage.session.get('applypilotSessionMeta')).applypilotSessionMeta as import('./application-session').SessionMeta|undefined;
    if(meta?.tabId!==tabId||meta.sessionId!==nav.sessionId)return;
    await chrome.storage.session.set({applypilotSessionMeta:{...meta,url:tab.url,checkSubmission:nav.isFinalSubmission}});
    void chrome.runtime
      .sendMessage({
        type: 'applypilot:step-navigation-complete',
        tabId,
        sessionId: nav.sessionId,
        url: tab.url || '',
        isFinalSubmission: nav.isFinalSubmission
      })
      .catch(() => {});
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
  if (msg?.type === 'applypilot:expect-step-nav') {
    const tabId = Number(msg.tabId ?? sender.tab?.id);
    if (!Number.isFinite(tabId) || typeof msg.origin !== 'string' || !msg.origin) return false;
    pendingNavByTab.set(tabId, {
      tabId,
      sessionId: String(msg.sessionId || ''),
      origin: msg.origin,
      isFinalSubmission: !!msg.isFinalSubmission,
      expiresAt: Date.now() + 20_000
    });
  }
  if(msg?.type==='applypilot:website-submit' && sender.tab?.id!==undefined && typeof msg.origin==='string'){
    pendingNavByTab.set(sender.tab.id,{tabId:sender.tab.id,sessionId:String(msg.sessionId||''),origin:msg.origin,isFinalSubmission:true,expiresAt:Date.now()+20_000});
  }
  if(msg?.type==='applypilot:website-step-nav' && sender.tab?.id!==undefined && typeof msg.origin==='string' && sender.url?.startsWith(msg.origin)){
    pendingNavByTab.set(sender.tab.id,{tabId:sender.tab.id,sessionId:String(msg.sessionId||''),origin:msg.origin,isFinalSubmission:false,expiresAt:Date.now()+20_000});
  }
  if (msg?.type === 'applypilot:clear-step-nav') {
    const tabId = Number(msg.tabId);
    if (Number.isFinite(tabId)) pendingNavByTab.delete(tabId);
  }
  return false;
});

// Credentials and provider traffic stay in the trusted background worker. Content
// scripts and webpages cannot use this API, even though they share the extension ID.
chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(!msg||typeof msg.type!=='string'||!msg.type.startsWith('applypilot:ai:'))return false;
  const trusted=`chrome-extension://${chrome.runtime.id}/`;
  if(typeof sender.url!=='string'||!sender.url.startsWith(trusted)||!new URL(sender.url).pathname.endsWith('/index.html')){sendResponse({ok:false,error:'AI requests are available only from ApplyPilot settings.'});return false;}
  const run=async()=>{
    switch(msg.type){
      case 'applypilot:ai:status':return aiStatus();
      case 'applypilot:ai:models':return discoverModels(msg.provider as ProviderId,typeof msg.key==='string'?msg.key:undefined);
      case 'applypilot:ai:save':return saveAiConfig(msg.provider as ProviderId,msg.model,msg.key,msg.secret,msg.sessionOnly===true);
      case 'applypilot:ai:change-model':return changeAiModel(msg.model);
      case 'applypilot:ai:unlock':return unlockAi(msg.secret);
      case 'applypilot:ai:remove':return removeAiConfig();
      case 'applypilot:ai:assist':return assist(msg.body);
      case 'applypilot:ai:assist-batch':return assistBatch(msg.body);
      case 'applypilot:ai:resume':return interpretResume(msg.body);
      default:throw Error('Unknown AI request.');
    }
  };
  void run().then(data=>sendResponse({ok:true,data})).catch(error=>sendResponse({ok:false,error:error instanceof Error&&['Error','ProviderError'].includes(error.name)?error.message:'AI validation failed. Review the page and try again.'}));
  return true;
});
