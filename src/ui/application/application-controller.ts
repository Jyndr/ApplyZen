import {
  aiCacheKey,
  clearAiCache,
  prepareAiRequest,
  requestAiBatch,
  type AiRequest,
  type AiResult
} from '../../ai/answer-assistance';
import { aiStatus, type AiStatus } from '../../ai/client';
import { questionMeaning, scopes, type ApplicationContext } from '../../core/answers/answer-memory';
import {
  buildFillPlan,
  type FillPayloadItem,
  type FillPlanItem,
  type FillResultItem
} from '../../core/answers/answer-resolver';
import type { DetectedField } from '../../core/questions/field-classifier';
import type {
  ApplicationAction,
  ApplicationRegionInfo,
  SubmissionOutcome,
  UniversalExtractionResult,
  UniversalQuestion,
  ValidationIssue
} from '../../core/questions/question-model';
import { combineFrames, primaryFrame } from '../../extraction/questions/frame-results';
import {
  markApplicationSession,
  recordHistory,
  saveApplicationSession,
  waitForApplicationSessionWrites,
  type ApplicationSessionRecord
} from '../../features/application/application-session';
import { LearningSession, type LearnedAnswer } from '../../features/application/learning-session';
import { hasAccess, originPattern, requestAccess } from '../../features/permissions/browser-access';
import type { Knowledge } from '../../features/profile/candidate-knowledge';
import type { Source } from '../../features/profile/candidate-model';
import { findOriginal, resumePayload } from '../../features/resume/resume-selection';
import { approvedAnswers, remember } from '../../storage/answer-repository';
import { load } from '../../storage/candidate-repository';
import { download, getOriginal } from '../../storage/original-files';
import { readAiLedger, writeAiLedger, type PageReview } from '../../storage/page-review';
import { loadSettings, type ApplyPilotSettings } from '../../storage/settings-repository';
import { preserveFieldFocus } from '../elements';
import { renderCompletedRow } from './answer-controls';
import { renderFooter, renderOverview, sanitizeLocation, type WorkflowPhase } from './application-navigation';
import { renderDiagnostics } from './diagnostics';
import { buildPagePlan, type FillOutcome } from './page-plan';
import { questionEditor } from './question-editor';
import { groupQuestions } from './question-groups';
import { submissionReview, unconfirmedSubmission } from './submission-review';
import { suggestionReview } from './suggestion-review';

export interface ScannerContext {
  getKnowledge: () => Knowledge;
  getLatestDocument: () => Source | undefined;
  targetTabId?: number;
  autoActivate?: boolean;
  onSiteAccessChanged: () => void;
  isExpandedView?: boolean;
}

