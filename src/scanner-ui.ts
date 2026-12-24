import { findAnswers, type ApplicationContext } from './answer-memory';
import { approvedAnswers, remember } from './answers';
import { pickPrimaryAndBackActions } from './app-actions';
import type { DetectedField } from './fields';
import { download, getOriginal } from './files';
import type { Knowledge } from './knowledge';
import { buildFillPlan, type FillPayloadItem, type FillPlanItem, type FillResultItem, type PostFillVerification } from './match';
import type { Source } from './model';
import { load } from './storage';
import {LearningSession, type LearnedAnswer} from './learning';
import {scopes, questionMeaning} from './answer-memory';
import {prepareAiRequest, requestAiBatch, aiCacheKey, clearAiCache, type AiRequest, type AiResult} from './ai-assistance';
import {aiStatus,type AiStatus} from './ai/client';
import {saveApplicationSession,markApplicationSession,waitForApplicationSessionWrites,type ApplicationSessionRecord} from './application-session';
import type {
  ApplicationAction,
  ApplicationHistoryEntry,
  ApplicationRegionInfo,
  ExtractionDiagnostics,
  SubmissionOutcome,
  UniversalExtractionResult,
  UniversalQuestion,
  ValidationIssue
} from './universal-schema';

export interface ScannerContext {
  getKnowledge: () => Knowledge;
  getLatestDocument: () => Source | undefined;
  targetTabId?: number;
  autoActivate?: boolean;
  isExpandedView?: boolean;
}

interface ApplyPilotSettings {
  autoFillEnabled: boolean;
  developerMode: boolean;
  aiEnabled: boolean;
  pageAiConsent?:boolean;
}

type WorkflowPhase =
  | 'idle'
  | 'scanning'
  | 'active'
  | 'navigating'
  | 'validation-failed'
  | 'confirm-submit'
  | 'submitting'
  | 'submitted'
  | 'unconfirmed'
  | 'stopped';

function pill(text: string, cls: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function sanitizeLocation(url?: string): string {
  if (!url) return 'this page';
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'local file';
    if (u.protocol === 'chrome:' || u.protocol === 'chrome-extension:' || u.protocol === 'edge:') {
      return `${u.protocol}//`;
    }
    return u.hostname;
  } catch {
    return 'this page';
  }
}

function originPattern(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    return `${u.origin}/*`;
  } catch {
    return undefined;
  }
}

function urlOrigin(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

async function loadSettings(): Promise<ApplyPilotSettings> {
  try {
    const raw = (await chrome.storage.local.get('applypilotSettings')).applypilotSettings as Partial<ApplyPilotSettings> | undefined;
    return {
      autoFillEnabled: raw?.autoFillEnabled ?? true,
      developerMode: raw?.developerMode ?? false,
      aiEnabled: raw?.aiEnabled ?? false,
      pageAiConsent: raw?.pageAiConsent===true
    };
  } catch {
    return { autoFillEnabled: true, developerMode: false, aiEnabled: false };
  }
}

async function recordHistory(entry: ApplicationHistoryEntry): Promise<void> {
  try {
    const prev = ((await chrome.storage.local.get('applypilotHistory')).applypilotHistory as ApplicationHistoryEntry[] | undefined) || [];
    const next = [entry, ...prev.filter(h => !(h.origin === entry.origin && h.title === entry.title && h.referenceNumber && h.referenceNumber === entry.referenceNumber))].slice(0, 100);
    await chrome.storage.local.set({ applypilotHistory: next });
  } catch {
    // Non-fatal history persistence error.
  }
}

export function mountScanner(
  container: HTMLElement,
  ctx: ScannerContext,
  onStatus: (msg: string) => void
) {
  const drafts = new Map<string, string>();
  const validationErrors = new Map<string, string>();
  const outcomes = new Map<string, { value: string; ok: boolean; reason?: string; byApplyPilot: boolean; verification?: PostFillVerification }>();
  const attempted = new Set<string>();
  const activeFills = new Set<string>();
  const queuedFills = new Map<string, { q: UniversalQuestion; item: FillPlanItem; field: DetectedField; val: string; options: string[]; allowOverwrite: boolean }>();
  const learning = new LearningSession();
  let reviewAnswers: LearnedAnswer[] = [];
  const reviewSelected=new Set<string>();
  const reviewValues=new Map<string,string>();
  const reviewScopes=new Map<string,typeof scopes[number]>();
  const reviewDates=new Map<string,string>();
  const reviewConflicts=new Set<string>();

  let settings: ApplyPilotSettings = { autoFillEnabled: true, developerMode: false, aiEnabled: false };
  const aiSuggestions=new Map<string,{request:AiRequest;result:AiResult;session:string}>();
  const aiReviewDrafts=new Map<string,string>();
  const aiRejected=new Set<string>();
  const aiApproved=new Set<string>();
  const pageAiAttempts=new Map<string,number>();
  let batchPending=false;
  let config:AiStatus|undefined;
  let aiStage='';
  const aiUsage=new Map<string,{inputTokens:number;outputTokens:number;latencyMs:number}>();
  const omitted=new Set<string>();
  async function refreshConfig(){
    config=await aiStatus().catch(()=>undefined);
    if(sessionActive){render();scheduleAutoFill();}
  }
  function pageId(){
    // Short opaque label for diagnostics and provider context. Dedup uses the full signature.
    let id=0;
    for(const c of currentPage)id=(Math.imul(id,31)+c.charCodeAt(0))>>>0;
    return 'page-'+id.toString(36);
  }
  let aiFailure='';
  let aiPageTimer:ReturnType<typeof setTimeout>|undefined;
  let optionalQuestionsOpen:boolean|undefined;
  let lastSnapshotPage='';
  let sessionSnapshotTimer:ReturnType<typeof setTimeout>|undefined;
  let aiLedgerWrite:Promise<void>=Promise.resolve();
  async function recordAiMetric(patch:{calls?:number;inputTokens?:number;outputTokens?:number;latencyMs?:number;cacheHits?:number;failedRequests?:number},identity=application().identity){
    const all=(await chrome.storage.local.get('applypilotAiMetrics')).applypilotAiMetrics as Record<string,Record<string,number|string>>||{};
    const current=all[identity]||{};
    for(const [key,value] of Object.entries(patch))current[key]=(Number(current[key])||0)+value;
    const config=await aiStatus().catch(()=>undefined);if(config?.configured){current.provider=config.provider||'';current.model=config.model||'';}
    current.questionsResolvedWithoutAi=plan.filter(p=>p.status==='ready'||p.status==='filled'||p.status==='existing').length;
    current.approvedAnswerReuse=plan.filter(p=>p.evidence?.some(e=>e.startsWith('answer-memory:'))).length;
    all[identity]=current;
    await chrome.storage.local.set({applypilotAiMetrics:all});
  }
  let phase: WorkflowPhase = 'idle';
  let sessionActive = false;
  let activeSessionId = '';
  let activeTabId: number | undefined = ctx.targetTabId;
  let activeTabUrl = '';
  let reloadPendingUrl = '';
  const visitedUrls=new Set<string>();
  let currentPage='';
  let scanGeneration=0;
  let filling = false;
  let pendingSubmitAction: ApplicationAction | undefined;
  let lastActionNote = '';
  let navTimer: ReturnType<typeof setTimeout> | undefined;
  let submitLocked = false;
  let permissionBlockedOrigin: string | undefined;
  let permissionCanRequest = false;
  let permissionMessage = '';

  const frameResults = new Map<number, UniversalExtractionResult>();
  const pendingUpdates = new Map<number, UniversalExtractionResult>();
  let allQuestions: UniversalQuestion[] = [];
  let allTextCandidates: UniversalQuestion[] = [];
  let allSensitiveMeta: Array<{ label: string; kind: 'password' | 'verification' }> = [];
  let allDetectedFields: DetectedField[] = [];
  let allActions: ApplicationAction[] = [];
  let allValidationIssues: ValidationIssue[] = [];
  let allRegions: ApplicationRegionInfo[] = [];
  let activeRegionInfo: ApplicationRegionInfo | undefined;
  let lastSubmissionOutcome: SubmissionOutcome = { status: 'none', evidence: [] };
  let fieldFrameMap = new Map<string, number>();
  let plan: FillPlanItem[] = [];
  let answers: Awaited<ReturnType<typeof approvedAnswers>> = {};
  let savedState: Awaited<ReturnType<typeof load>> | undefined;
  let lastStepSignature = '';

  void loadSettings().then(s => {
    settings = s;
  });

  function isBusy() {
    return filling || activeFills.size > 0;
  }

  function stepSignature(): string {
    return JSON.stringify(allQuestions.map(q=>[q.normalizedText,q.questionType,q.options,q.limits,q.instructions,q.required]));
  }

  function aiPageKey(){
    const primary=primaryExtraction();
    return JSON.stringify([activeSessionId,primary?.optionalContext?.jobTitle,primary?.optionalContext?.company,stepSignature()]);
  }
  function syncPage(){
    const key=aiPageKey();
    if(currentPage===key)return;
    currentPage=key;omitted.clear();
    aiSuggestions.clear();aiReviewDrafts.clear();aiRejected.clear();aiApproved.clear();aiFailure='';
    if(allQuestions.length)void restoreAiPage();
  }

  function queueSessionSnapshot(state:ApplicationSessionRecord['submissionState']='active'){
    if(!activeSessionId||!allQuestions.length)return;
    const now=new Date().toISOString(),app=application(),pageId=aiPageKey(),primary=primaryExtraction();
    const snapshot:ApplicationSessionRecord={
      id:activeSessionId,identity:app.identity,title:primary?.title||'',company:app.company||'',role:app.role||'',
      startedAt:now,updatedAt:now,currentPageId:pageId,
      pages:[{id:pageId,url:primary?.url||activeTabUrl,visitedAt:now,updatedAt:now,aiAttempts:pageAiAttempts.get(pageId)||0,
        questions:allQuestions.map(q=>{
          const item=plan.find(p=>p.key===q.controlKey),outcome=item&&outcomes.get(item.key),suggestion=item&&aiSuggestions.get(item.key);
          return {id:q.id,text:q.originalText,status:item?.status||q.answerState,
            deterministicValue:item?.decision==='autofill'?item.value:undefined,
            aiSuggestion:suggestion?.result.proposedAnswer||undefined,
            aiApproved:item?aiApproved.has(item.key):undefined,aiRejected:item?aiRejected.has(item.key):undefined,
            userEditedAnswer:item?aiReviewDrafts.get(item.key)||drafts.get(item.key):undefined,
            filledValue:outcome?.value,fillAccepted:outcome?.ok,
            validationFailure:(item&&validationErrors.get(item.key))||outcome?.reason};
        })}],submissionState:state,
      submissionEvidence:lastSubmissionOutcome.evidence.length?lastSubmissionOutcome.evidence:undefined
    };
    if(sessionSnapshotTimer)clearTimeout(sessionSnapshotTimer);
    if(lastSnapshotPage!==pageId){
      lastSnapshotPage=pageId;
      void saveApplicationSession(snapshot).catch(()=>{});
    }
    sessionSnapshotTimer=setTimeout(()=>{sessionSnapshotTimer=undefined;void saveApplicationSession(snapshot).catch(()=>{});},300);
  }

  type PageReview={
    attempts:number;revision?:string;usage?:{inputTokens:number;outputTokens:number;latencyMs:number};
    fields:string[];suggestions:Array<{key:string;request:AiRequest;result:AiResult;session:string}>;
    failure:string;drafts:Array<[string,string]>;reviewDrafts:Array<[string,string]>;rejected:string[];approved:string[];
  };
  async function readAiLedger(){
    return ((await chrome.storage.session.get('applypilotAiPageLedger')).applypilotAiPageLedger||{}) as Record<string,PageReview>;
  }
  function saveAiLedger(key:string){
    const record:PageReview={attempts:pageAiAttempts.get(key)||0,fields:allQuestions.map(q=>q.controlKey||''),
      revision:config?.revision,usage:aiUsage.get(key),suggestions:[...aiSuggestions].map(([fieldKey,s])=>({key:fieldKey,...s})),
      failure:aiFailure,drafts:[...drafts],reviewDrafts:[...aiReviewDrafts],rejected:[...aiRejected],approved:[...aiApproved]};
    const work=aiLedgerWrite.then(()=>navigator.locks.request('applypilot-ledger',async()=>{
      const ledger=await readAiLedger();
      if((ledger[key]?.attempts||0)>record.attempts)return;
      ledger[key]=record;
      for(const old of Object.keys(ledger).slice(0,-20))delete ledger[old];
      await chrome.storage.session.set({applypilotAiPageLedger:ledger});
    }));
    aiLedgerWrite=work.then(()=>{},()=>{});return work;
  }
  async function restoreAiPage(){
    const key=aiPageKey();
    await aiLedgerWrite;
    const record=(await readAiLedger())[key];
    if(!record||key!==aiPageKey()||!sessionActive)return;
    pageAiAttempts.set(key,record.attempts);
    if(record.usage)aiUsage.set(key,record.usage);
    const remap=(k:string)=>allQuestions[record.fields.indexOf(k)]?.controlKey||k;
    for(const [k,v] of record.drafts)if(!drafts.has(remap(k)))drafts.set(remap(k),v);
    if(!settings.aiEnabled||!settings.pageAiConsent||record.revision!==config?.revision)return;
    aiFailure=record.failure;
    const eligible=eligibleAiQuestions();
    for(const s of record.suggestions){
      const match=eligible.find(e=>e.item.key===remap(s.key));
      if(match&&aiCacheKey(s.request)===aiCacheKey(match.request))aiSuggestions.set(match.item.key,s);
    }
    for(const [k,v] of record.reviewDrafts)if(aiSuggestions.has(remap(k))&&!aiReviewDrafts.has(remap(k)))aiReviewDrafts.set(remap(k),v);
    for(const k of record.rejected)aiRejected.add(remap(k));
    for(const k of record.approved)aiApproved.add(remap(k));
    render();
  }

  function aiCandidates(){
    if(!savedState||!sessionActive)return [];
    const app=application(),primary=primaryExtraction(),description=primary?.optionalContext?.descriptionPreview||'';
    const page=pageId();
    return allQuestions.map((q,index)=>{
      const item=plan.find(p=>p.key===q.controlKey);
      if(!item||q.frameId!==primary?.diagnostics.frameId)return {q,item,reason:'Outside the active form'};
      if(drafts.has(item.key))return {q,item,reason:'Candidate draft'};
      const {request,reason}=prepareAiRequest(q,item,savedState!,app,answers,description);
      if(request){
        request.applicationIdentity=activeSessionId;
        request.applicationSession=page;
        request.question.id='q'+(index+1);
      }
      return {q,item,request,reason};
    });
  }
  function eligibleAiQuestions(){
    return aiCandidates().filter((e):e is {q:UniversalQuestion;item:FillPlanItem;request:AiRequest;reason:string}=>!!e.request);
  }
  function aiStatusText(){
    if(filling)return 'Deterministic autofill in progress';
    if(!settings.aiEnabled)return 'AI disabled';
    if(!config)return 'Checking AI configuration';
    if(!config.configured)return 'Provider not configured · Choose one in Settings';
    if(!config.unlocked)return 'Credentials locked · Unlock the saved key in Settings';
    if(!settings.pageAiConsent)return 'Consent required · Enable automatic page assistance in Settings';
    if(aiStage)return aiStage;
    if(aiFailure)return 'Provider request failed';
    if(!eligibleAiQuestions().length)return 'No eligible unresolved questions';
    if(aiSuggestions.size)return eligibleAiQuestions().some(e=>aiSuggestions.get(e.item.key)?.result.proposedAnswer&&!aiRejected.has(e.item.key))?
      'Suggestions ready · Review before filling':'Needs clarification · Add your own answers';
    return pageAiAttempts.get(currentPage)?'Page already requested · No current suggestions':'Preparing AI context';
  }
  async function requestPageAi(retry=false){
    if(batchPending||isBusy()||!settings.aiEnabled||!settings.pageAiConsent||!sessionActive||phase!=='active')return;
    const pageKey=currentPage;
    if(!retry&&pageAiAttempts.get(pageKey))return;
    await navigator.locks.request('applypilot-'+pageId(),async()=>{
      if(pageKey!==currentPage||batchPending||isBusy())return;
      config=await aiStatus().catch(()=>undefined);
      if(!config?.configured||!config.unlocked){render();return;}
      await restoreAiPage();
      const attempts=pageAiAttempts.get(pageKey)||0;
      if((attempts&&!retry)||pageKey!==currentPage||isBusy()||phase!=='active'||!settings.pageAiConsent||!settings.aiEnabled)return;
      const eligible=eligibleAiQuestions();
      if(!eligible.length){render();return;}
      pageAiAttempts.set(pageKey,attempts+1);
      batchPending=true;aiFailure='';aiStage='Preparing AI context';render();
      const identity=application().identity;
      try{
        await saveAiLedger(pageKey);
        if(pageKey!==currentPage)return;
        const response=await requestAiBatch(eligible.map(e=>e.request),stage=>{aiStage=stage;render();},retry);
        aiUsage.set(pageKey,response.usage);
        await recordAiMetric({calls:response.calls,...response.usage,cacheHits:response.cacheHits},identity).catch(()=>{});
        if(pageKey!==currentPage||!sessionActive||!settings.aiEnabled||!settings.pageAiConsent)return;
        const latest=eligibleAiQuestions();
        for(const [index,e] of eligible.entries()){
          const match=latest.find(v=>v.request.question.id===e.request.question.id);
          if(match&&aiCacheKey(match.request)===aiCacheKey(e.request))aiSuggestions.set(match.item.key,{request:e.request,result:response.results[index],session:application().session});
        }
        await saveAiLedger(pageKey);
        queueSessionSnapshot();
      }catch(e){
        if(pageKey!==currentPage)return;
        aiFailure=e instanceof Error&&e.name==='Error'?e.message:'AI validation failed. Continue manually or retry.';
        await recordAiMetric({failedRequests:1},identity).catch(()=>{});
        await saveAiLedger(pageKey).catch(()=>{});
      }finally{
        batchPending=false;aiStage='';render();
        if(pageKey!==currentPage)scheduleAutoFill();
      }
    });
  }

  function schedulePageAi(){
    if(aiPageTimer)clearTimeout(aiPageTimer);
    aiPageTimer=setTimeout(()=>{aiPageTimer=undefined;void requestPageAi();},450);
  }

  function persistSessionMeta(suspended = false) {
    if (!chrome.storage?.session || activeTabId === undefined) return;
    const primary = primaryExtraction();
    void chrome.storage.session
      .set({
        applypilotSessionMeta: {
          tabId: activeTabId,
          sessionId: activeSessionId,
          visited:[...visitedUrls].slice(-32),
          url: activeTabUrl || primary?.url || '',
          title: primary?.optionalContext?.jobTitle || primary?.title || '',
          company: primary?.optionalContext?.company || '',
          questionCount: allQuestions.length,
          suspended,
          updatedAt: Date.now()
        }
      })
      .catch(() => {});
  }

  function clearNavTimer() {
    if (navTimer) {
      clearTimeout(navTimer);
      navTimer = undefined;
    }
  }

  function scheduleAutoFill() {
    if (settings.autoFillEnabled && sessionActive && phase === 'active' && !isBusy() && plan.some(p=>p.autoFillEligible&&p.status==='ready'&&!attempted.has(p.key+':'+p.value))) {
      setTimeout(() => {
        if (settings.autoFillEnabled && sessionActive && phase === 'active' && !isBusy() && plan.some(p=>p.autoFillEligible&&p.status==='ready'&&!attempted.has(p.key+':'+p.value))) {
          void runAutofill(true);
        }
      }, 220);
    } else schedulePageAi();
  }

  function clearSessionState(nextPhase: WorkflowPhase = 'idle') {
    clearNavTimer();
    scanGeneration++;visitedUrls.clear();currentPage='';
    sessionActive = false;
    phase = nextPhase;
    activeSessionId = '';
    reloadPendingUrl = '';
    pendingSubmitAction = undefined;
    submitLocked = false;
    lastActionNote = '';
    lastStepSignature = '';
    frameResults.clear();
    pendingUpdates.clear();
    allQuestions = [];
    allTextCandidates = [];
    allSensitiveMeta = [];
    allDetectedFields = [];
    allActions = [];
    allValidationIssues = [];
    allRegions = [];
    activeRegionInfo = undefined;
    lastSubmissionOutcome = { status: 'none', evidence: [] };
    fieldFrameMap.clear();
    plan = [];
    attempted.clear();
    outcomes.clear();
    queuedFills.clear();
    drafts.clear();
    validationErrors.clear();
    optionalQuestionsOpen=undefined;
    aiSuggestions.clear();aiReviewDrafts.clear();aiRejected.clear();aiApproved.clear();
    if(aiPageTimer)clearTimeout(aiPageTimer);
    if(nextPhase!=='submitted'){learning.clear();reviewAnswers=[];}
  }

  function updateBadge(active: boolean, count: number) {
    if (activeTabId === undefined) return;
    void chrome.runtime
      .sendMessage({ type: 'applypilot:session-badge', tabId: activeTabId, active, count })
      .catch(() => {});
  }

  function primaryExtraction(): UniversalExtractionResult | undefined {
    const entries = [...frameResults.values()];
    if (!entries.length) return undefined;
    return entries.sort(
      (a, b) =>
        b.questions.length - a.questions.length ||
        Number(a.diagnostics.frameId === 0 ? -1 : 1) - Number(b.diagnostics.frameId === 0 ? -1 : 1)
    )[0];
  }

  function newAnswersForReview(){
    return learning.values().filter(a=>{
      if(Object.values(answers).some(saved=>questionMeaning(saved.question)===questionMeaning(a.question)&&saved.value.trim()===a.value))return false;
      if(!savedState?.knowledge)return true;
      const field={key:a.key,label:a.question,type:a.controlType,status:'recognized',canonical:a.canonical,options:a.options,existingValue:false,currentValue:''} as DetectedField;
      return buildFillPlan([field],savedState.knowledge)[0]?.value?.trim()!==a.value;
    });
  }

  function mergeFrameResults() {
    const sortedFrames = [...frameResults.entries()].sort(([a], [b]) => a - b);
    allQuestions = [];
    allTextCandidates = [];
    allSensitiveMeta = [];
    allDetectedFields = [];
    allActions = [];
    allValidationIssues = [];
    allRegions = [];
    activeRegionInfo = undefined;
    fieldFrameMap = new Map();
    let order = 0;

    for (const [fId, res] of sortedFrames) {
      for (const q of res.questions) {
        allQuestions.push({ ...q, frameId: fId, order: order++ });
        if (q.controlKey) fieldFrameMap.set(q.controlKey, fId);
      }
      for (const tc of res.textCandidates) {
        allTextCandidates.push({ ...tc, frameId: fId });
      }
      for (const sm of res.sensitiveMeta || []) {
        if (sm.kind === 'verification' && allSensitiveMeta.some(x => x.kind === 'verification')) continue;
        allSensitiveMeta.push(sm);
      }
      for (const df of res.detectedFields) {
        allDetectedFields.push(df);
        fieldFrameMap.set(df.key, fId);
      }
      for (const act of res.actions || []) {
        allActions.push({ ...act, frameId: fId });
      }
      for (const issue of res.validationIssues || []) {
        allValidationIssues.push(issue);
      }
      if (res.regions?.length && !allRegions.length) {
        allRegions = res.regions;
      }
      if (res.activeRegion && !activeRegionInfo) {
        activeRegionInfo = res.activeRegion;
      }
    }

    const primary = primaryExtraction();
    if(sessionActive && phase!=='submitted' && phase!=='unconfirmed'){
      const app=application();
      learning.observe(allQuestions,app);
    }
    if (primary?.regions?.length) allRegions = primary.regions;
    if (primary?.activeRegion) activeRegionInfo = primary.activeRegion;

    // Handle post-navigation or post-submission outcome transitions.
    if (phase === 'submitting' || (phase === 'active' && [...frameResults.values()].some(r=>r.submissionOutcome?.status==='verified'))) {
      const outcome = [...frameResults.values()]
        .map(r => r.submissionOutcome)
        .find(o => o?.status === 'verified');
      if (outcome) {
        clearNavTimer();
        lastSubmissionOutcome = outcome;
        const p = primaryExtraction();
        const title = p?.optionalContext?.jobTitle || p?.title || sanitizeLocation(activeTabUrl);
        const company = p?.optionalContext?.company || '';
        void recordHistory({
          id: crypto.randomUUID(),
          title,
          company,
          origin: urlOrigin(activeTabUrl || p?.url),
          submittedAt: new Date().toISOString(),
          referenceNumber: outcome.referenceNumber,
          status: 'verified'
        });
        reviewAnswers=newAnswersForReview();
        reviewSelected.clear();reviewAnswers.forEach(a=>reviewSelected.add(a.key));
        void stopScan(true, 'submitted');
        lastSubmissionOutcome = outcome;
        onStatus('Application submitted successfully.');
        return;
      }
      if (allValidationIssues.length > 0) {
        clearNavTimer();
        submitLocked = false;
        phase = 'validation-failed';
        lastActionNote = 'Fix the highlighted fields before submitting.';
        onStatus(lastActionNote);
      }
    } else if (phase === 'navigating') {
      const sig = stepSignature();
      if (sig !== lastStepSignature && allQuestions.length > 0) {
        clearNavTimer();
        lastStepSignature = sig;
        void chrome.runtime.sendMessage({type:'applypilot:clear-step-nav',tabId:activeTabId}).catch(()=>{});
        phase = 'active';
        lastActionNote = '';
        onStatus(`Next step ready — ${allQuestions.length} field${allQuestions.length === 1 ? '' : 's'} detected.`);
      } else if (allValidationIssues.length > 0) {
        clearNavTimer();
        phase = 'validation-failed';
        lastActionNote = 'Fix the highlighted fields to continue.';
        onStatus(lastActionNote);
      }
    } else if (phase === 'validation-failed' && allValidationIssues.length === 0) {
      phase = 'active';
      lastActionNote = '';
    }

    if(phase==='active' && !navTimer && [...frameResults.values()].some(r=>r.submissionOutcome?.status==='unconfirmed')){
      navTimer=setTimeout(()=>{
        navTimer=undefined;
        if(!sessionActive||phase!=='active')return;
        phase='unconfirmed';
        lastSubmissionOutcome={status:'unconfirmed',evidence:['No explicit confirmation was detected after the website submission action.']};
        render();
      },2200);
    }

    if(sessionActive&&phase==='active'){
      if(primary?.diagnostics.frameId===0&&primary.url&&urlOrigin(primary.url)===urlOrigin(activeTabUrl))activeTabUrl=primary.url;
      if(activeTabUrl)visitedUrls.add(activeTabUrl);
    }
    syncPage();
    updateBadge(sessionActive, allQuestions.length);
    persistSessionMeta(false);
  }

  function adoptFrameResult(fId: number, res: UniversalExtractionResult) {
    const prev = frameResults.get(fId);
    const primary = primaryExtraction();
    const isPrimary = !primary || primary.diagnostics.frameId === fId;
    const replaced=prev?.questions.length&&prev.questions.every(q=>!res.questions.some(next=>next.controlKey===q.controlKey));
    if (isPrimary && prev && (prev.application?.session !== res.application?.session||replaced)) {
      currentPage='';
      void saveAiLedger(aiPageKey()).catch(()=>{});
      aiSuggestions.clear();
      aiReviewDrafts.clear();aiRejected.clear();aiApproved.clear();aiFailure='';
      attempted.clear();
      outcomes.clear();
      drafts.clear();
      validationErrors.clear();
      pendingSubmitAction = undefined;
      if (phase !== 'submitting' && phase !== 'submitted' && phase !== 'navigating') {
        lastActionNote = '';
      }
    }
    frameResults.set(fId, res);
  }

  function applyPendingUpdates() {
    if (!pendingUpdates.size) return;
    for (const [fId, res] of pendingUpdates) {
      adoptFrameResult(fId, res);
    }
    pendingUpdates.clear();
    mergeFrameResults();
    rebuildPlan();
    render();
  }

  function application(): ApplicationContext {
    const primary = primaryExtraction();
    return {
      ...(primary?.application || { identity: activeTabUrl || '', session: '' }),
      company: primary?.optionalContext?.company || '',
      role: primary?.optionalContext?.jobTitle || ''
    };
  }

  function rebuildPlan() {
    if (!allDetectedFields.length) {
      plan = [];
      return;
    }
    const doc = savedState?.documents.at(-1) || ctx.getLatestDocument();
    const primary = primaryExtraction();
    const primaryFrameId = primary?.diagnostics.frameId;
    const scopeFields = frameResults.size > 1 && primaryFrameId !== undefined
      ? allDetectedFields.filter(f => fieldFrameMap.get(f.key) === primaryFrameId)
      : allDetectedFields;
    const hasCountryCodeField = scopeFields.some(f => f.status !== 'ignored' && f.canonical === 'phoneCountryCode');

    const knowledge=savedState?.knowledge||ctx.getKnowledge();
    const fresh = buildFillPlan(allDetectedFields, knowledge, {
      resumeDocId: doc?.id,
      resumeName: doc?.name,
      jobTitle: primary?.optionalContext?.jobTitle,
      hasCountryCodeField
    });

    plan = fresh.map(item => {
      const field = allDetectedFields.find(f => f.key === item.key)!;
      const question=allQuestions.find(q=>q.controlKey===item.key);
      if(field.canonical==='resume'&&field.type==='file'&&!field.existingValue&&savedState?.documents.length){
        const description=field.label+' '+(question?.instructions||'');
        const needsPdf=/\bpdf\b/i.test(description)&&!/\b(?:docx?|txt|text)\b/i.test(description);
        const rules=field.accept?.toLowerCase().split(',').map(v=>v.trim()).filter(Boolean)||[];
        const selected=[...savedState.documents].reverse().find(d=>{
          const ext=d.name.split('.').pop()?.toLowerCase()||'';
          const mime=({pdf:'application/pdf',txt:'text/plain',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'} as Record<string,string>)[ext];
          return (!needsPdf||ext==='pdf')&&(!rules.length||rules.includes('.'+ext)||rules.includes(mime)||rules.includes(mime?.split('/')[0]+'/*'));
        });
        if(selected){item.fileDocId=selected.id;item.fileName=item.value=item.displayValue=selected.name;}
        else{item.status='manual';item.autoFillEligible=false;item.note='No compatible saved resume. Choose an accepted file on the website.';}
      }
      if(question?.certainty==='unresolved'){
        item.status='manual';
        item.selected=false;
        item.autoFillEligible=false;
        item.decision='abstain';
        item.decisionReason='Question text is unclear — review on the website';
        item.note='Question text is unclear — review on the website';
        return item;
      }
      const itemFrameId = fieldFrameMap.get(item.key);
      const isOtherFrame = frameResults.size > 1 && primaryFrameId !== undefined && itemFrameId !== primaryFrameId;

      if (isOtherFrame) {
        item.selected = false;
        item.autoFillEligible = false;
      }

      const candidates = savedState ? findAnswers(field.label, application(), answers, savedState) : [];
      const remembered = candidates.find(a => !a.stale)?.answer;
      const outdated = candidates.find(a => a.stale);

      if (!remembered && outdated && !field.existingValue && !item.autoFillEligible && !item.isFile) {
        item.status = 'manual';
        item.selected = false;
        item.autoFillEligible = false;
        item.decision = 'suggest';
        item.decisionReason = 'Saved answer is outdated or needs review';
        item.evidence = [...(item.evidence || []), 'answer-memory:stale'];
        item.value = outdated.answer.value;
        item.displayValue = outdated.answer.value;
        item.note = 'Review saved answer before filling';
      }

      if (remembered && !item.autoFillEligible && field.type!=='file' && !field.existingValue && field.status !== 'ignored' && field.canonical !== 'consent') {
        item.value = remembered.value;
        item.displayValue = remembered.value;
        item.status =
          field.status === 'unsupported'
            ? 'manual'
            : field.options?.length && !field.multiple && !field.options.includes(item.value)
              ? 'manual'
              : 'ready';
        item.selected = item.status === 'ready' && !isOtherFrame;
        item.autoFillEligible = item.status === 'ready' && !isOtherFrame;
        item.decision = item.autoFillEligible ? 'autofill' : 'suggest';
        item.decisionReason = item.autoFillEligible
          ? `Approved saved answer (${remembered.scope || 'application'})`
          : 'Saved answer requires manual selection';
        item.evidence = [...(item.evidence || []), `answer-memory:${remembered.scope || 'approved'}`];
        if (field.options?.includes(item.value)) item.matchedOption = item.value;
      }

      const outcome = outcomes.get(item.key);
      if(field.type==='file'&&outcome&&!outcome.ok&&field.existingValue){
        item.fileDocId=doc?.id;item.fileName=doc?.name;
      }
      if (outcome) {
        // Website is the single source of truth:
        // If user cleared the field on the website, remove stale outcome so it returns to unresolved.
        if (outcome.ok && !field.existingValue) {
          outcomes.delete(item.key);
          return item;
        }
        // If user changed the field on the website to a different value, drop stale ApplyPilot attribution.
        if (outcome.ok && field.existingValue && field.currentValue !== undefined && field.currentValue.trim() !== outcome.value.trim()) {
          outcomes.delete(item.key);
          return item;
        }
        const v = outcome.verification;
        const verifiedOk = !v || (v.targetMatched && v.valueApplied && v.constraintsSatisfied && v.acceptedByPage && v.unrelatedUnchanged);
        if (outcome.ok && verifiedOk && (field.currentValue === outcome.value || (field.existingValue && !(field.multiple && field.canonical === 'skills' && item.status === 'ready')))) {
          drafts.delete(item.key);
          return { ...item, value: outcome.value, displayValue: field.currentValue || outcome.value, status: 'filled', decision: 'autofill', decisionReason: 'Post-fill verification passed', selected: false, autoFillEligible: false };
        }
        if ((!outcome.ok || !verifiedOk) && (!field.existingValue||field.type==='file')) {
          const failReason = !verifiedOk && v
            ? `Verification failed (${[
                !v.targetMatched && 'target',
                !v.valueApplied && 'value',
                !v.constraintsSatisfied && 'constraints',
                !v.acceptedByPage && 'rejected by page',
                !v.unrelatedUnchanged && 'unrelated field changed'
              ].filter(Boolean).join(', ')})`
            : outcome.reason;
          return { ...item, value: outcome.value, displayValue: outcome.value, status: 'failed', decision: 'abstain', decisionReason: failReason || 'Fill failed', note: failReason, selected: false, autoFillEligible: false };
        }
      }

      const draft = drafts.get(item.key);
      if (draft !== undefined && (draft === field.currentValue || draft === item.value)) {
        drafts.delete(item.key);
      }
      return item;
    });
    queueSessionSnapshot();
  }

  // Permission banner (always visible when tab access is missing)
  const permBanner = document.createElement('div');
  permBanner.className = 'review-warning';
  permBanner.hidden = true;
  const permText = document.createElement('p');
  permText.style.margin = '0 0 8px';
  const permBtn = document.createElement('button');
  permBtn.type = 'button';
  permBtn.className = 'btn-sm';
  permBtn.onclick = async () => {
    const origins = permissionBlockedOrigin ? [permissionBlockedOrigin] : ['http://*/*', 'https://*/*'];
    try {
      const granted = await chrome.permissions.request({ origins });
      if (granted) {
        permissionBlockedOrigin = undefined;
        permissionCanRequest = false;
        permissionMessage = '';
        permBanner.hidden = true;
        void startScan();
      } else {
        onStatus('Access was not granted. Click the ApplyPilot toolbar icon on the tab you want to scan.');
      }
    } catch (e) {
      onStatus(e instanceof Error ? e.message : String(e));
    }
  };
  permBanner.append(permText, permBtn);

  const output = document.createElement('div');
  output.id = 'scan-results';
  const footer = document.createElement('div');
  footer.id = 'app-action-footer';
  footer.className = 'ui-action-footer';
  footer.hidden = true;
  container.replaceChildren(permBanner, output, footer);

  async function copyText(text: string, btn: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(text);
      const old = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => {
        btn.textContent = old;
      }, 1200);
    } catch {
      onStatus('Could not copy to clipboard.');
    }
  }

  function formatLimits(limits: UniversalQuestion['limits']): string {
    const parts: string[] = [];
    if (limits.selectAll) parts.push('Select all that apply');
    else if (limits.exactSelect !== undefined) parts.push(`Select exactly ${limits.exactSelect}`);
    else if (limits.minSelect !== undefined && limits.maxSelect !== undefined) parts.push(`Select ${limits.minSelect}–${limits.maxSelect}`);
    else if (limits.maxSelect !== undefined) parts.push(`Select up to ${limits.maxSelect}`);
    else if (limits.minSelect !== undefined) parts.push(`Select at least ${limits.minSelect}`);
    if (limits.wordLimit !== undefined) parts.push(`Max ${limits.wordLimit} words`);
    else if (limits.charLimit !== undefined) parts.push(`Max ${limits.charLimit} characters`);
    return parts.join(' · ');
  }

  function partialReason(q: UniversalQuestion): string | undefined {
    const hasMissingAux = q.subFields?.some(sf => sf.required === 'required' && !sf.currentValue?.trim());
    if (q.currentValue && hasMissingAux) {
      return 'Partially answered — complete the additional response on the website';
    }
    if (q.questionType === 'checkbox-group' && q.currentValue) {
      const count = q.currentValue.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).length;
      if (q.limits.exactSelect !== undefined && count !== q.limits.exactSelect) {
        return `Partially answered — select exactly ${q.limits.exactSelect} (${count} selected)`;
      }
      if (q.limits.minSelect !== undefined && count < q.limits.minSelect) {
        return `Partially answered — select at least ${q.limits.minSelect} (${count} selected)`;
      }
      if (q.limits.maxSelect !== undefined && count > q.limits.maxSelect) {
        return `Too many selected — choose at most ${q.limits.maxSelect} (${count} selected)`;
      }
    }
    return undefined;
  }

  function displayAnswer(val: string | undefined, qType?: UniversalQuestion['questionType']): string {
    if (!val) return '';
    if (val === 'true') return qType === 'checkbox' ? 'Checked' : 'Yes';
    if (val === 'false') return qType === 'checkbox' ? 'Unchecked' : 'No';
    return val;
  }

  async function fillValueDirect(
    q: UniversalQuestion,
    item: FillPlanItem,
    field: DetectedField,
    val: string,
    options: string[],
    allowOverwrite: boolean
  ) {
    if (!sessionActive) return;
    if (activeFills.has(item.key)) {
      queuedFills.set(item.key, { q, item, field, val, options, allowOverwrite });
      return;
    }
    validationErrors.delete(item.key);
    activeFills.add(item.key);
    try {
      const targetFrameId = fieldFrameMap.get(item.key) ?? q.frameId ?? 0;
      const response = await chrome.tabs.sendMessage(
        activeTabId!,
        {
          type: 'applypilot:fill',
          sessionId: activeSessionId,
          applicationSession: frameResults.get(targetFrameId)?.application?.session,
          items: [
            {
              key: item.key,
              type: field.type,
              value: val,
              matchedOption: options.includes(val) ? val : undefined,
              allowOverwrite,
              widgetAdapter: field.widgetAdapter
            }
          ]
        },
        { frameId: targetFrameId }
      );
      const result = response?.results?.[0] as FillResultItem | undefined;
      if (result?.ok) {
        outcomes.set(item.key, { value: val, ok: true, reason: result?.reason, byApplyPilot: true, verification: result?.verification });
        drafts.delete(item.key);
        if (response?.result) learning.observe((response.result as UniversalExtractionResult).questions, application(), 'extension');
      } else {
        outcomes.set(item.key, { value: val, ok: false, reason: result?.reason, byApplyPilot: true, verification: result?.verification });
      }
      if (response?.result) {
        adoptFrameResult(targetFrameId, response.result as UniversalExtractionResult);
        mergeFrameResults();
        rebuildPlan();
      }
      const wasExisting = field.existingValue;
      onStatus(result?.ok ? (wasExisting ? `Updated ${item.label}.` : `Filled ${item.label}.`) : result?.reason || `Could not update ${item.label} — complete it on the page.`);
      render();
    } catch (e) {
      onStatus(e instanceof Error ? e.message : String(e));
    } finally {
      activeFills.delete(item.key);
      const next = queuedFills.get(item.key);
      if (next) {
        queuedFills.delete(item.key);
        void fillValueDirect(next.q, next.item, next.field, next.val, next.options, next.allowOverwrite);
      } else {
        applyPendingUpdates();
        scheduleAutoFill();
      }
    }
  }

  function makeInputControl(q: UniversalQuestion, item: FillPlanItem, field: DetectedField) {
    const options = q.options;
    const isLong =
      field.type === 'textarea' ||
      q.questionType === 'textarea' ||
      q.questionType === 'open-prompt' ||
      q.questionType === 'contenteditable';
    const input = document.createElement(
      options.length ? 'select' : isLong ? 'textarea' : 'input'
    ) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

    if (input instanceof HTMLSelectElement) {
      input.multiple = !!q.multiple;
      if (input.multiple) input.size = Math.min(4, Math.max(2, options.length));
      for (const v of input.multiple ? options : ['', ...options]) {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v === '' ? 'Choose an option' : v;
        input.append(opt);
      }
    } else if (input instanceof HTMLInputElement) {
      input.type =
        field.type === 'tel' || q.questionType === 'phone'
          ? 'tel'
          : field.type === 'email' || q.questionType === 'email'
            ? 'email'
            : field.type === 'date' || q.questionType === 'date'
              ? 'date'
              : field.type === 'number' || q.questionType === 'number'
                ? 'number'
                : field.type === 'url' || q.questionType === 'url' || ['portfolio', 'github', 'linkedin'].includes(field.canonical || '')
                  ? 'url'
                  : 'text';
      input.placeholder = q.multiple ? 'Comma-separated options' : 'Enter your answer';
    } else {
      input.placeholder = 'Write your answer';
    }

    const baseValue = field.currentValue || item.value || '';
    input.setAttribute('aria-label', item.label);
    const initial = drafts.get(item.key) ?? baseValue;
    if (input instanceof HTMLSelectElement && input.multiple) {
      const selected = new Set(initial.split(/[,;\n]+/).map(s => s.trim().toLowerCase()));
      for (const option of Array.from(input.options)) option.selected = selected.has(option.value.toLowerCase());
    } else {
      input.value = initial;
    }
    return { input, options, baseValue };
  }

  async function fillSingleItem(
    q: UniversalQuestion,
    item: FillPlanItem,
    field: DetectedField,
    val: string,
    input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
    options: string[],
    allowOverwrite: boolean
  ) {
    if (!sessionActive || activeFills.has(item.key)) return;
    const limits=q.limits;
    const multiple=q.multiple||q.questionType==='checkbox-group';
    const selected=(multiple?val.split(/[,;\n]+/):[val]).map(s=>s.trim()).filter(Boolean);
    const constraintError=
      options.length&&selected.some(s=>!options.includes(s))?'Choose an available option.':
      multiple&&limits.exactSelect!==undefined&&selected.length!==limits.exactSelect?`Select exactly ${limits.exactSelect} options.`:
      multiple&&limits.minSelect!==undefined&&selected.length<limits.minSelect?`Select at least ${limits.minSelect} options.`:
      multiple&&limits.maxSelect!==undefined&&selected.length>limits.maxSelect?`Select at most ${limits.maxSelect} options.`:
      limits.maxLength!==undefined&&val.length>limits.maxLength?'Shorten your answer to '+limits.maxLength+' characters.':
      limits.minLength!==undefined&&val.length<limits.minLength?'Enter at least '+limits.minLength+' characters.':
      limits.charLimit!==undefined&&val.length>limits.charLimit?`Use at most ${limits.charLimit} characters.`:
      limits.wordLimit!==undefined&&val.trim().split(/\s+/).length>limits.wordLimit?`Use at most ${limits.wordLimit} words.`:undefined;
    if(constraintError){validationErrors.set(item.key,constraintError);onStatus(`${item.label}: ${constraintError}`);render();return;}
    if (!val.trim() || !input.checkValidity()) {
      const msg = options.length
        ? `Choose ${options.join(' or ')}.`
        : input.validationMessage || 'Please enter a valid answer.';
      validationErrors.set(item.key, msg);
      onStatus(`${item.label}: ${msg}`);
      render();
      return;
    }
    await fillValueDirect(q, item, field, val, options, allowOverwrite);
  }

  function renderUnansweredCard(
    q: UniversalQuestion,
    item: FillPlanItem,
    field: DetectedField,
    serverError?: string,
    partialNote?: string
  ): HTMLElement {
    const card = document.createElement('div');
    card.className = serverError || validationErrors.has(item.key) ? 'ui-q-card is-invalid' : partialNote ? 'ui-q-card is-partial' : 'ui-q-card';
    card.dataset.fieldKey = item.key;

    const head = document.createElement('div');
    head.className = 'ui-q-head';
    const label = document.createElement('span');
    label.className = 'ui-q-label';
    label.textContent = q.originalText;
    head.append(label);
    if (q.required === 'required') {
      const req = document.createElement('span');
      req.className = 'ui-req-mark';
      req.textContent = '*';
      req.title = 'Required';
      head.append(req);
    }
    card.append(head);

    if (q.instructions) {
      const desc = document.createElement('p');
      desc.className = 'ui-q-desc';
      desc.textContent = q.instructions;
      card.append(desc);
    }

    const limitText = formatLimits(q.limits);
    if (limitText && !q.instructions.toLowerCase().includes(limitText.toLowerCase())) {
      const lim = document.createElement('p');
      lim.className = 'ui-q-limit';
      lim.textContent = limitText;
      card.append(lim);
    }

    const clarification=aiSuggestions.get(item.key)?.result;
    if(clarification?.clarificationRequired){
      const hint=document.createElement('p');hint.className='helper-text';
      hint.textContent='Needs clarification · '+(clarification.interpretation.requiredInformation.join(', ')||'Add your own answer.');
      card.append(hint);
    }
    const errText = validationErrors.get(item.key) || serverError;
    if (errText || partialNote || item.status === 'failed' || (item.status === 'manual' && item.note && /review|check your name/i.test(item.note))) {
      const note = document.createElement('p');
      note.className = errText ? 'af-error-text ui-q-note' : 'ui-q-note';
      note.textContent = errText || partialNote || item.note || '';
      card.append(note);
    }

    const isUnsupported = field.status === 'unsupported' || q.autofillStatus === 'manual-copy' || q.autofillStatus === 'unsupported';

    // Single native checkbox (never convert into a Yes/No dropdown)
    if (q.questionType === 'checkbox' && !q.options.length && !isUnsupported) {
      const row = document.createElement('label');
      row.className = 'ui-single-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = q.currentValue === 'true';
      cb.setAttribute('aria-label', q.originalText);
      cb.onchange = () => void fillValueDirect(q, item, field, cb.checked ? 'true' : 'false', [], true);
      const txt = document.createElement('span');
      txt.textContent = q.currentValue === 'true' ? 'Checked' : 'Check to select';
      row.append(cb, txt);
      card.append(row);
      return card;
    }

    // Grouped native radio / rating-scale question
    if ((q.questionType === 'radio' || q.questionType === 'rating-scale') && q.options.length > 0 && !isUnsupported) {
      const grp = document.createElement('div');
      grp.className = 'ui-choice-group';
      grp.setAttribute('role', 'radiogroup');
      grp.setAttribute('aria-label', q.originalText);
      const currentNorm = (q.currentValue || '').split(':')[0].trim().toLowerCase();
      for (const opt of q.options) {
        const lbl = document.createElement('label');
        lbl.className = 'ui-choice-opt';
        const r = document.createElement('input');
        r.type = 'radio';
        r.name = `ap-${q.controlKey || q.id}`;
        r.value = opt;
        r.checked = currentNorm === opt.trim().toLowerCase();
        r.onchange = () => {
          if (r.checked) void fillValueDirect(q, item, field, opt, q.options, true);
        };
        const span = document.createElement('span');
        span.textContent = opt;
        lbl.append(r, span);
        grp.append(lbl);
      }
      card.append(grp);
      return card;
    }

    // Grouped native checkbox-group question (one logical question with limit enforcement)
    if (q.questionType === 'checkbox-group' && q.options.length > 0 && !isUnsupported) {
      const grp = document.createElement('div');
      grp.className = 'ui-choice-group';
      grp.setAttribute('role', 'group');
      grp.setAttribute('aria-label', q.originalText);
      const selectedList = (q.currentValue || '')
        .split(/[,;\n]+/)
        .map(s => s.split(':')[0].trim().toLowerCase())
        .filter(Boolean);
      const selectedSet = new Set(selectedList);
      const maxAllowed = q.limits.exactSelect ?? q.limits.maxSelect;
      const boxes: HTMLInputElement[] = [];
      for (const opt of q.options) {
        const lbl = document.createElement('label');
        lbl.className = 'ui-choice-opt';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = opt;
        cb.checked = selectedSet.has(opt.trim().toLowerCase());
        if (maxAllowed !== undefined && !cb.checked && selectedSet.size >= maxAllowed) {
          cb.disabled = true;
        }
        boxes.push(cb);
        cb.onchange = () => {
          const picked = boxes.filter(b => b.checked).map(b => b.value);
          void fillValueDirect(q, item, field, picked.join(', '), q.options, true);
        };
        const span = document.createElement('span');
        span.textContent = opt;
        lbl.append(cb, span);
        grp.append(lbl);
      }
      card.append(grp);
      return card;
    }

    const { input, options, baseValue } = makeInputControl(q, item, field);
    const body = document.createElement('div');
    body.className = 'ui-q-row';
    let syncTimer: ReturnType<typeof setTimeout> | undefined;
    const enteredValue = () =>
      input instanceof HTMLSelectElement && input.multiple
        ? Array.from(input.selectedOptions).map(o => o.value).join(', ')
        : input.value;
    const triggerSync = () => {
      if (isUnsupported || !enteredValue().trim()) return;
      void fillSingleItem(q, item, field, enteredValue(), input, options, true);
    };
    input.oninput = () => {
      validationErrors.delete(item.key);
      if (enteredValue() === baseValue) drafts.delete(item.key);
      else drafts.set(item.key, enteredValue());
      void saveAiLedger(aiPageKey()).catch(()=>{});
      queueSessionSnapshot();
      updateFillEnteredButton();
      // Live auto-sync after the user pauses typing (no repetitive Fill click needed).
      if (syncTimer) clearTimeout(syncTimer);
      if (!isUnsupported && !(input instanceof HTMLSelectElement) && input.value.trim()) {
        syncTimer = setTimeout(triggerSync, 450);
      }
    };
    if (input instanceof HTMLSelectElement) {
      input.onchange = triggerSync;
    }
    body.append(input);

    if (isUnsupported && (drafts.get(item.key) || item.value)) {
      const action = document.createElement('button');
      action.type = 'button';
      action.textContent = 'Copy';
      action.className = 'btn-secondary btn-sm ui-q-btn';
      action.onclick = () => void copyText(drafts.get(item.key) || item.value, action);
      body.append(action);
    } else if (item.status === 'manual' && item.value) {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'btn-secondary btn-sm ui-q-btn';
      action.textContent = 'Review & fill';
      action.onclick = () => void fillSingleItem(q, item, field, input.value, input, options, true);
      body.append(action);
    }
    card.append(body);
    return card;
  }

  let fillEnteredBtn: HTMLButtonElement | undefined;
  function updateFillEnteredButton() {
    if (!fillEnteredBtn) return;
    const count = [...drafts.entries()].filter(([, v]) => v.trim().length > 0).length;
    fillEnteredBtn.hidden = count < 2;
    fillEnteredBtn.textContent = `Fill all entered (${count})`;
  }

  function renderCompletedRow(q: UniversalQuestion, item: FillPlanItem): HTMLElement {
    const details = document.createElement('details');
    details.className = 'ui-done-row';
    const summary = document.createElement('summary');
    const name = document.createElement('span');
    name.className = 'ui-done-label';
    name.textContent = q.originalText;
    const val = document.createElement('span');
    val.className = 'ui-done-val';
    const formatted = displayAnswer(item.displayValue || q.currentValue, q.questionType);
    val.textContent = formatted || 'Answered';
    const check = document.createElement('span');
    check.className = 'ui-done-check';
    check.textContent = '✓';
    const byBot = outcomes.get(item.key)?.ok && outcomes.get(item.key)?.byApplyPilot;
    summary.title = byBot ? 'Filled by ApplyPilot' : 'Already on website';
    summary.append(name, val, check);

    const info = document.createElement('div');
    info.className = 'ui-done-detail';
    const origin = document.createElement('span');
    origin.textContent = byBot ? 'Filled by ApplyPilot (verified on page)' : 'Already present on website (not saved to profile)';
    info.append(origin);
    if (formatted && item.type !== 'file') {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'btn-ghost btn-sm';
      copy.textContent = 'Copy';
      copy.onclick = () => void copyText(formatted, copy);
      info.append(copy);
    }
    details.append(summary, info);
    return details;
  }

  function renderWebsiteOnlyRow(label: string, note: string, fileDocId?: string, fileName?: string, copyVal?: string, fileKey?:string, fileFrameId?:number): HTMLElement {
    const row = document.createElement('div');
    row.className = 'ui-manual-row';
    const text = document.createElement('div');
    text.className = 'ui-manual-text';
    const title = document.createElement('span');
    title.className = 'ui-q-label';
    title.textContent = label;
    const sub = document.createElement('span');
    sub.className = 'ui-q-note';
    sub.textContent = note;
    text.append(title, sub);
    row.append(text);

    if (fileDocId) {
      if(fileKey && fileFrameId!==undefined){
        const attach=document.createElement('button');attach.type='button';attach.className='btn-secondary btn-sm';attach.textContent='Attach resume';
        attach.onclick=async()=>{
          if(activeTabId===undefined)return;
          const original=await getOriginal(fileDocId);
          if(!original){onStatus('Original resume is unavailable. Re-import it in Profile.');return;}
          attach.disabled=true;
          try{
            const response=await chrome.tabs.sendMessage(activeTabId,{type:'applypilot:fill',sessionId:activeSessionId,applicationSession:frameResults.get(fileFrameId)?.application?.session,items:[{key:fileKey,type:'file',value:original.name,file:{name:original.name,mimeType:original.type||'application/octet-stream',base64:await fileToBase64(original)}}]},{frameId:fileFrameId});
            const result=response?.results?.[0] as FillResultItem|undefined;
            onStatus(result?.reason||'Choose the resume in the website file picker.');
            if(response?.result){adoptFrameResult(fileFrameId,response.result as UniversalExtractionResult);mergeFrameResults();rebuildPlan();render();}
          }catch{onStatus('This uploader requires manual selection. Download the resume and choose it on the website.');}
          finally{attach.disabled=false;}
        };
        row.append(attach);
      }
      const dl = document.createElement('button');
      dl.type = 'button';
      dl.className = 'btn-secondary btn-sm';
      dl.textContent = 'Download';
      dl.onclick = async () => {
        const file = await getOriginal(fileDocId);
        if (file) download(file, fileName || file.name);
        else onStatus('Original resume file is not saved yet.');
      };
      row.append(dl);
    } else if (copyVal) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'btn-secondary btn-sm';
      copy.textContent = 'Copy';
      copy.onclick = () => void copyText(copyVal, copy);
      row.append(copy);
    }
    return row;
  }

  function renderDiagnostics(): HTMLElement {
    const details = document.createElement('details');
    details.id = 'diagnostics-panel';
    details.className = 'ux-diagnostics';
    const summary = document.createElement('summary');
    summary.textContent = 'Developer diagnostics';
    details.append(summary);

    const body = document.createElement('div');
    body.className = 'ux-diag-body';
    const list: ExtractionDiagnostics[] = [...frameResults.values()].map(r => r.diagnostics);
    if (!list.length) {
      body.textContent = 'No active scan diagnostics.';
      details.append(body);
      return details;
    }

    const totalNative = list.reduce((s, d) => s + d.nativeControlsDiscovered, 0);
    const totalCustom = list.reduce((s, d) => s + d.customControlsDiscovered, 0);
    const totalShadows = list.reduce((s, d) => s + d.shadowRootsTraversed, 0);
    const totalSensitive = list.reduce((s, d) => s + d.sensitiveControlsExcluded, 0);
    const totalCandidates = list.reduce((s, d) => s + d.candidatesIdentified, 0);
    const totalMerged = list.reduce((s, d) => s + d.duplicatesMerged, 0);
    const totalUnresolved = list.reduce((s, d) => s + d.unresolvedControls, 0);
    const totalTextFallback = list.reduce((s, d) => s + d.textFallbackCandidates, 0);
    const totalDuration = list.reduce((s, d) => s + d.durationMs, 0).toFixed(2);
    const strategies = [...new Set(list.flatMap(d => d.strategiesUsed))];
    const inaccessible = [...new Set(list.flatMap(d => d.inaccessibleComponents))];
    const limitations = [...new Set(list.flatMap(d => d.limitations))];

    const dl = document.createElement('dl');
    dl.className = 'ux-diag-grid';
    const usage=aiUsage.get(currentPage);
    const candidates=aiCandidates();
    const resolved=plan.filter(p=>!aiApproved.has(p.key)&&(p.status==='ready'||p.status==='filled'||p.status==='existing'&&!!outcomes.get(p.key)?.ok)).length;
    for (const [k, v] of [
      ['Session',activeSessionId],['Page',pageId()],['Logical questions',String(allQuestions.length)],
      ['Deterministically resolved',String(resolved)],['Unresolved',String(allQuestions.filter(q=>q.answerState!=='has-value').length)],
      ['AI eligible',String(candidates.filter(c=>c.request).length)],['Generation attempts',String(pageAiAttempts.get(currentPage)||0)],
      ['Provider / model',config?.configured?config.provider+' / '+config.model:'None'],
      ['Latency',usage?usage.latencyMs+' ms':'Unavailable'],['Tokens in / out',usage?usage.inputTokens+' / '+usage.outputTokens:'Unavailable'],
      ['AI status',aiFailure||aiStatusText()],['Excluded',candidates.filter(c=>!c.request).map(c=>c.q.originalText+' — '+c.reason).join(' · ')||'None'],
      ['Active region', activeRegionInfo ? `${activeRegionInfo.label} (${activeRegionInfo.kind})` : 'document'],
      ['Frames scanned', String(list.length)],
      ['Controls', `${totalNative} native · ${totalCustom} custom`],
      ['Open Shadow DOM', String(totalShadows)],
      ['Sensitive excluded', String(totalSensitive)],
      ['Candidates / merged', `${totalCandidates} / ${totalMerged}`],
      ['Actions discovered', allActions.map(a => `${a.label} [${a.category}${a.enabled ? '' : ':disabled'}]`).join(', ') || 'none'],
      ['Validation issues', String(allValidationIssues.length)],
      ['Strategies', strategies.join(', ') || 'none'],
      ['Unresolved / text fallback', `${totalUnresolved} / ${totalTextFallback}`],
      ['Inaccessible', inaccessible.length ? inaccessible.join('; ') : 'none'],
      ['Duration', `${totalDuration} ms`]
    ] as Array<[string, string]>) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }
    body.append(dl);

    if (allQuestions.length) {
      const qTitle = document.createElement('p');
      qTitle.className = 'ux-diag-sub';
      qTitle.textContent = `Logical questions (${allQuestions.length})`;
      const ul = document.createElement('ul');
      ul.className = 'ux-sublist';
      for (const q of allQuestions) {
        const li = document.createElement('li');
        const item = q.controlKey ? plan.find(p => p.key === q.controlKey) : undefined;
        const field = q.controlKey ? allDetectedFields.find(f => f.key === q.controlKey) : undefined;
        const out = q.controlKey ? outcomes.get(q.controlKey) : undefined;
        const limParts: string[] = [];
        if (q.limits.minSelect !== undefined) limParts.push(`minSelect=${q.limits.minSelect}`);
        if (q.limits.maxSelect !== undefined) limParts.push(`maxSelect=${q.limits.maxSelect}`);
        if (q.limits.exactSelect !== undefined) limParts.push(`exactSelect=${q.limits.exactSelect}`);
        if (q.limits.selectAll) limParts.push('selectAll');
        if (q.limits.maxLength !== undefined) limParts.push(`maxLen=${q.limits.maxLength}`);
        if (q.limits.wordLimit !== undefined) limParts.push(`maxWords=${q.limits.wordLimit}`);
        const ver = out?.verification
          ? `target=${out.verification.targetMatched} applied=${out.verification.valueApplied} constraints=${out.verification.constraintsSatisfied} accepted=${out.verification.acceptedByPage} unrelatedUnchanged=${out.verification.unrelatedUnchanged}`
          : 'none';
        li.textContent = [
          `Q: ${q.originalText}${q.instructions ? ` (${q.instructions})` : ''}`,
          `type=${q.questionType}${q.options.length ? ` options=[${q.options.slice(0, 6).join(', ')}${q.options.length > 6 ? '…' : ''}]` : ''}`,
          `req=${q.required}${limParts.length ? ` constraints=${limParts.join(',')}` : ''}`,
          `intent=${field?.canonical || q.canonical || 'unknown'}`,
          `decision=${item?.decision || 'none'}`,
          `answer=${item?.displayValue || item?.value || '—'}`,
          `reason=${item?.decisionReason || item?.note || '—'}`,
          `evidence=[${(item?.evidence || q.evidence || []).join('; ')}]`,
          `verify=[${ver}]`
        ].join(' | ');
        ul.append(li);
      }
      body.append(qTitle, ul);
    }

    if (allTextCandidates.length) {
      const p = document.createElement('p');
      p.className = 'ux-diag-sub';
      p.textContent = `Text prompts without controls (${allTextCandidates.length})`;
      const ul = document.createElement('ul');
      ul.className = 'ux-sublist';
      for (const tc of allTextCandidates) {
        const li = document.createElement('li');
        li.textContent = tc.originalText;
        ul.append(li);
      }
      body.append(p, ul);
    }

    if (limitations.length) {
      const limTitle = document.createElement('p');
      limTitle.className = 'ux-diag-sub';
      limTitle.textContent = 'Limitations';
      const ul = document.createElement('ul');
      ul.className = 'ux-sublist';
      for (const l of limitations) {
        const li = document.createElement('li');
        li.textContent = l;
        ul.append(li);
      }
      body.append(limTitle, ul);
    }
    details.append(body);
    return details;
  }

  async function executeAction(action: ApplicationAction, confirmedFinal = false) {
    if (!sessionActive || activeTabId === undefined) return;
    if (action.isFinalSubmission && !confirmedFinal) {
      pendingSubmitAction = action;
      phase = 'confirm-submit';
      render();
      return;
    }
    if (action.isFinalSubmission && submitLocked) return;
    if (action.isFinalSubmission) submitLocked = true;

    pendingSubmitAction = undefined;
    lastStepSignature = stepSignature();
    phase = action.isFinalSubmission ? 'submitting' : 'navigating';
    lastActionNote = action.isFinalSubmission ? 'Submitting application…' : `Opening "${action.label}"…`;
    onStatus(lastActionNote);
    render();

    const origin = urlOrigin(activeTabUrl);
    if (origin) {
      void chrome.runtime
        .sendMessage({
          type: 'applypilot:expect-step-nav',
          tabId: activeTabId,
          sessionId: activeSessionId,
          origin,
          isFinalSubmission: action.isFinalSubmission
        })
        .catch(() => {});
    }

    try {
      const targetFrameId = action.frameId ?? 0;
      const res = (await chrome.tabs.sendMessage(
        activeTabId,
        {
          type: 'applypilot:click-action',
          sessionId: activeSessionId,
          applicationSession: frameResults.get(targetFrameId)?.application?.session,
          actionKey: action.key,
          expectedLabel: action.label,
          isFinalSubmission: action.isFinalSubmission
        },
        { frameId: targetFrameId }
      )) as { ok?: boolean; reason?: string } | undefined;

      if (!res?.ok) {
        submitLocked = false;
        void chrome.runtime.sendMessage({ type: 'applypilot:clear-step-nav', tabId: activeTabId }).catch(() => {});
        phase = 'active';
        lastActionNote = res?.reason || 'Could not click that button — try directly on the page.';
        onStatus(lastActionNote);
        render();
        return;
      }

      clearNavTimer();
      navTimer = setTimeout(async () => {
        if (phase === 'submitting') {
          lastSubmissionOutcome = {
            status: 'unconfirmed',
            evidence: ['No explicit confirmation or thank-you message was detected after submitting.']
          };
          phase = 'unconfirmed';
          lastActionNote = 'Submission status unconfirmed — check the webpage directly. Do not retry automatically.';
          onStatus(lastActionNote);
          render();
        } else if (phase === 'navigating') {
          await rescanActiveTab();
          if (phase === 'navigating') {
            if (allValidationIssues.length > 0) {
              phase = 'validation-failed';
              lastActionNote = 'Fix the highlighted fields to continue.';
            } else {
              phase = 'active';
              lastActionNote = 'No step change detected — check the page or click Rescan.';
            }
            onStatus(lastActionNote);
            render();
          }
        }
      }, action.isFinalSubmission ? 2200 : 2000);
    } catch {
      // Tab may be navigating to a new document — let tabs.onUpdated / step-navigation-complete handle rescan.
      clearNavTimer();
      navTimer = setTimeout(() => {
        if (phase === 'submitting') {
          phase = 'unconfirmed';
          lastSubmissionOutcome = {
            status: 'unconfirmed',
            evidence: ['Navigation occurred; verify confirmation directly on the webpage.']
          };
          render();
        } else if (phase === 'navigating') {
          phase = 'active';
          render();
        }
      }, 4000);
    }
  }

  async function selectRegion(regionId: string) {
    if (!sessionActive || activeTabId === undefined) return;
    const primaryFrame = primaryExtraction()?.diagnostics.frameId ?? 0;
    try {
      const resp = (await chrome.tabs.sendMessage(
        activeTabId,
        { type: 'applypilot:select-region', regionId },
        { frameId: primaryFrame }
      )) as { ok?: boolean; result?: UniversalExtractionResult } | undefined;
      if (resp?.ok && resp.result) {
        adoptFrameResult(primaryFrame, resp.result);
        mergeFrameResults();
        rebuildPlan();
        render();
        if (settings.autoFillEnabled) scheduleAutoFill();
      }
    } catch {
      onStatus('Could not switch application region.');
    }
  }

  function renderFooter(
    requiredCount: number,
    optionalCount: number,
    manualCount: number,
    completedCount: number
  ) {
    footer.replaceChildren();
    if (!sessionActive || phase === 'submitted' || phase === 'unconfirmed') {
      footer.hidden = true;
      return;
    }

    if (phase === 'confirm-submit' && pendingSubmitAction) {
      footer.hidden = false;
      const box = document.createElement('div');
      box.className = 'ui-confirm-box';
      const title = document.createElement('strong');
      title.textContent = `Confirm: ${pendingSubmitAction.label}`;
      const summary = document.createElement('p');
      summary.className = 'ui-confirm-summary';
      const parts = [`${completedCount} completed`];
      if (optionalCount) parts.push(`${optionalCount} optional unanswered`);
      if (manualCount) parts.push(`${manualCount} manual on site`);
      summary.textContent = parts.join(' · ');
      box.append(title, summary);

      if (requiredCount > 0) {
        const warn = document.createElement('p');
        warn.className = 'af-error-text';
        warn.style.margin = '4px 0 0';
        warn.textContent = `${requiredCount} required field${requiredCount === 1 ? '' : 's'} still look incomplete.`;
        box.append(warn);
      }

      const row = document.createElement('div');
      row.className = 'ui-footer-row';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn-secondary btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.onclick = () => {
        pendingSubmitAction = undefined;
        phase = 'active';
        render();
      };
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.id = 'confirm-submit-btn';
      confirmBtn.className = 'af-submit-btn';
      confirmBtn.textContent = 'Confirm & Submit';
      confirmBtn.disabled = submitLocked;
      confirmBtn.onclick = () => void executeAction(pendingSubmitAction!, true);
      row.append(cancelBtn, confirmBtn);
      box.append(row);
      footer.append(box);
      return;
    }

    const { primary: primaryAction, back: backAction } = pickPrimaryAndBackActions(allActions);
    if (!primaryAction && !backAction) {
      footer.hidden = true;
      return;
    }

    footer.hidden = false;
    const row = document.createElement('div');
    row.className = 'ui-footer-row';

    if (backAction) {
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.id = 'action-back-btn';
      backBtn.className = 'btn-secondary ui-footer-back';
      backBtn.textContent = backAction.label;
      backBtn.disabled = !backAction.enabled || phase === 'navigating' || phase === 'submitting';
      backBtn.onclick = () => void executeAction(backAction, false);
      row.append(backBtn);
    }

    if (primaryAction) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'action-primary-btn';
      btn.className = primaryAction.isFinalSubmission ? 'af-submit-btn ui-footer-primary' : 'af-primary-btn ui-footer-primary';
      btn.textContent =
        phase === 'navigating'
          ? 'Continuing…'
          : phase === 'submitting'
            ? 'Submitting…'
            : primaryAction.label;
      btn.disabled = !primaryAction.enabled || phase === 'navigating' || phase === 'submitting';
      if (!primaryAction.enabled && primaryAction.disabledReason) {
        btn.title = primaryAction.disabledReason;
      }
      btn.onclick = () => void executeAction(primaryAction, false);
      row.append(btn);
    }
    footer.append(row);
  }

  function statusBadgeForPhase(): { text: string; cls: string } {
    switch (phase) {
      case 'scanning':
        return { text: 'Scanning…', cls: 'pill-info' };
      case 'navigating':
        return { text: 'Navigating…', cls: 'pill-info' };
      case 'validation-failed':
        return { text: 'Needs attention', cls: 'pill-danger' };
      case 'submitting':
        return { text: 'Submitting…', cls: 'pill-info' };
      case 'submitted':
        return { text: 'Submitted', cls: 'pill-ok' };
      case 'unconfirmed':
        return { text: 'Unconfirmed', cls: 'pill-warn' };
      case 'stopped':
        return { text: 'Stopped', cls: 'pill-muted' };
      default:
        return { text: 'Active', cls: 'pill-ok' };
    }
  }

  function render() {
    // Capture focus & caret inside the active side-panel input so background website updates never clobber typing.
    const prevActive = document.activeElement;
    let restoreFocus: { key?: string; aria?: string | null; start?: number | null; end?: number | null } | undefined;
    if (prevActive && output.contains(prevActive) && (prevActive instanceof HTMLInputElement || prevActive instanceof HTMLTextAreaElement || prevActive instanceof HTMLSelectElement)) {
      const card = prevActive.closest('[data-field-key]');
      restoreFocus = {
        key: card?.getAttribute('data-field-key') || undefined,
        aria: prevActive.getAttribute('aria-label'),
        start: prevActive instanceof HTMLInputElement || prevActive instanceof HTMLTextAreaElement ? prevActive.selectionStart : null,
        end: prevActive instanceof HTMLInputElement || prevActive instanceof HTMLTextAreaElement ? prevActive.selectionEnd : null
      };
    }
    const diagnosticsOpen=output.querySelector<HTMLDetailsElement>('#diagnostics-panel')?.open;
    output.replaceChildren();
    fillEnteredBtn = undefined;

    if (permissionMessage) {
      permText.textContent = permissionMessage;
      permBanner.hidden = false;
      permBtn.hidden = !permissionCanRequest;
      permBtn.textContent = permissionBlockedOrigin ? 'Grant access to this site' : 'Grant access once';
    } else {
      permBanner.hidden = true;
    }

    if (phase === 'submitted') {
      footer.hidden = true;
      const card = document.createElement('div');
      card.className = 'ui-submitted-card';
      card.id = 'submitted-card';
      const heading = document.createElement('h2');
      heading.textContent = lastSubmissionOutcome.status==='verified'?'Application submitted successfully':'Submission confirmed by you';
      const sub = document.createElement('p');
      sub.textContent = lastSubmissionOutcome.message || 'Confirmed on the webpage. Active scanning has stopped.';
      card.append(heading, sub);
      if (lastSubmissionOutcome.referenceNumber) {
        const ref = document.createElement('p');
        ref.className = 'ui-ref-badge';
        ref.textContent = `Reference: ${lastSubmissionOutcome.referenceNumber}`;
        card.append(ref);
      }
      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'btn-ghost';
      doneBtn.textContent = 'Done';
      doneBtn.onclick = () => {
        clearSessionState('stopped');
        render();
      };
      if(reviewAnswers.length){
        const prompt=document.createElement('p');
        prompt.textContent='You answered new questions during this application. Would you like ApplyPilot to remember them for future applications?';
        card.append(prompt);
        for(const a of reviewAnswers){
          const row=document.createElement('div');row.className='memory-row';
          const toggle=document.createElement('input');toggle.type='checkbox';toggle.checked=reviewSelected.has(a.key);toggle.setAttribute('aria-label',`Remember ${a.question}`);
          toggle.onchange=()=>toggle.checked?reviewSelected.add(a.key):reviewSelected.delete(a.key);
          const label=document.createElement('label');label.textContent=a.question;label.prepend(toggle);
          const answer=document.createElement('input');answer.type='text';answer.value=reviewValues.get(a.key)||a.value;answer.setAttribute('aria-label',`Answer to ${a.question}`);
          answer.oninput=()=>reviewValues.set(a.key,answer.value);
          const select=document.createElement('select');select.setAttribute('aria-label',`Reuse scope for ${a.question}`);
          for(const scope of scopes){const option=document.createElement('option');option.value=scope;option.textContent=scope.replace('-', ' ');select.append(option);}
          select.value=reviewScopes.get(a.key)||a.scope;
          select.onchange=()=>{reviewScopes.set(a.key,select.value as typeof scopes[number]);render();};
          row.append(label,answer,select);
          if(select.value==='preference'){
            const date=document.createElement('input');date.type='date';date.value=reviewDates.get(a.key)||'';date.setAttribute('aria-label',`Review date for ${a.question}`);date.onchange=()=>reviewDates.set(a.key,date.value);row.append(date);
          }
          if(reviewConflicts.has(a.key)){
            const conflict=document.createElement('p');conflict.textContent='Conflicts with saved information. Choose Replace to approve this correction, or deselect to keep the saved value.';
            const replace=document.createElement('button');replace.type='button';replace.textContent='Replace saved value';replace.onclick=()=>{reviewConflicts.delete(a.key);void approveLearning(true,a.key);};row.append(conflict,replace);
          }
          card.append(row);
        }
        const approve=document.createElement('button');approve.type='button';approve.textContent='Remember selected answers';approve.onclick=()=>void approveLearning();
        const skip=document.createElement('button');skip.type='button';skip.className='btn-secondary';skip.textContent='Skip learning';skip.onclick=()=>{reviewAnswers=[];learning.clear();render();};
        card.append(approve,skip);
      }
      card.append(doneBtn);
      output.append(card);
      return;
    }

    if (phase === 'unconfirmed') {
      footer.hidden = true;
      const card = document.createElement('div');
      card.className = 'ui-unconfirmed-card';
      card.id = 'unconfirmed-card';
      const heading = document.createElement('h2');
      heading.textContent = 'Submission status unconfirmed';
      const sub = document.createElement('p');
      sub.textContent = 'ApplyPilot could not verify an explicit confirmation message. Check the webpage directly — ApplyPilot will not retry automatically.';
      const row = document.createElement('div');
      row.className = 'ux-session-actions';
      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'btn-secondary btn-sm';
      checkBtn.textContent = 'Check page again';
      checkBtn.onclick = () => void rescanActiveTab();
      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'btn-ghost btn-sm';
      doneBtn.textContent = 'Done';
      doneBtn.onclick = () => void stopScan();
      row.append(checkBtn, doneBtn);
      const confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.className='btn-secondary btn-sm';confirmBtn.textContent='I confirmed submission on the website';
      confirmBtn.onclick=()=>{reviewAnswers=newAnswersForReview();reviewSelected.clear();reviewAnswers.forEach(a=>reviewSelected.add(a.key));lastSubmissionOutcome={status:'unconfirmed',evidence:['Candidate manually confirmed submission'],message:'Submission confirmed by you on the website.'};void stopScan(true,'submitted');lastSubmissionOutcome={status:'unconfirmed',evidence:['Candidate manually confirmed submission'],message:'Submission confirmed by you on the website.'};render();};
      row.append(confirmBtn);
      card.append(heading, sub, row);
      output.append(card);
      return;
    }

    if (phase === 'scanning') {
      footer.hidden = true;
      const box = document.createElement('div');
      box.className = 'ui-scanning';
      const title = document.createElement('p');
      title.className = 'ux-idle-title';
      title.textContent = 'Reading this application…';
      const bar = document.createElement('progress');
      bar.setAttribute('aria-label', 'Scanning page');
      box.append(title, bar);
      output.append(box);
      return;
    }

    if (!sessionActive) {
      footer.hidden = true;
      const empty = document.createElement('div');
      empty.className = 'af-empty';
      const heading = document.createElement('p');
      heading.className = 'ux-idle-title';
      heading.textContent = phase === 'stopped'
        ? 'Stopped — ApplyPilot is inactive on this page.'
        : 'Ready to scan this page';
      const hint = document.createElement('p');
      hint.className = 'af-note';
      hint.textContent = 'ApplyPilot extracts questions from any webpage and safely auto-fills verified details.';
      const startBtn = document.createElement('button');
      startBtn.type = 'button';
      startBtn.id = 'start-scan-btn';
      startBtn.className = 'af-primary-btn';
      startBtn.textContent = phase === 'stopped' ? 'Scan again' : 'Start Scan';
      startBtn.onclick = () => void startScan();
      empty.append(heading, hint, startBtn);
      output.append(empty);
      return;
    }

    const primary = primaryExtraction();
    const issueByField = new Map<string, string>();
    const generalIssues: ValidationIssue[] = [];
    for (const issue of allValidationIssues) {
      // Avoid painting empty required fields red before the user tries to advance/submit.
      if (issue.source === 'native' && phase !== 'validation-failed') continue;
      if (issue.fieldKey) {
        if (!issueByField.has(issue.fieldKey)) issueByField.set(issue.fieldKey, issue.message);
      } else {
        generalIssues.push(issue);
      }
    }

    const completedRows: Array<{ q: UniversalQuestion; item: FillPlanItem }> = [];
    const requiredNeeds: Array<{ q: UniversalQuestion; item: FillPlanItem; field: DetectedField; serverError?: string; partialNote?: string }> = [];
    const optionalNeeds: Array<{ q: UniversalQuestion; item: FillPlanItem; field: DetectedField; serverError?: string; partialNote?: string }> = [];
    let suggested=0,requiredSuggestions=0;
    const manualWebsiteRows: Array<{ label: string; note: string; required?: boolean; fileDocId?: string; fileName?: string; fileKey?:string; fileFrameId?:number; copyVal?: string }> = [];

    const seenQuestionIds = new Set<string>();
    for (const q of allQuestions) {
      if (seenQuestionIds.has(q.id)) continue;
      seenQuestionIds.add(q.id);
      const item = q.controlKey ? plan.find(p => p.key === q.controlKey) : undefined;
      const field = q.controlKey ? allDetectedFields.find(f => f.key === q.controlKey) : undefined;
      const serverErr = q.controlKey ? issueByField.get(q.controlKey) : undefined;
      const partialNote = partialReason(q);

      // Existing file uploads are completed even when no autofill item was needed.
      if (q.questionType === 'file' && q.answerState === 'has-value' && !serverErr && item && item.status!=='failed') {
        completedRows.push({ q, item: { ...item, status: 'existing', displayValue: q.currentValue || item.displayValue } });
        continue;
      }

      if (item && !serverErr && !partialNote && (item.status === 'filled' || item.status === 'existing')) {
        completedRows.push({ q, item });
        continue;
      }

      if(item&&item.status!=='failed'&&aiSuggestions.has(item.key)&&!aiRejected.has(item.key)&&aiSuggestions.get(item.key)?.result.proposedAnswer){
        suggested++;if(q.required==='required')requiredSuggestions++;
        continue;
      }

      if (q.isConsent || field?.canonical === 'consent') {
        manualWebsiteRows.push({
          label: q.originalText,
          note: serverErr || 'Review and accept on the website',required:q.required==='required'
        });
        continue;
      }

      if (q.questionType === 'file' || field?.type === 'file') {
        if (item?.status === 'ready' && field?.type==='file' && q.autofillStatus==='supported') {
          requiredNeeds.push({ q, item, field: field!, serverError: serverErr });
        } else {
          manualWebsiteRows.push({
            label: q.originalText,
            note: serverErr || (item?.status==='failed'||item?.note?.startsWith('No compatible')?item.note:item?.fileDocId?'Upload using the page file dialog · Download the saved resume and choose it on the website if the picker is protected.':'Upload directly on the website')||'Choose a file on the website',
            required:q.required==='required'&&q.answerState!=='has-value',
            fileDocId: item?.fileDocId,
            fileName: item?.fileName,
            fileKey:q.autofillStatus==='file-manual'?q.controlKey:undefined,
            fileFrameId:q.frameId
          });
        }
        continue;
      }

      if ((q.questionType === 'matrix' || q.questionType === 'composite-date') && q.answerState === 'has-value' && !serverErr) {
        completedRows.push({q,item:{key:q.controlKey||q.id,label:q.originalText,type:q.questionType,status:'existing',value:q.currentValue||'',displayValue:q.currentValue||'',selected:false,autoFillEligible:false,decision:'abstain'}});
        continue;
      }

      if (q.questionType === 'matrix' || q.questionType === 'composite-date' || !field || !item) {
        manualWebsiteRows.push({
          label: q.originalText,
          note: serverErr || partialNote || 'Complete directly on the website',
          required:q.required==='required'&&q.answerState!=='has-value',
          copyVal: item?.value || undefined
        });
        continue;
      }

      if (field.status === 'unsupported' && !item.value && q.autofillStatus !== 'widget-adapter') {
        manualWebsiteRows.push({ label: q.originalText, note: serverErr || partialNote || 'Select directly on the website',required:q.required==='required'&&q.answerState!=='has-value' });
        continue;
      }

      if (q.required === 'required' || serverErr || partialNote || item.status === 'failed' || validationErrors.has(item.key)) {
        requiredNeeds.push({ q, item, field, serverError: serverErr, partialNote });
      } else {
        optionalNeeds.push({ q, item, field, serverError: serverErr, partialNote });
      }
    }

    // Prioritize invalid and partially answered fields to the top of Needs your input.
    requiredNeeds.sort((a, b) => Number(!!b.serverError) - Number(!!a.serverError) || Number(!!b.partialNote) - Number(!!a.partialNote));

    for (const sm of allSensitiveMeta) {
      manualWebsiteRows.push({
        label: sm.label,
        note: sm.kind === 'password' ? 'Enter directly on the website' : 'Complete verification on the website'
      });
    }

    const requiredManual=manualWebsiteRows.filter(r=>r.required).length;
    const partialCount = requiredNeeds.filter(r => !!r.partialNote).length + optionalNeeds.filter(r => !!r.partialNote).length;
    const invalidCount = requiredNeeds.filter(r => !!r.serverError || validationErrors.has(r.item.key)).length;
    const totalTrackable = suggested + completedRows.length + requiredNeeds.length + optionalNeeds.length + manualWebsiteRows.length;
    const pct = totalTrackable > 0 ? Math.round((completedRows.length / totalTrackable) * 100) : 0;

    // Compact hero header
    const hero = document.createElement('div');
    hero.className = 'ui-hero';
    const top = document.createElement('div');
    top.className = 'ui-hero-top';
    const info = document.createElement('div');
    info.style.minWidth = '0';
    const title = document.createElement('h2');
    title.className = 'af-title';
    title.textContent = primary?.optionalContext?.jobTitle || primary?.title || sanitizeLocation(activeTabUrl || primary?.url);
    info.append(title);
    if (primary?.optionalContext?.company) {
      const co = document.createElement('p');
      co.className = 'ui-hero-company';
      co.textContent = primary.optionalContext.company;
      info.append(co);
    }
    const meta = document.createElement('p');
    meta.className = 'ui-hero-meta';
    const badgeInfo = statusBadgeForPhase();
    const badge = pill(badgeInfo.text, badgeInfo.cls);
    const summaryParts = [
      `${completedRows.length} done`,
      `${requiredNeeds.length + optionalNeeds.length + requiredManual + suggested} left`
    ];
    if (partialCount) summaryParts.push(`${partialCount} partial`);
    if (invalidCount) summaryParts.push(`${invalidCount} invalid`);
    if (manualWebsiteRows.length) summaryParts.push(`${manualWebsiteRows.length} manual`);
    const summaryTxt = document.createElement('span');
    summaryTxt.textContent = summaryParts.join(' · ');
    meta.append(badge, summaryTxt);
    info.append(meta);

    const actionsRow = document.createElement('div');
    actionsRow.className = 'ux-session-actions';
    const rescanBtn = document.createElement('button');
    rescanBtn.type = 'button';
    rescanBtn.id = 'rescan-btn';
    rescanBtn.className = 'btn-secondary btn-sm';
    rescanBtn.textContent = 'Rescan';
    rescanBtn.onclick = () => void rescanActiveTab();
    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.id = 'stop-scan-btn';
    stopBtn.className = 'btn-ghost btn-sm danger-text';
    stopBtn.textContent = 'Stop';
    stopBtn.onclick = () => void stopScan();
    actionsRow.append(rescanBtn, stopBtn);

    top.append(info, actionsRow);
    const bar = document.createElement('div');
    bar.className = 'ui-progress';
    const barFill = document.createElement('div');
    barFill.className = 'ui-progress-fill';
    barFill.style.width = `${pct}%`;
    bar.append(barFill);
    hero.append(top, bar);
    output.append(hero);

    const aiNote=document.createElement('p');aiNote.id='ai-page-status';aiNote.setAttribute('aria-live','polite');aiNote.textContent=aiStatusText();output.append(aiNote);
    if(!aiFailure&&!batchPending&&settings.aiEnabled&&settings.pageAiConsent&&config?.unlocked&&pageAiAttempts.get(currentPage)&&!aiSuggestions.size&&eligibleAiQuestions().length){
      const retry=document.createElement('button');retry.textContent='Retry AI for this page';retry.onclick=()=>void requestPageAi(true);output.append(retry);
    }
    // Completed fields — ALWAYS collapsed by default, compact 1-line rows
    if (completedRows.length > 0) {
      const det = document.createElement('details');
      det.id = 'completed-section';
      det.className = 'af-completed-details ui-collapse';
      const sum = document.createElement('summary');
      sum.textContent = `Completed fields (${completedRows.length})`;
      det.append(sum);
      const list = document.createElement('div');
      list.className = 'ui-done-list';
      for (const entry of completedRows) {
        list.append(renderCompletedRow(entry.q, entry.item));
      }
      det.append(list);
      output.append(det);
    }

    const reviewEntries=aiSuggestions.size?eligibleAiQuestions().filter(e=>aiSuggestions.get(e.item.key)?.result.proposedAnswer&&!aiRejected.has(e.item.key)):[];
    if(batchPending||aiFailure||reviewEntries.length){
      const section=document.createElement('section');section.className='card ai-review-section';section.id='ai-review-section';
      const heading=document.createElement('h2');heading.textContent='AI suggestions — review before filling';section.append(heading);
      if(batchPending){const loading=document.createElement('p');loading.textContent='Preparing one set of suggestions for this page…';section.append(loading);}
      if(aiFailure){const error=document.createElement('p');error.setAttribute('role','alert');error.textContent=aiFailure;section.append(error);const retry=document.createElement('button');retry.type='button';retry.className='btn-secondary btn-sm';retry.textContent='Retry AI for this page';retry.onclick=()=>void requestPageAi(true);section.append(retry);}
      const approvals:Array<()=>Promise<void>>=[];
      for(const entry of reviewEntries){
        const suggestion=aiSuggestions.get(entry.item.key)!;
        const card=document.createElement('div');card.className='ui-q-card ai-review-item';
        const key=entry.item.key;
        card.dataset.fieldKey=key;
        const label=document.createElement('label');label.className='settings-toggle';
        const include=document.createElement('input');include.type='checkbox';include.checked=!omitted.has(key);
        include.onchange=()=>{if(include.checked)omitted.delete(key);else omitted.add(key);};
        label.append(include,entry.q.originalText);card.append(label);
        const field=allDetectedFields.find(f=>f.key===key)!;
        const value=aiReviewDrafts.get(key)??suggestion.result.proposedAnswer;
        const {input}=makeInputControl(entry.q,{...entry.item,value},field);
        const read=()=>input instanceof HTMLSelectElement&&input.multiple?
          [...input.selectedOptions].map(o=>o.value).join(', '):input.value;
        input.oninput=()=>{aiReviewDrafts.set(key,read());void saveAiLedger(aiPageKey()).catch(()=>{});queueSessionSnapshot();};
        card.append(input);
        const evidence=document.createElement('p');evidence.className='helper-text';
        evidence.textContent=suggestion.request.question.general?'General recommendation · Verify the title before using it.':
          'Evidence · '+suggestion.result.supportingEvidenceIds.map(id=>suggestion.request.evidence.find(e=>e.id===id)?.text).map(text=>{
            if(!text?.startsWith('{'))return text;
            try{return Object.values(JSON.parse(text)).filter(Boolean).join(' · ');}catch{return text;}
          }).join(' · ');
        card.append(evidence);
        if(validationErrors.has(key)){const error=document.createElement('p');error.className='af-error-text';error.textContent=validationErrors.get(key)!;card.append(error);}
        const controls=document.createElement('div');controls.className='actions-row';
        const approve=document.createElement('button');approve.type='button';approve.className='btn-secondary btn-sm';approve.textContent='Approve & fill';
        const page=currentPage;
        const apply=async()=>{
          if(page!==currentPage||!aiSuggestions.has(key)||aiRejected.has(key)||!eligibleAiQuestions().some(e=>e.item.key===key))return;
          await fillSingleItem(entry.q,entry.item,field,read(),input,entry.q.options,false);
          if(page!==currentPage||!outcomes.get(key)?.ok)return;
          aiApproved.add(key);void saveAiLedger(page).catch(()=>{});queueSessionSnapshot();
        };
        approve.onclick=()=>void apply();approvals.push(async()=>{if(!omitted.has(key))await apply();});
        const reject=document.createElement('button');reject.type='button';reject.className='btn-ghost btn-sm';reject.textContent='Reject';
        reject.onclick=()=>{aiRejected.add(key);aiReviewDrafts.delete(key);void saveAiLedger(aiPageKey()).catch(()=>{});queueSessionSnapshot();render();};
        controls.append(approve,reject);card.append(controls);
        section.append(card);
      }
      if(approvals.length>1){const all=document.createElement('button');all.type='button';all.className='btn-secondary btn-sm';all.textContent='Approve selected & fill';all.onclick=()=>{void (async()=>{for(const apply of approvals)await apply();})();};section.append(all);}
      output.append(section);
    }

    // Optional region picker ONLY when multiple competing regions exist on the page
    if (allRegions.length > 1) {
      const rWrap = document.createElement('div');
      rWrap.className = 'ui-region-picker';
      const rLabel = document.createElement('label');
      rLabel.textContent = 'Active form';
      const rSelect = document.createElement('select');
      rSelect.setAttribute('aria-label', 'Active application region');
      for (const r of allRegions) {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = `${r.label} (${r.controlCount})`;
        if (r.id === activeRegionInfo?.id) opt.selected = true;
        rSelect.append(opt);
      }
      rSelect.onchange = () => void selectRegion(rSelect.value);
      rLabel.append(rSelect);
      rWrap.append(rLabel);
      output.append(rWrap);
    }

    if (lastActionNote && (phase === 'validation-failed' || generalIssues.length > 0 || /could not|disabled|no step change|changed/i.test(lastActionNote))) {
      const note = document.createElement('div');
      note.className = phase === 'validation-failed' || generalIssues.length ? 'ui-alert-banner' : 'review-warning';
      note.textContent = lastActionNote;
      if (generalIssues.length) {
        const ul = document.createElement('ul');
        ul.className = 'ui-alert-list';
        for (const gi of generalIssues.slice(0, 4)) {
          const li = document.createElement('li');
          li.textContent = gi.message;
          ul.append(li);
        }
        note.append(ul);
      }
      output.append(note);
    }

    if (primary?.optionalContext?.pageKind === 'listing' && allQuestions.length === 0) {
      const note = document.createElement('p');
      note.className = 'af-note';
      note.style.margin = '8px 0';
      note.textContent = primary.optionalContext.applyCtaText
        ? `Open "${primary.optionalContext.applyCtaText}" on the page to start filling.`
        : 'Open the application form on the page to start filling.';
      output.append(note);
    }

    // Fill all entered button (only when user typed 2+ drafts)
    fillEnteredBtn = document.createElement('button');
    fillEnteredBtn.type = 'button';
    fillEnteredBtn.id = 'fill-entered-btn';
    fillEnteredBtn.className = 'af-primary-btn ui-fill-entered';
    fillEnteredBtn.hidden = true;
    fillEnteredBtn.onclick = () => void fillAllEntered();
    updateFillEnteredButton();
    output.append(fillEnteredBtn);

    // Needs your input (required / invalid first)
    if (requiredNeeds.length > 0) {
      const group = document.createElement('div');
      group.className = 'ui-section';
      const gHead = document.createElement('h3');
      gHead.className = 'ui-section-title';
      gHead.textContent = `Needs your input (${requiredNeeds.length})`;
      group.append(gHead);
      for (const entry of requiredNeeds) {
        group.append(renderUnansweredCard(entry.q, entry.item, entry.field, entry.serverError, entry.partialNote));
      }
      output.append(group);
    }

    // Optional unanswered fields collapsed by default when required items exist
    if (optionalNeeds.length > 0) {
      const det = document.createElement('details');
      det.className = 'af-existing-details ui-collapse';
      det.open=optionalQuestionsOpen??requiredNeeds.length===0;
      det.addEventListener('toggle',()=>{if(det.isConnected)optionalQuestionsOpen=det.open;});
      const sum = document.createElement('summary');
      sum.textContent = `Optional questions (${optionalNeeds.length})`;
      sum.addEventListener('click',()=>{optionalQuestionsOpen=!det.open;});
      det.append(sum);
      const list = document.createElement('div');
      list.className = 'ui-collapse-list';
      for (const entry of optionalNeeds) {
        list.append(renderUnansweredCard(entry.q, entry.item, entry.field, entry.serverError, entry.partialNote));
      }
      det.append(list);
      output.append(det);
    }

    // Complete on website (consent, manual uploads, unsupported controls, safe password metadata)
    if (manualWebsiteRows.length > 0) {
      const det = document.createElement('details');
      det.className = 'af-existing-details ui-collapse';
      det.open = requiredManual>0||requiredNeeds.length===0;
      const sum = document.createElement('summary');
      sum.textContent = `Complete on website (${manualWebsiteRows.length})`;
      det.append(sum);
      const list = document.createElement('div');
      list.className = 'ui-collapse-list';
      for (const m of manualWebsiteRows) {
        list.append(renderWebsiteOnlyRow(m.label, m.required?`Required · ${m.note}`:m.note, m.fileDocId, m.fileName, m.copyVal,m.fileKey,m.fileFrameId));
      }
      det.append(list);
      output.append(det);
    }

    // Developer diagnostics ONLY shown when Developer mode is enabled in Profile → Settings
    if (settings.developerMode) {
      const diagnostics=renderDiagnostics();if(diagnosticsOpen)diagnostics.setAttribute("open","");output.append(diagnostics);
    }

    renderFooter(requiredNeeds.length+requiredManual+requiredSuggestions, optionalNeeds.length+suggested-requiredSuggestions, manualWebsiteRows.length, completedRows.length);

    if (restoreFocus?.key) {
      const card = output.querySelector(`[data-field-key="${CSS.escape(restoreFocus.key)}"]`);
      const target = restoreFocus.aria
        ? card?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[aria-label="${CSS.escape(restoreFocus.aria)}"]`)
        : card?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select');
      if (target) {
        target.focus();
        if (
          restoreFocus.start !== null &&
          restoreFocus.start !== undefined &&
          (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
          target.type !== 'checkbox' &&
          target.type !== 'radio' &&
          target.type !== 'number' &&
          target.type !== 'date' &&
          target.type !== 'email'
        ) {
          try {
            target.setSelectionRange(restoreFocus.start, restoreFocus.end ?? restoreFocus.start);
          } catch {
            // Unsupported input type for selection range.
          }
        }
      }
    }
  }

  async function approveLearning(replace=false,onlyKey?:string){
    for(const a of [...reviewAnswers]){
      if((onlyKey&&a.key!==onlyKey)||!reviewSelected.has(a.key))continue;
      const value=(reviewValues.get(a.key)||a.value).trim();
      if(!value)continue;
      try{
        const field={key:a.key,label:a.question,type:a.controlType,status:'recognized',canonical:a.canonical,options:a.options} as DetectedField;
        const profileValue=savedState?.knowledge?buildFillPlan([{...field,existingValue:false,currentValue:''}],savedState.knowledge)[0]?.value:'';
        if(profileValue&&profileValue.trim()!==value&&!replace){reviewConflicts.add(a.key);continue;}
        const saved=await remember(field,value,activeTabUrl||a.context.identity,replace,{app:a.context,scope:reviewScopes.get(a.key)||a.scope,expiresAt:reviewDates.get(a.key),origin:'learned-approved'});
        if(!saved){reviewConflicts.add(a.key);continue;}
        reviewAnswers=reviewAnswers.filter(x=>x.key!==a.key);reviewConflicts.delete(a.key);
      }catch(e){onStatus(e instanceof Error?e.message:String(e));}
    }
    if(!reviewAnswers.length)learning.clear();
    render();
  }

  async function fillAllEntered() {
    if (!sessionActive || activeTabId === undefined || isBusy()) return;
    const entries = [...drafts.entries()].filter(([, v]) => v.trim().length > 0);
    if (!entries.length) return;
    filling = true;
    try {
      const byFrame = new Map<number, FillPayloadItem[]>();
      const sentMeta = new Map<string, { val: string; field: DetectedField }>();
      for (const [key, val] of entries) {
        const field = allDetectedFields.find(f => f.key === key);
        if (!field || field.status === 'ignored' || field.canonical === 'consent' || field.type === 'file') continue;
        const fId = fieldFrameMap.get(key) ?? 0;
        const list = byFrame.get(fId) || [];
        list.push({
          key,
          type: field.type,
          value: val,
          matchedOption: field.options?.includes(val) ? val : undefined,
          widgetAdapter: field.widgetAdapter
        });
        byFrame.set(fId, list);
        sentMeta.set(key, { val, field });
      }
      let okCount = 0;
      for (const [fId, payload] of byFrame) {
        const res = (await chrome.tabs.sendMessage(
          activeTabId,
          {
            type: 'applypilot:fill',
            sessionId: activeSessionId,
            applicationSession: frameResults.get(fId)?.application?.session,
            items: payload
          },
          { frameId: fId }
        )) as { ok?: boolean; results?: FillResultItem[]; result?: UniversalExtractionResult } | undefined;
        if (res?.ok && Array.isArray(res.results)) {
          for (const r of res.results) {
            const m = sentMeta.get(r.key);
            if (m) {
              outcomes.set(r.key, { value: m.val, ok: r.ok, reason: r.reason, byApplyPilot: true, verification: r.verification });
              if (r.ok) {
                drafts.delete(r.key);
                okCount++;
              }
            }
          }
          if (res.result) adoptFrameResult(fId, res.result);
        }
      }
      mergeFrameResults();
      rebuildPlan();
      onStatus(okCount > 0 ? `Filled ${okCount} entered answer${okCount === 1 ? '' : 's'}.` : 'Could not fill entered answers automatically.');
      render();
    } finally {
      filling = false;render();
      const hadPendingUpdates=pendingUpdates.size>0;
      applyPendingUpdates();
      if(hadPendingUpdates)scheduleAutoFill();
      else if(phase==='active')schedulePageAi();
    }
  }

  async function resolveTargetTab(): Promise<chrome.tabs.Tab | undefined> {
    if (ctx.targetTabId !== undefined) {
      try {
        const t = await chrome.tabs.get(ctx.targetTabId);
        if (t?.id !== undefined) return t;
      } catch {
        ctx.targetTabId = undefined;
      }
    }
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.id && (!active.url || /^https?:\/\//i.test(active.url))) {
      return active;
    }
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const webTabs = tabs
      .filter(t => t.id !== undefined && (!t.url || /^https?:\/\//i.test(t.url)))
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    return webTabs[0] || active;
  }

  async function startScan(opts?: { keepPhase?: WorkflowPhase; isStepTransition?: boolean }) {
    permissionBlockedOrigin = undefined;
    permissionCanRequest = false;
    permissionMessage = '';
    if (!opts?.isStepTransition) {
      phase = 'scanning';
      render();
    }
    try {
      settings = await loadSettings();
      config=await aiStatus().catch(()=>undefined);
      const tab = opts?.isStepTransition&&activeTabId!==undefined?await chrome.tabs.get(activeTabId):await resolveTargetTab();
      if (!tab?.id) {
        phase = 'idle';
        onStatus('Open a webpage tab to scan.');
        render();
        return;
      }
      if (tab.url?.startsWith('file:')) {
        phase = 'idle';
        permissionMessage = 'Enable "Allow access to file URLs" in browser extension settings, then retry.';
        onStatus(permissionMessage);
        render();
        return;
      }
      if (tab.url && !/^https?:\/\//i.test(tab.url)) {
        phase = 'idle';
        permissionMessage = `Browser pages (${sanitizeLocation(tab.url)}) cannot be scanned.`;
        onStatus(permissionMessage);
        render();
        return;
      }

      if (activeTabId !== undefined && activeTabId !== tab.id && sessionActive) {
        await stopScan(true);
      }

      activeTabId = tab.id;
      activeTabUrl = tab.url || '';
      const generation=++scanGeneration;
      if(!opts?.isStepTransition||!activeSessionId){
        const meta=(await chrome.storage.session.get('applypilotSessionMeta')).applypilotSessionMeta as import('./application-session').SessionMeta|undefined;
        if(meta?.tabId===tab.id&&meta.sessionId&&meta.url===tab.url&&!meta.suspended){
          activeSessionId=meta.sessionId;
          for(const url of meta.visited||[])visitedUrls.add(url);
          if(meta.checkSubmission)opts={...opts,keepPhase:'submitting'};
        }else activeSessionId=crypto.randomUUID();
      }
      reloadPendingUrl='';
      currentPage='';
      savedState = await load();
      answers = await approvedAnswers();

      let frameIds: number[] = [0];
      const deniedFrames: string[] = [];
      try {
        const frames = await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ['content.js']
        });
        frameIds = frames.map(f => f.frameId);
      } catch (e) {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id, frameIds: [0] },
            files: ['content.js']
          });
          frameIds = [0];
          deniedFrames.push('one or more embedded frames denied script access');
        } catch (mainErr) {
          let preloaded = false;
          try {
            const ping = (await chrome.tabs.sendMessage(tab.id, { type: 'applypilot:ping' }, { frameId: 0 })) as { ok?: boolean } | undefined;
            if (ping?.ok) {
              preloaded = true;
              frameIds = [0];
            }
          } catch {
            preloaded = false;
          }
          if (!preloaded) {
            const msg = mainErr instanceof Error ? mainErr.message : String(mainErr || e);
            permissionBlockedOrigin = originPattern(tab.url);
            permissionCanRequest = true;
            permissionMessage = permissionBlockedOrigin
              ? 'Grant access to this site to scan it, or click the ApplyPilot toolbar icon on the page.'
              : 'Access to this tab has not been granted yet. Click "Allow scanning on click" below, or click the ApplyPilot toolbar icon on that page.';
            onStatus(msg);
            clearSessionState('idle');
            render();
            return;
          }
        }
      }

      if(generation!==scanGeneration)return;
      frameResults.clear();
      pendingUpdates.clear();
      sessionActive = true;
      phase = opts?.keepPhase || 'active';

      await Promise.all(
        frameIds.map(async fId => {
          try {
            const resp = (await chrome.tabs.sendMessage(
              tab.id!,
              { type: 'applypilot:start-scan', sessionId: activeSessionId, frameId: fId, checkSubmission: opts?.keepPhase==='submitting' },
              { frameId: fId }
            )) as { ok?: boolean; result?: UniversalExtractionResult } | undefined;
            if (generation===scanGeneration&&resp?.ok && resp.result) {
              if (deniedFrames.length && fId === 0) {
                resp.result.diagnostics.inaccessibleComponents.push(...deniedFrames);
              }
              frameResults.set(fId, resp.result);
            }
          } catch {
            if (fId !== 0) deniedFrames.push(`frame ${fId} inaccessible`);
          }
        })
      );

      if(generation!==scanGeneration)return;
      if (!frameResults.size) {
        clearSessionState('idle');
        onStatus('Could not read this page. Refresh it and retry.');
        render();
        return;
      }

      mergeFrameResults();
      lastStepSignature = stepSignature();
      rebuildPlan();
      await restoreAiPage();
      render();

      const eligible = plan.filter(p => p.autoFillEligible && p.status === 'ready');
      if (settings.autoFillEnabled && eligible.length > 0 && phase === 'active') {
        await runAutofill(true);
      } else if (phase === 'active') {
        onStatus(`Found ${allQuestions.length} field${allQuestions.length === 1 ? '' : 's'}.`);
      }
      if(phase==='active')schedulePageAi();
    } catch (e) {
      phase = 'idle';
      onStatus(e instanceof Error ? e.message : String(e));
      render();
    }
  }

  async function rescanActiveTab() {
    if (!sessionActive || activeTabId === undefined) {
      void startScan();
      return;
    }
    settings = await loadSettings();
    savedState = await load();
    answers = await approvedAnswers();
    const frameIds = [...frameResults.keys()];
    await Promise.all(
      (frameIds.length ? frameIds : [0]).map(async fId => {
        try {
          const resp = (await chrome.tabs.sendMessage(
            activeTabId!,
            { type: 'applypilot:rescan', sessionId: activeSessionId },
            { frameId: fId }
          )) as { ok?: boolean; result?: UniversalExtractionResult } | undefined;
          if (resp?.ok && resp.result) adoptFrameResult(fId, resp.result);
        } catch {
          frameResults.delete(fId);
        }
      })
    );
    mergeFrameResults();
    rebuildPlan();
    await restoreAiPage();
    render();
    if (settings.autoFillEnabled && phase === 'active') scheduleAutoFill();
    else if(phase==='active')schedulePageAi();
  }

  async function stopScan(silent = false, nextPhase: WorkflowPhase = 'stopped') {
    const tabId = activeTabId;
    const fIds = [...frameResults.keys()];
    if(activeSessionId&&allQuestions.length)void saveAiLedger(aiPageKey()).catch(()=>{});
    queueSessionSnapshot(nextPhase==='submitted'?'submitted':nextPhase==='unconfirmed'?'unconfirmed':'stopped');
    const recordedId=activeSessionId,recordedEvidence=[...lastSubmissionOutcome.evidence];
    if(recordedId){
      const state=nextPhase==='submitted'?'submitted':nextPhase==='unconfirmed'?'unconfirmed':'stopped';
      void markApplicationSession(recordedId,state,recordedEvidence).catch(()=>{});
    }
    clearSessionState(nextPhase);
    if (tabId !== undefined) {
      void chrome.runtime.sendMessage({ type: 'applypilot:clear-step-nav', tabId }).catch(() => {});
      await Promise.all(
        (fIds.length ? fIds : [0]).map(fId =>
          chrome.tabs.sendMessage(tabId, { type: 'applypilot:stop-scan' }, { frameId: fId }).catch(() => {})
        )
      );
      void chrome.runtime
        .sendMessage({ type: 'applypilot:session-badge', tabId, active: false, count: 0 })
        .catch(() => {});
    }
    persistSessionMeta(true);
    if (!silent) onStatus('Stopped. ApplyPilot is inactive on this page.');
    render();
  }

  async function suspendForCollapse() {
    if(sessionActive){
      persistSessionMeta();
      await saveAiLedger(aiPageKey());
    }
  }

  async function runAutofill(automatic = false) {
    if (!sessionActive || activeTabId === undefined || isBusy() || (automatic && !settings.autoFillEnabled)) return;
    if (phase === 'submitting' || phase === 'submitted' || phase === 'unconfirmed') return;
    const generation=scanGeneration;
    savedState = await load();
    answers = await approvedAnswers();
    rebuildPlan();
    if(generation!==scanGeneration||!sessionActive)return;
    const selected = plan.filter(
      p =>
        p.status === 'ready' &&
        p.autoFillEligible &&
        !drafts.has(p.key) &&
        (!automatic || !attempted.has(p.key + ':' + p.value))
    );
    if (!selected.length||isBusy()){schedulePageAi();return;}
    filling = true;render();
    for (const p of selected) attempted.add(p.key + ':' + p.value);
    try {
      const byFrame = new Map<number, FillPayloadItem[]>();
      for (const item of selected) {
        const fId = fieldFrameMap.get(item.key) ?? 0;
        const list = byFrame.get(fId) || [];
        if (item.isFile && item.fileDocId) {
          let original: File | undefined;
          try {
            original = await getOriginal(item.fileDocId);
          } catch {
            original = undefined;
          }
          if (!original) {
            outcomes.set(item.key,{ok:false,byApplyPilot:true,value:item.value,reason:'Original file unavailable. Re-import it in Resumes or choose it on the website.'});
            continue;
          }
          list.push({
            key: item.key,
            type: item.type,
            value: item.value,
            file: {
              name: item.fileName || original.name,
              mimeType: original.type || 'application/octet-stream',
              base64: await fileToBase64(original)
            }
          });
        } else {
          list.push({
            key: item.key,
            type: item.type,
            value: item.value,
            matchedOption: item.matchedOption,
            widgetAdapter: item.widgetAdapter
          });
        }
        byFrame.set(fId, list);
      }

      let count = 0;
      for (const [fId, payload] of byFrame) {
        if (generation!==scanGeneration||!sessionActive)return;
        if (!payload.length) continue;
        const res = (await chrome.tabs.sendMessage(
          activeTabId,
          {
            type: 'applypilot:fill',
            sessionId: activeSessionId,
            applicationSession: frameResults.get(fId)?.application?.session,
            items: payload
          },
          { frameId: fId }
        )) as { ok?: boolean; results?: FillResultItem[]; result?: UniversalExtractionResult } | undefined;
        if(generation!==scanGeneration||!sessionActive)return;
        if (!res?.ok || !Array.isArray(res.results)) continue;
        for (const r of res.results) {
          const sent = selected.find(p => p.key === r.key);
          if (sent) {
            outcomes.set(r.key, { value: sent.value, ok: r.ok, reason: r.reason, byApplyPilot: true, verification: r.verification });
            if (r.ok) {
              drafts.delete(r.key);
              count++;
            }
          }
        }
        if (res.result){
          const filledKeys=new Set(res.results.filter(r=>r.ok).map(r=>r.key));
          if(filledKeys.size)learning.observe(res.result.questions.filter(q=>q.controlKey&&filledKeys.has(q.controlKey)),application(),'extension');
          adoptFrameResult(fId, res.result);
        }
      }
      mergeFrameResults();
      rebuildPlan();
      if (count > 0) {
        onStatus(`Auto-filled ${count} field${count === 1 ? '' : 's'}. Review before submitting.`);
      }
      render();
    } catch (e) {
      onStatus(e instanceof Error ? e.message : String(e));
      render();
    } finally {
      filling = false;render();
      const hadPendingUpdates=pendingUpdates.size>0;
      applyPendingUpdates();
      if(hadPendingUpdates||generation!==scanGeneration)scheduleAutoFill();
      else if(phase==='active')schedulePageAi();
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if(msg?.type==='applypilot:website-step-nav' && sessionActive && msg.sessionId===activeSessionId && sender.tab?.id===activeTabId){
      phase='navigating';lastStepSignature=stepSignature();clearNavTimer();
      navTimer=setTimeout(()=>{navTimer=undefined;if(phase==='navigating'){phase='active';void rescanActiveTab();}},2500);
    }
    if(msg?.type==='applypilot:website-submit' && sessionActive && msg.sessionId===activeSessionId && sender.tab?.id===activeTabId){
      phase='submitting';
      clearNavTimer();
      navTimer=setTimeout(()=>{if(phase==='submitting'){phase='unconfirmed';lastSubmissionOutcome={status:'unconfirmed',evidence:['No explicit application confirmation was detected.']};render();}},4500);
    }
    if (msg?.type === 'applypilot:extraction-update' && msg.result) {
      if (!sessionActive || msg.sessionId !== activeSessionId || sender.tab?.id !== activeTabId) return;
      const fId = sender.frameId ?? msg.frameId ?? 0;
      if (isBusy()) {
        pendingUpdates.set(fId, msg.result as UniversalExtractionResult);
        return;
      }
      adoptFrameResult(fId, msg.result as UniversalExtractionResult);
      mergeFrameResults();
      rebuildPlan();
      render();
      scheduleAutoFill();
    }
    if (msg?.type === 'applypilot:session-navigated' && msg.sessionId === activeSessionId && sender.tab?.id === activeTabId) {
      attempted.clear();
      activeTabUrl = msg.toUrl || activeTabUrl;
    }
    if (msg?.type === 'applypilot:step-navigation-complete' && msg.tabId === activeTabId && msg.sessionId===activeSessionId && sessionActive) {
      clearNavTimer();
      reloadPendingUrl='';
      activeTabUrl = msg.url || activeTabUrl;
      attempted.clear();
      outcomes.clear();
      drafts.clear();
      validationErrors.clear();
      if (msg.isFinalSubmission) {
        void startScan({ keepPhase: 'submitting', isStepTransition: true }).then(async () => {
          const outcome = [...frameResults.values()]
            .map(r => r.submissionOutcome)
            .find(o => o?.status === 'verified');
          if (!outcome && phase === 'submitting') {
            lastSubmissionOutcome = {
              status: 'unconfirmed',
              evidence: ['No explicit confirmation or thank-you message was detected on the resulting page.']
            };
            phase = 'unconfirmed';
            render();
          }
        });
      } else {
        void startScan({ keepPhase: 'active', isStepTransition: true });
      }
    }
  });

  chrome.tabs.onUpdated.addListener((id, change, tab) => {
    if(id!==activeTabId||!sessionActive)return;
    if(change.url&&!change.status&&urlOrigin(change.url)===urlOrigin(activeTabUrl)){
      activeTabUrl=change.url;
      // pushState and replaceState need not produce a DOM mutation or popstate.
      void rescanActiveTab();
    }
    if(change.status==='loading'&&phase!=='navigating'&&phase!=='submitting'){
      reloadPendingUrl=activeTabUrl;
      phase='navigating';
      onStatus('Checking the reloaded page…');
    }
    if(change.status==='complete'&&reloadPendingUrl){
      const prior=reloadPendingUrl;reloadPendingUrl='';
      if(tab.url===prior||(tab.url&&visitedUrls.has(tab.url)&&urlOrigin(tab.url)===urlOrigin(prior)))void startScan({keepPhase:'active',isStepTransition:true});
      else setTimeout(()=>{
        if(phase==='navigating'&&activeTabUrl===prior){void stopScan(true,'stopped');onStatus('New page loaded — click Scan again to continue.');}
      },500);
    }
  });
  chrome.tabs.onRemoved.addListener(id => {
    if (id === activeTabId && sessionActive) {
      clearSessionState('idle');
      activeTabId = undefined;
      render();
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if(area==='session'&&changes.applypilotActivation){
      const target=changes.applypilotActivation.newValue as {tabId:number}|undefined;
      if(target?.tabId!==undefined&&target.tabId!==activeTabId){
        ctx.targetTabId=target.tabId;
        void startScan();
      }
    }
    if(area==='session'&&changes.applypilotAiSession){aiSuggestions.clear();clearAiCache();void refreshConfig();}
    if (area !== 'local') return;
    if (changes.applypilotSettings) {
      void loadSettings().then(s => {
        settings = s;
        if(!s.aiEnabled||!s.pageAiConsent){aiSuggestions.clear();clearAiCache();}
        void refreshConfig();
      });
    }
    if(changes.applypilotAiVault){aiSuggestions.clear();clearAiCache();void refreshConfig();}
    if ((changes.candidate || changes.approvedAnswers) && sessionActive) {
      aiSuggestions.clear();
      void Promise.all([load(), approvedAnswers()]).then(([s, a]) => {
        savedState = s;
        answers = a;
        if (isBusy()) return;
        rebuildPlan();
        render();
        scheduleAutoFill();
      });
    }
  });

  if (ctx.autoActivate) {
    void startScan();
  } else {
    render();
  }

  return {
    scan: () => startScan(),
    stop: () => stopScan(),
    prepareForDataDeletion:async()=>{await stopScan(true);if(sessionSnapshotTimer){clearTimeout(sessionSnapshotTimer);sessionSnapshotTimer=undefined;}await aiLedgerWrite;await waitForApplicationSessionWrites();await chrome.storage.session?.remove(['applypilotAiPageLedger','applypilotSessionMeta']);},
    suspendForCollapse,
    getTargetTabId: () => activeTabId,
    isActive: () => sessionActive,
    refresh: () => {
      rebuildPlan();
      render();
    }
  };
}