function urlOrigin(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export function mountScanner(container: HTMLElement, ctx: ScannerContext, onStatus: (msg: string) => void) {
  const drafts = new Map<string, string>();
  const validationErrors = new Map<string, string>();
  const outcomes = new Map<string, FillOutcome>();
  const attempted = new Set<string>();
  const activeFills = new Set<string>();
  const queuedFills = new Map<
    string,
    {
      q: UniversalQuestion;
      item: FillPlanItem;
      field: DetectedField;
      val: string;
      options: string[];
      allowOverwrite: boolean;
    }
  >();
  const learning = new LearningSession();
  let reviewAnswers: LearnedAnswer[] = [];
  const reviewSelected = new Set<string>();
  const reviewValues = new Map<string, string>();
  const reviewScopes = new Map<string, (typeof scopes)[number]>();
  const reviewDates = new Map<string, string>();
  const reviewConflicts = new Set<string>();

  let settings: ApplyPilotSettings = { autoFillEnabled: true, developerMode: false, aiEnabled: false };
  const aiSuggestions = new Map<string, { request: AiRequest; result: AiResult; session: string }>();
  const aiReviewDrafts = new Map<string, string>();
  const aiRejected = new Set<string>();
  const aiApproved = new Set<string>();
  const pageAiAttempts = new Map<string, number>();
  let batchPending = false;
  let config: AiStatus | undefined;
  let aiStage = '';
  const aiUsage = new Map<string, { inputTokens: number; outputTokens: number; latencyMs: number }>();
  const omitted = new Set<string>();
  async function refreshConfig() {
    config = await aiStatus().catch(() => undefined);
    if (sessionActive) {
      render();
      scheduleAutoFill();
    }
  }
  function pageId() {
    // Short opaque label for diagnostics and provider context. Dedup uses the full signature.
    let id = 0;
    for (const c of currentPage) id = (Math.imul(id, 31) + c.charCodeAt(0)) >>> 0;
    return 'page-' + id.toString(36);
  }
  let aiFailure = '';
  let aiPageTimer: ReturnType<typeof setTimeout> | undefined;
  let optionalQuestionsOpen: boolean | undefined;
  let lastSnapshotPage = '';
  let sessionSnapshotTimer: ReturnType<typeof setTimeout> | undefined;
  let aiLedgerWrite: Promise<void> = Promise.resolve();
  async function recordAiMetric(
    patch: {
      calls?: number;
      inputTokens?: number;
      outputTokens?: number;
      latencyMs?: number;
      cacheHits?: number;
      failedRequests?: number;
    },
    identity = application().identity
  ) {
    const all =
      ((await chrome.storage.local.get('applypilotAiMetrics')).applypilotAiMetrics as Record<
        string,
        Record<string, number | string>
      >) || {};
    const current = all[identity] || {};
    for (const [key, value] of Object.entries(patch)) current[key] = (Number(current[key]) || 0) + value;
    const config = await aiStatus().catch(() => undefined);
    if (config?.configured) {
      current.provider = config.provider || '';
      current.model = config.model || '';
    }
    current.questionsResolvedWithoutAi = plan.filter(
      (p) => p.status === 'ready' || p.status === 'filled' || p.status === 'existing'
    ).length;
    current.approvedAnswerReuse = plan.filter((p) =>
      p.evidence?.some((e) => e.startsWith('answer-memory:'))
    ).length;
    all[identity] = current;
    await chrome.storage.local.set({ applypilotAiMetrics: all });
  }
  let phase: WorkflowPhase = 'idle';
  let sessionActive = false;
  let activeSessionId = '';
  let activeTabId: number | undefined = ctx.targetTabId;
  let activeTabUrl = '';
  let reloadPendingUrl = '';
  const visitedUrls = new Set<string>();
  let currentPage = '';
  let scanGeneration = 0;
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

  void loadSettings()
    .then((s) => {
      settings = s;
    })
    .catch(() => onStatus('Unable to read settings. Reopen ApplyPilot.'));

  function isBusy() {
    return filling || activeFills.size > 0;
  }

  function stepSignature(): string {
    return JSON.stringify(
      allQuestions.map((q) => [q.normalizedText, q.questionType, q.options, q.limits, q.instructions, q.required])
    );
  }

  function aiPageKey() {
    const primary = primaryFrame(frameResults);
    return JSON.stringify([
      activeSessionId,
      primary?.optionalContext?.jobTitle,
      primary?.optionalContext?.company,
      stepSignature()
    ]);
  }
  function syncPage() {
    const key = aiPageKey();
    if (currentPage === key) return;
    currentPage = key;
    omitted.clear();
    aiSuggestions.clear();
    aiReviewDrafts.clear();
    aiRejected.clear();
    aiApproved.clear();
    aiFailure = '';
    if (allQuestions.length) void restoreAiPage();
  }

  function queueSessionSnapshot(state: ApplicationSessionRecord['submissionState'] = 'active') {
    if (!activeSessionId || !allQuestions.length) return;
    const now = new Date().toISOString(),
      app = application(),
      pageId = aiPageKey(),
      primary = primaryFrame(frameResults);
    const snapshot: ApplicationSessionRecord = {
      id: activeSessionId,
      identity: app.identity,
      title: primary?.title || '',
      company: app.company || '',
      role: app.role || '',
      startedAt: now,
      updatedAt: now,
      currentPageId: pageId,
      pages: [
        {
          id: pageId,
          url: primary?.url || activeTabUrl,
          visitedAt: now,
          updatedAt: now,
          aiAttempts: pageAiAttempts.get(pageId) || 0,
          questions: allQuestions.map((q) => {
            const item = plan.find((p) => p.key === q.controlKey),
              outcome = item && outcomes.get(item.key),
              suggestion = item && aiSuggestions.get(item.key);
            return {
              id: q.id,
              text: q.originalText,
              status: item?.status || q.answerState,
              deterministicValue: item?.decision === 'autofill' ? item.value : undefined,
              aiSuggestion: suggestion?.result.proposedAnswer || undefined,
              aiApproved: item ? aiApproved.has(item.key) : undefined,
              aiRejected: item ? aiRejected.has(item.key) : undefined,
              userEditedAnswer: item ? aiReviewDrafts.get(item.key) || drafts.get(item.key) : undefined,
              filledValue: outcome?.value,
              fillAccepted: outcome?.ok,
              validationFailure: (item && validationErrors.get(item.key)) || outcome?.reason
            };
          })
        }
      ],
      submissionState: state,
      submissionEvidence: lastSubmissionOutcome.evidence.length ? lastSubmissionOutcome.evidence : undefined
    };
    if (sessionSnapshotTimer) clearTimeout(sessionSnapshotTimer);
    if (lastSnapshotPage !== pageId) {
      lastSnapshotPage = pageId;
      void saveApplicationSession(snapshot).catch(() => {});
    }
    sessionSnapshotTimer = setTimeout(() => {
      sessionSnapshotTimer = undefined;
      void saveApplicationSession(snapshot).catch(() => {});
    }, 300);
  }

  function saveAiLedger(key: string) {
    const record: PageReview = {
      attempts: pageAiAttempts.get(key) || 0,
      fields: allQuestions.map((q) => q.controlKey || ''),
      revision: config?.revision,
      usage: aiUsage.get(key),
      suggestions: [...aiSuggestions].map(([fieldKey, s]) => ({ key: fieldKey, ...s })),
      failure: aiFailure,
      drafts: [...drafts],
      reviewDrafts: [...aiReviewDrafts],
      rejected: [...aiRejected],
      approved: [...aiApproved]
    };
    const work = aiLedgerWrite.then(() => writeAiLedger(key, record));
    aiLedgerWrite = work.then(
      () => {},
      () => {}
    );
    return work;
  }
  async function restoreAiPage() {
    const key = aiPageKey();
    await aiLedgerWrite;
    const record = (await readAiLedger())[key];
    if (!record || key !== aiPageKey() || !sessionActive) return;
    pageAiAttempts.set(key, record.attempts);
    if (record.usage) aiUsage.set(key, record.usage);
    const remap = (k: string) => allQuestions[record.fields.indexOf(k)]?.controlKey || k;
    for (const [k, v] of record.drafts) if (!drafts.has(remap(k))) drafts.set(remap(k), v);
    if (!settings.aiEnabled || !settings.pageAiConsent || record.revision !== config?.revision) return;
    aiFailure = record.failure;
    const eligible = eligibleAiQuestions();
    for (const s of record.suggestions) {
      const match = eligible.find((e) => e.item.key === remap(s.key));
      if (match && aiCacheKey(s.request) === aiCacheKey(match.request)) aiSuggestions.set(match.item.key, s);
    }
    for (const [k, v] of record.reviewDrafts)
      if (aiSuggestions.has(remap(k)) && !aiReviewDrafts.has(remap(k))) aiReviewDrafts.set(remap(k), v);
    for (const k of record.rejected) aiRejected.add(remap(k));
    for (const k of record.approved) aiApproved.add(remap(k));
    render();
  }

  function aiCandidates() {
    if (!savedState || !sessionActive) return [];
    const app = application(),
      primary = primaryFrame(frameResults),
      description = primary?.optionalContext?.descriptionPreview || '';
    const page = pageId();
    return allQuestions.map((q, index) => {
      const item = plan.find((p) => p.key === q.controlKey);
      if (!item || q.frameId !== primary?.diagnostics.frameId)
        return { q, item, reason: 'Outside the active form' };
      if (drafts.has(item.key)) return { q, item, reason: 'Candidate draft' };
      const { request, reason } = prepareAiRequest(q, item, savedState!, app, answers, description);
      if (request) {
        request.applicationIdentity = activeSessionId;
        request.applicationSession = page;
        request.question.id = 'q' + (index + 1);
      }
      return { q, item, request, reason };
    });
  }
  function eligibleAiQuestions() {
    return aiCandidates().filter(
      (e): e is { q: UniversalQuestion; item: FillPlanItem; request: AiRequest; reason: string } => !!e.request
    );
  }
  function aiStatusText() {
    if (filling) return 'Deterministic autofill in progress';
    if (!settings.aiEnabled) return 'AI disabled';
    if (!config) return 'Checking AI configuration';
    if (!config.configured) return 'Provider not configured · Choose one in Settings';
    if (!config.unlocked) return 'Credentials locked · Unlock the saved key in Settings';
    if (!settings.pageAiConsent) return 'Consent required · Enable automatic page assistance in Settings';
    if (aiStage) return aiStage;
    if (aiFailure) return 'Provider request failed';
    if (!eligibleAiQuestions().length) return 'No eligible unresolved questions';
    if (aiSuggestions.size)
      return eligibleAiQuestions().some(
        (e) => aiSuggestions.get(e.item.key)?.result.proposedAnswer && !aiRejected.has(e.item.key)
      )
        ? 'Suggestions ready · Review before filling'
        : 'Needs clarification · Add your own answers';
    return pageAiAttempts.get(currentPage)
      ? 'Page already requested · No current suggestions'
      : 'Preparing AI context';
  }
  async function requestPageAi(retry = false) {
    if (
      batchPending ||
      isBusy() ||
      !settings.aiEnabled ||
      !settings.pageAiConsent ||
      !sessionActive ||
      phase !== 'active'
    )
      return;
    const pageKey = currentPage;
    if (!retry && pageAiAttempts.get(pageKey)) return;
    await navigator.locks.request('applypilot-' + pageId(), async () => {
      if (pageKey !== currentPage || batchPending || isBusy()) return;
      config = await aiStatus().catch(() => undefined);
      if (!config?.configured || !config.unlocked) {
        render();
        return;
      }
      await restoreAiPage();
      const attempts = pageAiAttempts.get(pageKey) || 0;
      if (
        (attempts && !retry) ||
        pageKey !== currentPage ||
        isBusy() ||
        phase !== 'active' ||
        !settings.pageAiConsent ||
        !settings.aiEnabled
      )
        return;
      const eligible = eligibleAiQuestions();
      if (!eligible.length) {
        render();
        return;
      }
      pageAiAttempts.set(pageKey, attempts + 1);
      batchPending = true;
      aiFailure = '';
      aiStage = 'Preparing AI context';
      render();
      const identity = application().identity;
      try {
        await saveAiLedger(pageKey);
        if (pageKey !== currentPage) return;
        const response = await requestAiBatch(
          eligible.map((e) => e.request),
          (stage) => {
            aiStage = stage;
            render();
          },
          retry
        );
        aiUsage.set(pageKey, response.usage);
        await recordAiMetric(
          { calls: response.calls, ...response.usage, cacheHits: response.cacheHits },
          identity
        ).catch(() => {});
        if (pageKey !== currentPage || !sessionActive || !settings.aiEnabled || !settings.pageAiConsent) return;
        const latest = eligibleAiQuestions();
        for (const [index, e] of eligible.entries()) {
          const match = latest.find((v) => v.request.question.id === e.request.question.id);
          if (match && aiCacheKey(match.request) === aiCacheKey(e.request))
            aiSuggestions.set(match.item.key, {
              request: e.request,
              result: response.results[index],
              session: application().session
            });
        }
        await saveAiLedger(pageKey);
        queueSessionSnapshot();
      } catch (e) {
        if (pageKey !== currentPage) return;
        aiFailure =
          e instanceof Error && e.name === 'Error'
            ? e.message
            : 'AI validation failed. Continue manually or retry.';
        await recordAiMetric({ failedRequests: 1 }, identity).catch(() => {});
        await saveAiLedger(pageKey).catch(() => {});
      } finally {
        batchPending = false;
        aiStage = '';
        render();
        if (pageKey !== currentPage) scheduleAutoFill();
      }
    });
  }

  function schedulePageAi() {
    if (aiPageTimer) clearTimeout(aiPageTimer);
    aiPageTimer = setTimeout(() => {
      aiPageTimer = undefined;
      void requestPageAi();
    }, 450);
  }

  function persistSessionMeta(suspended = false) {
    if (!chrome.storage?.session || activeTabId === undefined) return;
    const primary = primaryFrame(frameResults);
    return chrome.storage.session
      .set({
        applypilotSessionMeta: {
          tabId: activeTabId,
          sessionId: activeSessionId,
          visited: [...visitedUrls].slice(-32),
          url: activeTabUrl || primary?.url || '',
          title: primary?.optionalContext?.jobTitle || primary?.title || '',
          company: primary?.optionalContext?.company || '',
          questionCount: allQuestions.length,
          suspended,
          updatedAt: Date.now()
        }
      })
      .catch(() => onStatus('Unable to preserve this application session.'));
  }

  function clearNavTimer() {
    if (navTimer) {
      clearTimeout(navTimer);
      navTimer = undefined;
    }
  }

  function scheduleAutoFill() {
    if (
      settings.autoFillEnabled &&
      sessionActive &&
      phase === 'active' &&
      !isBusy() &&
      plan.some((p) => p.autoFillEligible && p.status === 'ready' && !attempted.has(p.key + ':' + p.value))
    ) {
      setTimeout(() => {
        if (
          settings.autoFillEnabled &&
          sessionActive &&
          phase === 'active' &&
          !isBusy() &&
          plan.some((p) => p.autoFillEligible && p.status === 'ready' && !attempted.has(p.key + ':' + p.value))
        ) {
          void runAutofill(true);
        }
      }, 220);
    } else schedulePageAi();
  }

  function clearSessionState(nextPhase: WorkflowPhase = 'idle') {
    clearNavTimer();
    scanGeneration++;
    visitedUrls.clear();
    currentPage = '';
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
    if (nextPhase !== 'submitted') lastSubmissionOutcome = { status: 'none', evidence: [] };
    fieldFrameMap.clear();
    plan = [];
    attempted.clear();
    outcomes.clear();
    queuedFills.clear();
    drafts.clear();
    validationErrors.clear();
    optionalQuestionsOpen = undefined;
    aiSuggestions.clear();
    aiReviewDrafts.clear();
    aiRejected.clear();
    aiApproved.clear();
    if (aiPageTimer) clearTimeout(aiPageTimer);
    if (nextPhase !== 'submitted') {
      learning.clear();
      reviewAnswers = [];
    }
  }

  function updateBadge(active: boolean, count: number) {
    if (activeTabId === undefined) return;
    void chrome.runtime
      .sendMessage({ type: 'applypilot:session-badge', tabId: activeTabId, active, count })
      .catch(() => {});
  }

  function newAnswersForReview() {
    return learning.values().filter((a) => {
      if (
        Object.values(answers).some(
          (saved) =>
            questionMeaning(saved.question) === questionMeaning(a.question) && saved.value.trim() === a.value
        )
      )
        return false;
      if (!savedState?.knowledge) return true;
      const field = {
        key: a.key,
        label: a.question,
        type: a.controlType,
        status: 'recognized',
        canonical: a.canonical,
        options: a.options,
        existingValue: false,
        currentValue: ''
      } as DetectedField;
      return buildFillPlan([field], savedState.knowledge)[0]?.value?.trim() !== a.value;
    });
  }

  function mergeFrameResults() {
    const frames = combineFrames(frameResults);
    const { primary } = frames;
    ({
      allQuestions,
      allTextCandidates,
      allSensitiveMeta,
      allDetectedFields,
      allActions,
      allValidationIssues,
      allRegions,
      activeRegionInfo,
      fieldFrameMap
    } = frames);
    if (sessionActive && phase !== 'submitted' && phase !== 'unconfirmed') {
      const app = application();
      learning.observe(allQuestions, app);
    }

    // Handle post-navigation or post-submission outcome transitions.
    if (
      phase === 'submitting' ||
      (phase === 'active' && [...frameResults.values()].some((r) => r.submissionOutcome?.status === 'verified'))
    ) {
      const outcome = [...frameResults.values()]
        .map((r) => r.submissionOutcome)
        .find((o) => o?.status === 'verified');
      if (outcome) {
        clearNavTimer();
        lastSubmissionOutcome = outcome;
        const p = primaryFrame(frameResults);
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
        }).catch(() => onStatus('The site confirmed submission, but history could not be saved.'));
        reviewAnswers = newAnswersForReview();
        reviewSelected.clear();
        reviewAnswers.forEach((a) => reviewSelected.add(a.key));
        void stopScan(true, 'submitted');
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
        void chrome.runtime.sendMessage({ type: 'applypilot:clear-step-nav', tabId: activeTabId }).catch(() => {});
        phase = 'active';
        lastActionNote = '';
        onStatus(
          `Next step ready — ${allQuestions.length} field${allQuestions.length === 1 ? '' : 's'} detected.`
        );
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

    if (
      phase === 'active' &&
      !navTimer &&
      [...frameResults.values()].some((r) => r.submissionOutcome?.status === 'unconfirmed')
    ) {
      navTimer = setTimeout(() => {
        navTimer = undefined;
        if (!sessionActive || phase !== 'active') return;
        phase = 'unconfirmed';
        lastSubmissionOutcome = {
          status: 'unconfirmed',
          evidence: ['No explicit confirmation was detected after the website submission action.']
        };
        render();
      }, 2200);
    }

    if (sessionActive && phase === 'active') {
      if (primary?.diagnostics.frameId === 0 && primary.url && urlOrigin(primary.url) === urlOrigin(activeTabUrl))
        activeTabUrl = primary.url;
      if (activeTabUrl) visitedUrls.add(activeTabUrl);
    }
    syncPage();
    updateBadge(sessionActive, allQuestions.length);
    persistSessionMeta(false);
  }

  function adoptFrameResult(fId: number, res: UniversalExtractionResult) {
    const prev = frameResults.get(fId);
    const primary = primaryFrame(frameResults);
    const isPrimary = !primary || primary.diagnostics.frameId === fId;
    const replaced =
      prev?.questions.length &&
      prev.questions.every((q) => !res.questions.some((next) => next.controlKey === q.controlKey));
    if (isPrimary && prev && (prev.application?.session !== res.application?.session || replaced)) {
      currentPage = '';
      void saveAiLedger(aiPageKey()).catch(() => {});
      aiSuggestions.clear();
      aiReviewDrafts.clear();
      aiRejected.clear();
      aiApproved.clear();
      aiFailure = '';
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
    const primary = primaryFrame(frameResults);
    return {
      ...(primary?.application || { identity: activeTabUrl || '', session: '' }),
      company: primary?.optionalContext?.company || '',
      role: primary?.optionalContext?.jobTitle || ''
    };
  }

  function rebuildPlan() {
    plan = buildPagePlan({
      savedState,
      answers,
      context: application(),
      primary: primaryFrame(frameResults),
      frameCount: frameResults.size,
      fieldFrameMap,
      allQuestions,
      allDetectedFields,
      latestDocument: ctx.getLatestDocument(),
      knowledgeDraft: ctx.getKnowledge(),
      drafts,
      outcomes
    });
    if (plan.length) queueSessionSnapshot();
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
    if (!permissionBlockedOrigin) return;
    permBtn.disabled = true;
    try {
      const granted = await requestAccess(permissionBlockedOrigin);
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
    } finally {
      permBtn.disabled = false;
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
        outcomes.set(item.key, {
          value: val,
          ok: true,
          reason: result?.reason,
          byApplyPilot: true,
          verification: result?.verification
        });
        drafts.delete(item.key);
        if (response?.result)
          learning.observe((response.result as UniversalExtractionResult).questions, application(), 'extension');
      } else {
        outcomes.set(item.key, {
          value: val,
          ok: false,
          reason: result?.reason,
          byApplyPilot: true,
          verification: result?.verification
        });
      }
      if (response?.result) {
        adoptFrameResult(targetFrameId, response.result as UniversalExtractionResult);
        mergeFrameResults();
        rebuildPlan();
      }
      const wasExisting = field.existingValue;
      onStatus(
        result?.ok
          ? wasExisting
            ? `Updated ${item.label}.`
            : `Filled ${item.label}.`
          : result?.reason || `Could not update ${item.label} — complete it on the page.`
      );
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
    const limits = q.limits;
    const multiple = q.multiple || q.questionType === 'checkbox-group';
    const selected = (multiple ? val.split(/[,;\n]+/) : [val]).map((s) => s.trim()).filter(Boolean);
    const constraintError =
      options.length && selected.some((s) => !options.includes(s))
        ? 'Choose an available option.'
        : multiple && limits.exactSelect !== undefined && selected.length !== limits.exactSelect
          ? `Select exactly ${limits.exactSelect} options.`
          : multiple && limits.minSelect !== undefined && selected.length < limits.minSelect
            ? `Select at least ${limits.minSelect} options.`
            : multiple && limits.maxSelect !== undefined && selected.length > limits.maxSelect
              ? `Select at most ${limits.maxSelect} options.`
              : limits.maxLength !== undefined && val.length > limits.maxLength
                ? 'Shorten your answer to ' + limits.maxLength + ' characters.'
                : limits.minLength !== undefined && val.length < limits.minLength
                  ? 'Enter at least ' + limits.minLength + ' characters.'
                  : limits.charLimit !== undefined && val.length > limits.charLimit
                    ? `Use at most ${limits.charLimit} characters.`
                    : limits.wordLimit !== undefined && val.trim().split(/\s+/).length > limits.wordLimit
                      ? `Use at most ${limits.wordLimit} words.`
                      : undefined;
    if (constraintError) {
      validationErrors.set(item.key, constraintError);
      onStatus(`${item.label}: ${constraintError}`);
      render();
      return;
    }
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

  const renderUnansweredCard = questionEditor({
    validationErrors,
    drafts,
    aiSuggestions,
    fillValueDirect,
    fillSingleItem,
    copyText,
    onEdit: () => {
      void saveAiLedger(aiPageKey()).catch(() => onStatus('Could not save the current review.'));
      queueSessionSnapshot();
      updateFillEnteredButton();
    }
  });

  let fillEnteredBtn: HTMLButtonElement | undefined;
  function updateFillEnteredButton() {
    if (!fillEnteredBtn) return;
    const count = [...drafts.entries()].filter(([, v]) => v.trim().length > 0).length;
    fillEnteredBtn.hidden = count < 2;
    fillEnteredBtn.textContent = `Fill all entered (${count})`;
  }

  function renderWebsiteOnlyRow(
    label: string,
    note: string,
    fileDocId?: string,
    fileName?: string,
    copyVal?: string,
    fileKey?: string,
    fileFrameId?: number
  ): HTMLElement {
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
      if (fileKey && fileFrameId !== undefined) {
        const attach = document.createElement('button');
        attach.type = 'button';
        attach.className = 'btn-secondary btn-sm';
        attach.textContent = 'Attach resume';
        attach.onclick = async () => {
          if (activeTabId === undefined) return;
          const original = await getOriginal(fileDocId);
          if (!original) {
            onStatus('Original resume is unavailable. Re-import it in Profile.');
            return;
          }
          attach.disabled = true;
          try {
            const response = await chrome.tabs.sendMessage(
              activeTabId,
              {
                type: 'applypilot:fill',
                sessionId: activeSessionId,
                applicationSession: frameResults.get(fileFrameId)?.application?.session,
                items: [{ key: fileKey, type: 'file', value: original.name, file: await resumePayload(original) }]
              },
              { frameId: fileFrameId }
            );
            const result = response?.results?.[0] as FillResultItem | undefined;
            if (result)
              outcomes.set(fileKey, {
                ok: result.ok,
                value: original.name,
                byApplyPilot: true,
                reason: result.reason,
                verification: result.verification
              });
            onStatus(result?.reason || 'Choose the resume in the website file picker.');
            if (response?.result) {
              adoptFrameResult(fileFrameId, response.result as UniversalExtractionResult);
              mergeFrameResults();
              rebuildPlan();
              render();
            }
          } catch {
            onStatus('This uploader requires manual selection. Download the resume and choose it on the website.');
          } finally {
            attach.disabled = false;
          }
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
      navTimer = setTimeout(
        async () => {
          if (phase === 'submitting') {
            lastSubmissionOutcome = {
              status: 'unconfirmed',
              evidence: ['No explicit confirmation or thank-you message was detected after submitting.']
            };
            phase = 'unconfirmed';
            lastActionNote =
              'Submission status unconfirmed — check the webpage directly. Do not retry automatically.';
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
        },
        action.isFinalSubmission ? 2200 : 2000
      );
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
    const primaryFrameId = primaryFrame(frameResults)?.diagnostics.frameId ?? 0;
    try {
      const resp = (await chrome.tabs.sendMessage(
        activeTabId,
        { type: 'applypilot:select-region', regionId },
        { frameId: primaryFrameId }
      )) as { ok?: boolean; result?: UniversalExtractionResult } | undefined;
      if (resp?.ok && resp.result) {
        adoptFrameResult(primaryFrameId, resp.result);
        mergeFrameResults();
        rebuildPlan();
        render();
        if (settings.autoFillEnabled) scheduleAutoFill();
      }
    } catch {
      onStatus('Could not switch application region.');
    }
  }

  function render() {
    const restoreFocus = preserveFieldFocus(output);
    const completedOpen = output.querySelector<HTMLDetailsElement>('#completed-section')?.open;
    const diagnosticsOpen = output.querySelector<HTMLDetailsElement>('#diagnostics-panel')?.open;
    output.replaceChildren();
    fillEnteredBtn = undefined;

    if (permissionMessage) {
      permText.textContent = permissionMessage;
      permBanner.hidden = false;
      permBtn.hidden = !permissionCanRequest;
      permBtn.textContent = 'Grant access to this site';
    } else {
      permBanner.hidden = true;
    }

    if (phase === 'submitted') {
      footer.hidden = true;
      output.append(
        submissionReview({
          lastSubmissionOutcome,
          reviewAnswers,
          reviewSelected,
          reviewValues,
          reviewScopes,
          reviewDates,
          reviewConflicts,
          approveLearning,
          render,
          done: () => {
            clearSessionState('stopped');
            render();
          },
          skipLearning: () => {
            reviewAnswers = [];
            learning.clear();
            render();
          }
        })
      );
      return;
    }

    if (phase === 'unconfirmed') {
      footer.hidden = true;
      output.append(
        unconfirmedSubmission(
          rescanActiveTab,
          () => stopScan(),
          () => {
            reviewAnswers = newAnswersForReview();
            reviewSelected.clear();
            reviewAnswers.forEach((a) => reviewSelected.add(a.key));
            lastSubmissionOutcome = {
              status: 'unconfirmed',
              evidence: ['Candidate manually confirmed submission'],
              message: 'Submission confirmed by you on the website.'
            };
            void stopScan(true, 'submitted');
            render();
          }
        )
      );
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
      heading.textContent =
        phase === 'stopped' ? 'Stopped — ApplyPilot is inactive on this page.' : 'Ready to scan this page';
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

    const primary = primaryFrame(frameResults);
    const {
      generalIssues,
      completedRows,
      requiredNeeds,
      optionalNeeds,
      suggested,
      requiredSuggestions,
      manualWebsiteRows,
      requiredManual,
      partialCount,
      invalidCount,
      totalTrackable
    } = groupQuestions({
      allQuestions,
      allDetectedFields,
      allValidationIssues,
      allSensitiveMeta,
      phase,
      plan,
      validationErrors,
      aiSuggestions,
      aiRejected,
      filling
    });
    const overview = renderOverview({
      primary,
      phase,
      activeTabUrl,
      completed: completedRows.length,
      remaining: totalTrackable - completedRows.length,
      manual: manualWebsiteRows.length,
      invalidCount,
      partialCount,
      rescanActiveTab,
      stopScan
    });
    output.append(overview);
    const aiNote = document.createElement('p');
    aiNote.id = 'ai-page-status';
    aiNote.setAttribute('aria-live', 'polite');
    aiNote.textContent = aiStatusText();
    overview.append(aiNote);
    if (
      !aiFailure &&
      !batchPending &&
      settings.aiEnabled &&
      settings.pageAiConsent &&
      config?.unlocked &&
      pageAiAttempts.get(currentPage) &&
      !aiSuggestions.size &&
      eligibleAiQuestions().length
    ) {
      const retry = document.createElement('button');
      retry.textContent = 'Retry AI for this page';
      retry.onclick = () => void requestPageAi(true);
      output.append(retry);
    }
    // Completed fields — ALWAYS collapsed by default, compact 1-line rows
    if (completedRows.length > 0) {
      const det = document.createElement('details');
      det.id = 'completed-section';
      det.open = !!completedOpen;
      det.className = 'af-completed-details ui-collapse';
      const sum = document.createElement('summary');
      sum.textContent = `Completed fields (${completedRows.length})`;
      det.append(sum);
      const list = document.createElement('div');
      list.className = 'ui-done-list';
      for (const entry of completedRows) {
        list.append(
          renderCompletedRow(
            entry.q,
            entry.item,
            !!outcomes.get(entry.item.key)?.ok && !!outcomes.get(entry.item.key)?.byApplyPilot,
            copyText
          )
        );
      }
      det.append(list);
      overview.append(det);
    }

    const reviewEntries = aiSuggestions.size
      ? eligibleAiQuestions().filter(
          (e) => aiSuggestions.get(e.item.key)?.result.proposedAnswer && !aiRejected.has(e.item.key)
        )
      : [];
    if (batchPending || aiFailure || reviewEntries.length) {
      const page = currentPage;
      const persistReview = () => {
        void saveAiLedger(page).catch(() => onStatus('Could not save this review for reopening.'));
        queueSessionSnapshot();
      };
      output.append(
        suggestionReview({
          batchPending,
          aiFailure,
          reviewEntries,
          aiSuggestions,
          aiReviewDrafts,
          omitted,
          drafts,
          validationErrors,
          allDetectedFields,
          retry: () => void requestPageAi(true),
          onEdit: persistReview,
          reject: (key) => {
            aiRejected.add(key);
            aiReviewDrafts.delete(key);
            persistReview();
            render();
          },
          approve: async (entry, field, value, input) => {
            const key = entry.item.key;
            if (
              page !== currentPage ||
              !aiSuggestions.has(key) ||
              aiRejected.has(key) ||
              !eligibleAiQuestions().some((e) => e.item.key === key)
            )
              return;
            await fillSingleItem(entry.q, entry.item, field, value, input, entry.q.options, false);
            if (page !== currentPage || !outcomes.get(key)?.ok) return;
            aiApproved.add(key);
            persistReview();
          }
        })
      );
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

    if (
      lastActionNote &&
      (phase === 'validation-failed' ||
        generalIssues.length > 0 ||
        /could not|disabled|no step change|changed/i.test(lastActionNote))
    ) {
      const note = document.createElement('div');
      note.className =
        phase === 'validation-failed' || generalIssues.length ? 'ui-alert-banner' : 'review-warning';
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
      det.open = optionalQuestionsOpen ?? requiredNeeds.length === 0;
      det.addEventListener('toggle', () => {
        if (det.isConnected) optionalQuestionsOpen = det.open;
      });
      const sum = document.createElement('summary');
      sum.textContent = `Optional questions (${optionalNeeds.length})`;
      sum.addEventListener('click', () => {
        optionalQuestionsOpen = !det.open;
      });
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
      det.open = requiredManual > 0 || requiredNeeds.length === 0;
      const sum = document.createElement('summary');
      sum.textContent = `Complete on website (${manualWebsiteRows.length})`;
      det.append(sum);
      const list = document.createElement('div');
      list.className = 'ui-collapse-list';
      for (const m of manualWebsiteRows) {
        list.append(
          renderWebsiteOnlyRow(
            m.label,
            m.required ? `Required · ${m.note}` : m.note,
            m.fileDocId,
            m.fileName,
            m.copyVal,
            m.fileKey,
            m.fileFrameId
          )
        );
      }
      det.append(list);
      output.append(det);
    }

    // Developer diagnostics ONLY shown when Developer mode is enabled in Profile → Settings
    if (settings.developerMode) {
      const diagnostics = renderDiagnostics({
        frameResults,
        activeSessionId,
        pageId: pageId(),
        config,
        usage: aiUsage.get(currentPage),
        attempts: pageAiAttempts.get(currentPage) || 0,
        aiStatus: aiFailure || aiStatusText(),
        candidates: aiCandidates(),
        aiApproved,
        outcomes,
        activeRegionInfo,
        allActions,
        allValidationIssues,
        allQuestions,
        plan,
        allDetectedFields,
        allTextCandidates
      });
      if (diagnosticsOpen) diagnostics.setAttribute('open', '');
      output.append(diagnostics);
    }

    if (ctx.isExpandedView && overview.nextElementSibling) {
      const work = document.createElement('div');
      work.className = 'application-questions';
      while (overview.nextElementSibling) work.append(overview.nextElementSibling);
      output.append(work);
    }
    renderFooter(
      {
        footer,
        sessionActive,
        phase,
        pendingSubmitAction,
        submitLocked,
        executeAction,
        allActions,
        cancel: () => {
          pendingSubmitAction = undefined;
          phase = 'active';
          render();
        }
      },
      requiredNeeds.length + requiredManual + requiredSuggestions,
      optionalNeeds.length + suggested - requiredSuggestions,
      manualWebsiteRows.length,
      completedRows.length
    );

    restoreFocus();
  }

  async function approveLearning(replace = false, onlyKey?: string) {
    for (const a of [...reviewAnswers]) {
      if ((onlyKey && a.key !== onlyKey) || !reviewSelected.has(a.key)) continue;
      const value = (reviewValues.get(a.key) || a.value).trim();
      if (!value) continue;
      try {
        const field = {
          key: a.key,
          label: a.question,
          type: a.controlType,
          status: 'recognized',
          canonical: a.canonical,
          options: a.options
        } as DetectedField;
        const profileValue = savedState?.knowledge
          ? buildFillPlan([{ ...field, existingValue: false, currentValue: '' }], savedState.knowledge)[0]?.value
          : '';
        if (profileValue && profileValue.trim() !== value && !replace) {
          reviewConflicts.add(a.key);
          continue;
        }
        const saved = await remember(field, value, activeTabUrl || a.context.identity, replace, {
          app: a.context,
          scope: reviewScopes.get(a.key) || a.scope,
          expiresAt: reviewDates.get(a.key),
          origin: 'learned-approved'
        });
        if (!saved) {
          reviewConflicts.add(a.key);
          continue;
        }
        reviewAnswers = reviewAnswers.filter((x) => x.key !== a.key);
        reviewConflicts.delete(a.key);
      } catch (e) {
        onStatus(e instanceof Error ? e.message : String(e));
      }
    }
    if (!reviewAnswers.length) learning.clear();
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
        const field = allDetectedFields.find((f) => f.key === key);
        if (!field || field.status === 'ignored' || field.canonical === 'consent' || field.type === 'file')
          continue;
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
              outcomes.set(r.key, {
                value: m.val,
                ok: r.ok,
                reason: r.reason,
                byApplyPilot: true,
                verification: r.verification
              });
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
      onStatus(
        okCount > 0
          ? `Filled ${okCount} entered answer${okCount === 1 ? '' : 's'}.`
          : 'Could not fill entered answers automatically.'
      );
      render();
    } finally {
      filling = false;
      render();
      const hadPendingUpdates = pendingUpdates.size > 0;
      applyPendingUpdates();
      if (hadPendingUpdates) scheduleAutoFill();
      else if (phase === 'active') schedulePageAi();
    }
  }

  async function resolveTargetTab(): Promise<chrome.tabs.Tab | undefined> {
    if (ctx.targetTabId !== undefined) {
      try {
        const t = await chrome.tabs.get(ctx.targetTabId);
        if (t?.id !== undefined) return t;
      } catch {
        if (ctx.isExpandedView) return undefined;
        ctx.targetTabId = undefined;
      }
    }
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.id && (!active.url || /^https?:\/\//i.test(active.url))) {
      return active;
    }
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const webTabs = tabs
      .filter((t) => t.id !== undefined && (!t.url || /^https?:\/\//i.test(t.url)))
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
      config = await aiStatus().catch(() => undefined);
      const tab =
        opts?.isStepTransition && activeTabId !== undefined
          ? await chrome.tabs.get(activeTabId)
          : await resolveTargetTab();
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
      const generation = ++scanGeneration;
      if (!opts?.isStepTransition || !activeSessionId) {
        const meta = (await chrome.storage.session.get('applypilotSessionMeta')).applypilotSessionMeta as
          | import('../../features/application/application-session').SessionMeta
          | undefined;
        if (meta?.tabId === tab.id && meta.sessionId && meta.url === tab.url && !meta.suspended) {
          activeSessionId = meta.sessionId;
          for (const url of meta.visited || []) visitedUrls.add(url);
          if (meta.checkSubmission) opts = { ...opts, keepPhase: 'submitting' };
        } else activeSessionId = crypto.randomUUID();
      }
      reloadPendingUrl = '';
      currentPage = '';
      savedState = await load();
      answers = await approvedAnswers();

      let frameIds: number[] = [0];
      const deniedFrames: string[] = [];
      try {
        const frames = await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ['content.js']
        });
        frameIds = frames.map((f) => f.frameId);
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
            const ping = (await chrome.tabs.sendMessage(tab.id, { type: 'applypilot:ping' }, { frameId: 0 })) as
              | { ok?: boolean }
              | undefined;
            if (ping?.ok) {
              preloaded = true;
              frameIds = [0];
            }
          } catch {
            preloaded = false;
          }
          if (!preloaded) {
            permissionBlockedOrigin = originPattern(tab.url);
            const granted = permissionBlockedOrigin && (await hasAccess(permissionBlockedOrigin));
            permissionCanRequest = !!permissionBlockedOrigin && !granted;
            permissionMessage = granted
              ? 'Site access is granted. Reload the webpage to retry scanning.'
              : permissionCanRequest
                ? 'Grant access to this site to scan it, or use the ApplyPilot toolbar icon.'
                : 'Access to this tab has not been granted yet. Click the ApplyPilot toolbar icon on the application page.';
            clearSessionState('idle');
            render();
            return;
          }
        }
      }

      if (generation !== scanGeneration) return;
      frameResults.clear();
      pendingUpdates.clear();
      sessionActive = true;
      phase = opts?.keepPhase || 'active';

      await Promise.all(
        frameIds.map(async (fId) => {
          try {
            const resp = (await chrome.tabs.sendMessage(
              tab.id!,
              {
                type: 'applypilot:start-scan',
                sessionId: activeSessionId,
                frameId: fId,
                checkSubmission: opts?.keepPhase === 'submitting'
              },
              { frameId: fId }
            )) as { ok?: boolean; result?: UniversalExtractionResult } | undefined;
            if (generation === scanGeneration && resp?.ok && resp.result) {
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

      if (generation !== scanGeneration) return;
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

      const eligible = plan.filter((p) => p.autoFillEligible && p.status === 'ready');
      if (settings.autoFillEnabled && eligible.length > 0 && phase === 'active') {
        await runAutofill(true);
      } else if (phase === 'active') {
        onStatus(`Found ${allQuestions.length} field${allQuestions.length === 1 ? '' : 's'}.`);
      }
      if (phase === 'active') schedulePageAi();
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
      (frameIds.length ? frameIds : [0]).map(async (fId) => {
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
    else if (phase === 'active') schedulePageAi();
  }

  async function stopScan(silent = false, nextPhase: WorkflowPhase = 'stopped') {
    const tabId = activeTabId;
    const fIds = [...frameResults.keys()];
    if (activeSessionId && allQuestions.length) void saveAiLedger(aiPageKey()).catch(() => {});
    queueSessionSnapshot(
      nextPhase === 'submitted' ? 'submitted' : nextPhase === 'unconfirmed' ? 'unconfirmed' : 'stopped'
    );
    const recordedId = activeSessionId,
      recordedEvidence = [...lastSubmissionOutcome.evidence];
    if (recordedId) {
      const state =
        nextPhase === 'submitted' ? 'submitted' : nextPhase === 'unconfirmed' ? 'unconfirmed' : 'stopped';
      void markApplicationSession(recordedId, state, recordedEvidence).catch(() => {});
    }
    clearSessionState(nextPhase);
    if (tabId !== undefined) {
      void chrome.runtime.sendMessage({ type: 'applypilot:clear-step-nav', tabId }).catch(() => {});
      await Promise.all(
        (fIds.length ? fIds : [0]).map((fId) =>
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
    if (sessionActive) {
      await persistSessionMeta();
      await saveAiLedger(aiPageKey());
    }
  }

  async function runAutofill(automatic = false) {
    if (!sessionActive || activeTabId === undefined || isBusy() || (automatic && !settings.autoFillEnabled))
      return;
    if (phase === 'submitting' || phase === 'submitted' || phase === 'unconfirmed') return;
    const generation = scanGeneration;
    savedState = await load();
    answers = await approvedAnswers();
    rebuildPlan();
    if (generation !== scanGeneration || !sessionActive) return;
    const selected = plan.filter(
      (p) =>
        p.status === 'ready' &&
        p.autoFillEligible &&
        !drafts.has(p.key) &&
        (!automatic || !attempted.has(p.key + ':' + p.value))
    );
    if (!selected.length || isBusy()) {
      schedulePageAi();
      return;
    }
    filling = true;
    render();
    for (const p of selected) attempted.add(p.key + ':' + p.value);
    try {
      const byFrame = new Map<number, FillPayloadItem[]>();
      for (const item of selected) {
        const fId = fieldFrameMap.get(item.key) ?? 0;
        const list = byFrame.get(fId) || [];
        if (item.isFile && item.fileDocId) {
          const field = allDetectedFields.find((f) => f.key === item.key);
          const question = allQuestions.find((q) => q.controlKey === item.key);
          const choice =
            field &&
            (await findOriginal(
              savedState.documents,
              { ...field, instructions: field.label + ' ' + (question?.instructions || '') },
              getOriginal
            ).catch(() => undefined));
          if (!choice) {
            outcomes.set(item.key, {
              ok: false,
              byApplyPilot: true,
              value: item.value,
              missingOriginal: true,
              reason:
                'Original file unavailable or incompatible. Re-import it in Resumes or choose it on the website.'
            });
            continue;
          }
          const original = choice.file;
          item.fileDocId = choice.source.id;
          item.fileName = item.value = original.name;
          list.push({
            key: item.key,
            type: item.type,
            value: item.value,
            file: await resumePayload(original)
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
        if (generation !== scanGeneration || !sessionActive) return;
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
        if (generation !== scanGeneration || !sessionActive) return;
        if (!res?.ok || !Array.isArray(res.results)) {
          for (const file of payload.filter((p) => p.file))
            outcomes.set(file.key, {
              value: file.value,
              ok: false,
              byApplyPilot: true,
              reason: 'No reply from the page. Check the file picker and attach manually if necessary.'
            });
          continue;
        }
        for (const r of res.results) {
          const sent = selected.find((p) => p.key === r.key);
          if (sent) {
            outcomes.set(r.key, {
              value: sent.value,
              ok: r.ok,
              reason: r.reason,
              byApplyPilot: true,
              verification: r.verification
            });
            if (r.ok) {
              drafts.delete(r.key);
              count++;
            }
          }
        }
        if (res.result) {
          const filledKeys = new Set(res.results.filter((r) => r.ok).map((r) => r.key));
          if (filledKeys.size)
            learning.observe(
              res.result.questions.filter((q) => q.controlKey && filledKeys.has(q.controlKey)),
              application(),
              'extension'
            );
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
      filling = false;
      render();
      const hadPendingUpdates = pendingUpdates.size > 0;
      applyPendingUpdates();
      if (hadPendingUpdates || generation !== scanGeneration) scheduleAutoFill();
      else if (phase === 'active') schedulePageAi();
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (
      msg?.type === 'applypilot:website-step-nav' &&
      sessionActive &&
      msg.sessionId === activeSessionId &&
      sender.tab?.id === activeTabId
    ) {
      phase = 'navigating';
      lastStepSignature = stepSignature();
      clearNavTimer();
      navTimer = setTimeout(() => {
        navTimer = undefined;
        if (phase === 'navigating') {
          phase = 'active';
          void rescanActiveTab();
        }
      }, 2500);
    }
    if (
      msg?.type === 'applypilot:website-submit' &&
      sessionActive &&
      msg.sessionId === activeSessionId &&
      sender.tab?.id === activeTabId
    ) {
      phase = 'submitting';
      clearNavTimer();
      navTimer = setTimeout(() => {
        if (phase === 'submitting') {
          phase = 'unconfirmed';
          lastSubmissionOutcome = {
            status: 'unconfirmed',
            evidence: ['No explicit application confirmation was detected.']
          };
          render();
        }
      }, 4500);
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
    if (
      msg?.type === 'applypilot:session-navigated' &&
      msg.sessionId === activeSessionId &&
      sender.tab?.id === activeTabId
    ) {
      attempted.clear();
      activeTabUrl = msg.toUrl || activeTabUrl;
    }
    if (
      msg?.type === 'applypilot:step-navigation-complete' &&
      msg.tabId === activeTabId &&
      msg.sessionId === activeSessionId &&
      sessionActive
    ) {
      clearNavTimer();
      reloadPendingUrl = '';
      activeTabUrl = msg.url || activeTabUrl;
      attempted.clear();
      outcomes.clear();
      drafts.clear();
      validationErrors.clear();
      if (msg.isFinalSubmission) {
        void startScan({ keepPhase: 'submitting', isStepTransition: true }).then(async () => {
          const outcome = [...frameResults.values()]
            .map((r) => r.submissionOutcome)
            .find((o) => o?.status === 'verified');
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
    if (id !== activeTabId || !sessionActive) return;
    if (change.url && !change.status && urlOrigin(change.url) === urlOrigin(activeTabUrl)) {
      activeTabUrl = change.url;
      // pushState and replaceState need not produce a DOM mutation or popstate.
      void rescanActiveTab();
    }
    if (change.status === 'loading' && phase !== 'navigating' && phase !== 'submitting') {
      reloadPendingUrl = activeTabUrl;
      phase = 'navigating';
      onStatus('Checking the reloaded page…');
    }
    if (change.status === 'complete' && reloadPendingUrl) {
      const prior = reloadPendingUrl;
      reloadPendingUrl = '';
      if (tab.url === prior || (tab.url && visitedUrls.has(tab.url) && urlOrigin(tab.url) === urlOrigin(prior)))
        void startScan({ keepPhase: 'active', isStepTransition: true });
      else
        setTimeout(() => {
          if (phase === 'navigating' && activeTabUrl === prior) {
            void stopScan(true, 'stopped');
            onStatus('New page loaded — click Scan again to continue.');
          }
        }, 500);
    }
  });
  chrome.tabs.onRemoved.addListener((id) => {
    if (id === activeTabId && sessionActive) {
      clearSessionState('idle');
      activeTabId = undefined;
      render();
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (!ctx.isExpandedView && area === 'session' && changes.applypilotActivation) {
      const target = changes.applypilotActivation.newValue as { tabId: number } | undefined;
      if (target?.tabId !== undefined && target.tabId !== activeTabId) {
        ctx.targetTabId = target.tabId;
        void startScan();
      }
    }
    if (area === 'session' && changes.applypilotAiSession) {
      aiSuggestions.clear();
      clearAiCache();
      void refreshConfig();
    }
    if (area !== 'local') return;
    if (changes.applypilotSettings) {
      void loadSettings()
        .then((s) => {
          settings = s;
          if (!s.aiEnabled || !s.pageAiConsent) {
            aiSuggestions.clear();
            clearAiCache();
          }
          void refreshConfig();
        })
        .catch(() => onStatus('Could not refresh settings. Reopen ApplyPilot.'));
    }
    if (changes.applypilotAiVault) {
      aiSuggestions.clear();
      clearAiCache();
      void refreshConfig();
    }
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

  chrome.permissions.onAdded.addListener(async () => {
    const origin = permissionBlockedOrigin;
    if (origin && (await hasAccess(origin)) && permissionBlockedOrigin === origin) {
      permissionCanRequest = false;
      permissionMessage = 'Site access granted. Start a new scan to continue.';
      render();
    }
  });
  chrome.permissions.onRemoved.addListener(async (removed) => {
    const origin = originPattern(activeTabUrl);
    if (!origin || !removed.origins?.length) return;
    const relevant = removed.origins.some(
      (rule) => rule === origin || rule === '<all_urls>' || rule === origin.split('://')[0] + '://*/*'
    );
    if (!relevant || (await hasAccess(origin)) || origin !== originPattern(activeTabUrl)) return;
    if (sessionActive) await stopScan(true);
    permissionBlockedOrigin = origin;
    permissionCanRequest = true;
    ctx.onSiteAccessChanged();
    permissionMessage = 'Site access was revoked. Use the toolbar or grant access to resume.';
    render();
  });
  if (ctx.autoActivate) {
    void startScan();
  } else {
    render();
  }

  return {
    scan: () => startScan(),
    stop: () => stopScan(),
    prepareForDataDeletion: async () => {
      await stopScan(true);
      if (sessionSnapshotTimer) {
        clearTimeout(sessionSnapshotTimer);
        sessionSnapshotTimer = undefined;
      }
      await aiLedgerWrite;
      await waitForApplicationSessionWrites();
      await chrome.storage.session?.remove(['applypilotAiPageLedger', 'applypilotSessionMeta']);
    },
    suspendForCollapse,
    getTargetTabId: () => activeTabId,
    getSiteAccess: () => ({
      tabId: activeTabId,
      blocked: permissionBlockedOrigin,
      active: sessionActive,
      origin: originPattern(activeTabUrl)
    }),
    isActive: () => sessionActive,
    refresh: () => {
      rebuildPlan();
      render();
    }
  };
}
