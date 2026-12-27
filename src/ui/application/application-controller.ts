import { canAutomaticallyFill } from '../../ai/automatic-fill';
import { recordUsage } from '../../storage/provider-usage';
import { suppliedFact } from '../../features/application/question-dependencies';
import { needsResumeContext } from '../../ai/answer-context';
import {
  prepareAiFirstPagePlan,
  validateAiFirstResult,
  type AiFirstPagePlan
} from '../../ai/ai-first';
import {
  aiCacheKey,
  clearAiCache,
  prepareAiRequest,
  requestAiBatch,
  validateAiResult,
  type AiRequest,
  type AiResult
} from '../../ai/answer-assistance';
import { aiStatus, type AiStatus } from '../../ai/client';
import { redactSecrets } from '../../ai/security';
import { modelContextBudget } from '../../ai/types';
import { getResumeIntelligence, type ResumeIntelligenceRecord } from '../../ai/resume-interpretation';
import {
  LearningValidationError,
  findAnswers,
  scopes,
  type ApplicationContext
} from '../../core/answers/answer-memory';
import { answersEquivalent } from '../../core/answers/candidate-identity';
import {
  buildFillPlan,
  type FillPayloadItem,
  type FillPlanItem,
  type FillResultItem,
  type UploadStage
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
  listHistory,
  listSessions,
  markApplicationSession,
  recordHistory,
  saveApplicationSession,
  waitForApplicationSessionWrites,
  type ApplicationSessionRecord,
  type SessionMeta
} from '../../features/application/application-session';
import { LearningSession, type LearnedAnswer } from '../../features/application/learning-session';
import { hasAccess, originPattern, requestAccess } from '../../features/permissions/browser-access';
import type { Knowledge } from '../../features/profile/candidate-knowledge';
import type { Source } from '../../features/profile/candidate-model';
import { compatibleResumes, findOriginal, resumePayload } from '../../features/resume/resume-selection';
import { approvedAnswers, remember } from '../../storage/answer-repository';
import { load } from '../../storage/candidate-repository';
import { download, getOriginal } from '../../storage/original-files';
import { clearTabSession, completedKey, completedPage, readTabSession, saveTabSession } from '../../storage/tab-session';
import { readAiLedger, writeAiLedger, type PageReview } from '../../storage/page-review';
import { loadSettings, type ApplyZenSettings } from '../../storage/settings-repository';
import { preserveFieldFocus } from '../elements';
import { renderCompletedRow } from './answer-controls';
import { renderFooter, renderOverview, sanitizeLocation, type WorkflowPhase } from './application-navigation';
import { renderDiagnostics } from './diagnostics';
import { buildPagePlan, type FillOutcome } from './page-plan';
import { questionEditor } from './question-editor';
import { groupQuestions, type ResumeUploadRow } from './question-groups';
import {
  failedSubmission,
  submissionReview,
  unconfirmedSubmission,
  type SubmissionMetadata
} from './submission-review';
import { suggestionReview } from './suggestion-review';

export interface ScannerStateSnapshot {
  sessionActive: boolean;
  phase: WorkflowPhase;
  title: string;
  company: string;
  completed: number;
  remaining: number;
  tabId?: number;
}

export interface ScannerContext {
  getKnowledge: () => Knowledge;
  getLatestDocument: () => Source | undefined;
  getDocumentsCount?: () => number;
  getPendingImportsCount?: () => number;
  targetTabId?: number;
  autoActivate?: boolean;
  onSiteAccessChanged: () => void;
  onOpenHistory?: () => void;
  onNavigate?: (screen: string) => void;
  onStateChange?: (snapshot: ScannerStateSnapshot) => void;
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
  const instanceId = crypto.randomUUID();
  const drafts = new Map<string, string>();
  const validationErrors = new Map<string, string>();
  const outcomes = new Map<string, FillOutcome>();
  const resumeOverrides = new Map<string, string>();
  const panelWindow = chrome.windows
    .getCurrent()
    .then((w) => w.id)
    .catch(() => undefined);
  let resumeChoice: SessionMeta['resumeChoice'];
  const attempted = new Set<string>();
  const activeFills = new Set<string>();
  const recordedSubmissions = new Set<string>();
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

  let settings: ApplyZenSettings = {
    autoFillEnabled: true,
    autoFillAiAnswers: true,
    developerMode: false,
    aiEnabled: false,
    aiFirst: true
  };
  const aiSuggestions = new Map<string, { request: AiRequest; result: AiResult; session: string }>();
  const aiFilledMeta = new Map<string, { request: AiRequest; result: AiResult; originalAnswer: string }>();
  const aiReviewDrafts = new Map<string, string>();
  const aiRejected = new Set<string>();
  const autoWritten = new Set<string>();
  const userEditedKeys = new Set<string>();
  const aiApproved = new Set<string>();
  const pageAiAttempts = new Map<string, number>();
  const bootstrappedResumeHashes = new Map<string, string>();
  let activeResumeIntel: ResumeIntelligenceRecord | undefined;
  let resumeIntelWarning = '';
  let lastRagSummary: AiFirstPagePlan['ragSummary'] | undefined;
  let savedSessionsCache: ApplicationSessionRecord[] = [];
  let batchPending = false;
  let websiteContext: SessionMeta['websiteContext'];
  const requestedRows = new Map<string, string>();
  let config: AiStatus | undefined;
  let aiStage = '';
  const aiUsage = new Map<string, { inputTokens: number; outputTokens: number; latencyMs: number }>();
  function isAiFirstActive() {
    return !!(
      settings.aiEnabled &&
      settings.pageAiConsent &&
      settings.aiFirst !== false &&
      config?.configured &&
      config.unlocked
    );
  }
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
  const recordAiMetric =
    import.meta.env.MODE === 'diagnostics'
      ? async (
          patch: {
            calls?: number;
            inputTokens?: number;
            outputTokens?: number;
            latencyMs?: number;
            cacheHits?: number;
            failedRequests?: number;
          },
          identity: string
        ) => {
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
      : undefined;
  let submissionAttempted = false;
  let phase: WorkflowPhase = 'idle';
  let sessionActive = false;
  let savingLearning = false;
  let learningError = '';
  let activeSessionId = '';
  let activeTabId: number | undefined = ctx.targetTabId;
  let activeTabUrl = '';
  let reloadPendingUrl = '';
  const visitedUrls = new Set<string>();
  let currentPage = '';
  let scanGeneration = 0;
  let navigationGeneration = 0;
  let rescanInFlight = false;
  let rescanQueued = false;
  let lastTransitionKey = '';
  let lastTransitionAt = 0;
  let knownJobTitle = '';
  let knownCompany = '';
  let knownJob: { identity: string; description: string } | undefined;
  let submittedMeta: SubmissionMetadata | undefined;
  let recentDashboardSessions: ApplicationSessionRecord[] = [];
  let dashboardHistoryCount = 0;
  let dashboardLoaded = false;
  let dashboardLoading = false;
  let filling = false;
  let lastActionNote = '';
  let navTimer: ReturnType<typeof setTimeout> | undefined;
  let permissionBlockedOrigin: string | undefined;
  let permissionCanRequest = false;
  let permissionMessage = '';

  function cancelPendingAi() {
    if (aiPageTimer) {
      clearTimeout(aiPageTimer);
      aiPageTimer = undefined;
    }
    aiStage = '';
  }

  function uploadStageLabel(stage?: UploadStage): string | undefined {
    switch (stage) {
      case 'upload-completed':
        return 'Upload completed (website confirmed attachment)';
      case 'accepted-by-website':
        return 'File accepted by input control (review upload status before submitting)';
      case 'attached-to-page':
        return 'Attached to page — awaiting website confirmation';
      case 'selected-local':
        return 'Selected locally — ready to attach';
      case 'uploading':
        return 'Uploading…';
      case 'manual-required':
        return 'Manual upload required on website';
      default:
        return undefined;
    }
  }

  function emitState(completed = 0, remaining = 0) {
    if (!ctx.onStateChange) return;
    const primary = primaryFrame(frameResults);
    const title =
      submittedMeta?.title ||
      primary?.optionalContext?.jobTitle ||
      primary?.title ||
      (activeTabUrl ? sanitizeLocation(activeTabUrl) : 'ApplyZen');
    const company = submittedMeta?.company || primary?.optionalContext?.company || '';
    ctx.onStateChange({
      sessionActive,
      phase,
      title,
      company,
      completed,
      remaining,
      tabId: activeTabId
    });
  }

  function loadDashboardSummary() {
    if (dashboardLoading) return;
    dashboardLoading = true;
    void Promise.all([listSessions(), listHistory()])
      .then(([sessions, history]) => {
        recentDashboardSessions = sessions.slice(0, 3);
        dashboardHistoryCount = history.length;
        dashboardLoaded = true;
        if (
          !sessionActive &&
          phase !== 'submitted' &&
          phase !== 'unconfirmed' &&
          phase !== 'submission-failed'
        ) {
          render();
        }
      })
      .catch(() => {})
      .finally(() => {
        dashboardLoading = false;
      });
  }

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
    .catch(() => onStatus('Unable to read settings. Reopen ApplyZen.'));

  function isBusy() {
    return filling || activeFills.size > 0;
  }

  function stepSignature(): string {
    return JSON.stringify(
      allQuestions.map((q) => [
        q.normalizedText,
        q.questionType,
        q.options,
        q.limits,
        q.instructions,
        q.required
      ])
    );
  }

  function aiPageKey() {
    const primary = primaryFrame(frameResults);
    return JSON.stringify([
      activeSessionId,
      selectedResume()?.hash,
      primary?.optionalContext?.jobTitle,
      primary?.optionalContext?.company,
      stepSignature()
    ]);
  }
  function syncPage() {
    const key = aiPageKey();
    if (currentPage === key) return;
    currentPage = key;
    aiSuggestions.clear();
    aiFilledMeta.clear();
    autoWritten.clear();
    aiReviewDrafts.clear();
    aiRejected.clear();
    aiApproved.clear();
    aiFailure = '';
    if (allQuestions.length) void restoreAiPage();
  }

  function queueSessionSnapshot(state: ApplicationSessionRecord['submissionState'] = 'active', immediate = false) {
    if (!activeSessionId || !allQuestions.length || phase === 'submitted' ||
        (state === 'active' && (phase === 'submitting' || phase === 'unconfirmed' || phase === 'submission-failed'))) return;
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
              aiApproved: item ? aiApproved.has(item.key) && !autoWritten.has(item.key) : undefined,
              aiRejected: item ? aiRejected.has(item.key) : undefined,
              userEditedAnswer: learning.websiteAnswer(q, app) ?? (item ? aiReviewDrafts.get(item.key) || drafts.get(item.key) : undefined),
              filledValue: learning.websiteAnswer(q, app) ?? (outcome?.ok ? outcome.value : undefined),
              fillAccepted: outcome?.ok,
              validationFailure:
                (item && validationErrors.get(item.key)) ||
                outcome?.reason ||
                (suggestion && 'validationError' in suggestion.result
                  ? suggestion.result.validationError
                  : undefined)
            };
          })
        }
      ],
      submissionState: state,
      submissionEvidence: lastSubmissionOutcome.evidence.length ? lastSubmissionOutcome.evidence : undefined
    };
    if (sessionSnapshotTimer) clearTimeout(sessionSnapshotTimer);
    if (immediate || lastSnapshotPage !== pageId) {
      lastSnapshotPage = pageId;
      void saveApplicationSession(snapshot).catch(() => {});
      if (immediate) return;
    }
    sessionSnapshotTimer = setTimeout(() => {
      sessionSnapshotTimer = undefined;
      void saveApplicationSession(snapshot).catch(() => {});
    }, 300);
  }

  function saveAiLedger(key: string) {
    if (!key || !allQuestions.length) return Promise.resolve();
    const record: PageReview = {
      attempts: pageAiAttempts.get(key) || 0,
      requestedRows: [...requestedRows].filter(([k]) => allQuestions.some(q => q.controlKey === k)),
      fields: allQuestions.map((q) => q.controlKey || ''),
      revision: config?.revision,
      bootstrappedResumeHash: bootstrappedResumeHashes.get(key),
      ...(import.meta.env.MODE === 'diagnostics' ? { usage: aiUsage.get(key) } : {}),
      suggestions: [...aiSuggestions].map(([fieldKey, s]) => ({ key: fieldKey, ...s })),
      failure: aiFailure,
      drafts: [...drafts],
      reviewDrafts: [...aiReviewDrafts],
      rejected: [...aiRejected],
      approved: [...aiApproved],
      automatic: [...autoWritten],
      updatedAt: Date.now(),
      senderId: instanceId
    };
    const work = aiLedgerWrite.then(() => writeAiLedger(key, record));
    aiLedgerWrite = work.then(
      () => {},
      () => {}
    );
    return work;
  }
  async function restoreAiPage(syncFromRemote = false) {
    const key = aiPageKey();
    if (!key || !allQuestions.length) return;
    await aiLedgerWrite;
    const record = (await readAiLedger())[key];
    if (!record || key !== aiPageKey() || !sessionActive) return;
    const focusedLabel =
      document.activeElement && output.contains(document.activeElement)
        ? document.activeElement.getAttribute('aria-label') || ''
        : '';
    pageAiAttempts.set(key, Math.max(pageAiAttempts.get(key) || 0, record.attempts || 0));
    if (import.meta.env.MODE === 'diagnostics' && record.usage) aiUsage.set(key, record.usage);
    const remap = (k: string) => {
      const idx = record.fields.indexOf(k);
      return idx >= 0 ? allQuestions[idx]?.controlKey || k : k;
    };
    if (record.revision === config?.revision)
      for (const [k, fingerprint] of record.requestedRows || [])
        if (!requestedRows.has(remap(k))) requestedRows.set(remap(k), fingerprint);
    for (const [k, v] of record.drafts) {
      const targetKey = remap(k);
      if (syncFromRemote) {
        const q = allQuestions.find((item) => item.controlKey === targetKey);
        if (focusedLabel && q && q.originalText === focusedLabel) continue;
        drafts.set(targetKey, v);
      } else if (!drafts.has(targetKey)) {
        drafts.set(targetKey, v);
      }
    }
    if (!settings.aiEnabled || !settings.pageAiConsent || record.revision !== config?.revision) {
      render();
      return;
    }
    aiFailure = record.failure;
    if (record.bootstrappedResumeHash) bootstrappedResumeHashes.set(key, record.bootstrappedResumeHash);
    const activeResume = selectedResume();
    const stripResumeEvidence = (req: AiRequest): AiRequest => ({
      ...req,
      evidence: req.evidence.filter((e) => !/^(?:resume-intel|resume-excerpt):/.test(e.id))
    });
    const allowBootstrappedMatch =
      !!record.bootstrappedResumeHash && record.bootstrappedResumeHash === activeResume?.hash;
    const eligible = eligibleAiQuestions();
    const original = allowBootstrappedMatch ? eligibleAiQuestions(false) : [];
    for (const s of record.suggestions) {
      const targetKey = remap(s.key);
      const match = eligible.find((e) => e.item.key === targetKey);
      if (
        match &&
        (aiCacheKey(s.request) === aiCacheKey(match.request) ||
          original.some(
            (e) =>
              e.item.key === targetKey && aiCacheKey(stripResumeEvidence(s.request)) === aiCacheKey(e.request)
          ))
      ) {
        // The session ledger can outlive an extension update. Apply the current
        // answer contract before restoring a previously generated suggestion.
        try {
          const result =
            'validationError' in s.result
              ? s.result
              : isAiFirstActive()
                ? validateAiFirstResult(
                    s.result,
                    s.request,
                    [],
                    undefined,
                    primaryFrame(frameResults)?.optionalContext?.jobTitle
                  )
                : validateAiResult(s.result, s.request);
          aiSuggestions.set(match.item.key, { ...s, result });
        } catch {
          continue;
        }
      }
    }
    for (const [k, v] of record.reviewDrafts) {
      const targetKey = remap(k);
      if (aiSuggestions.has(targetKey) && (syncFromRemote || !aiReviewDrafts.has(targetKey))) {
        aiReviewDrafts.set(targetKey, v);
      }
    }
    if (syncFromRemote) {
      aiRejected.clear();
      aiApproved.clear();
    }
    for (const k of record.rejected) aiRejected.add(remap(k));
    for (const k of record.approved) {
      const mapped = remap(k);
      aiApproved.add(mapped);
      if (record.automatic?.includes(k)) autoWritten.add(mapped);
      const q = allQuestions.find((item) => item.controlKey === mapped);
      // Only restore filled metadata when the control still holds a value on the page.
      if (!q?.currentValue?.trim()) continue;
      let s = aiSuggestions.get(mapped);
      if (!s) {
        const saved = record.suggestions.find((x) => remap(x.key) === mapped);
        if (saved && !('validationError' in saved.result) && saved.result.proposedAnswer) {
          try {
            const result = isAiFirstActive()
              ? validateAiFirstResult(
                  saved.result,
                  saved.request,
                  [],
                  undefined,
                  primaryFrame(frameResults)?.optionalContext?.jobTitle
                )
              : validateAiResult(saved.result, saved.request);
            s = { request: saved.request, result, session: saved.session };
            aiSuggestions.set(mapped, s);
          } catch {
            continue;
          }
        }
      }
      if (s && !('validationError' in s.result) && s.result.proposedAnswer) {
        learning.recordGeneratedAnswer(q.originalText, s.result.proposedAnswer, s.result.supportingEvidenceIds, mapped);
        aiFilledMeta.set(mapped, {
          request: s.request,
          result: s.result,
          originalAnswer: s.result.proposedAnswer
        });
      }
    }
    render();
  }

  function selectedResume(): Source | undefined {
    const docs = savedState?.documents.filter(d => !d.pendingReview);
    if (!docs?.length) return undefined;
    const primary = primaryFrame(frameResults);
    if (resumeChoice && resumeChoice.identity === primary?.application?.identity) {
      const selected = docs.find((d) => d.id === resumeChoice?.id);
      if (selected) return selected;
    }
    for (const docId of resumeOverrides.values()) {
      const hit = docs.find((d) => d.id === docId);
      if (hit) return hit;
    }
    const context = {
      jobTitle: primary?.optionalContext?.jobTitle,
      jobDescription: primary?.optionalContext?.descriptionPreview
    };
    if (docs.length > 1 && (context.jobTitle || context.jobDescription)) {
      const ranked = compatibleResumes(docs, {}, context);
      if (ranked[0]) return ranked[0];
    }
    return docs.at(-1);
  }
  async function refreshResumeIntel() {
    const resume = selectedResume();
    if (!resume?.hash) {
      activeResumeIntel = undefined;
      return undefined;
    }
    activeResumeIntel = await getResumeIntelligence(
      resume.hash,
      resume.normalizedText || resume.text || ''
    ).catch(() => undefined);
    return activeResumeIntel;
  }
  function aiCandidates(includeIntel = true, targetKey?: string) {
    if (!savedState || !sessionActive || [...frameResults.values()].some(r => r.optionalContext?.prohibitsAi)) return [];
    const app = application(),
      primary = primaryFrame(frameResults),
      description = primary?.optionalContext?.descriptionPreview || (knownJob?.identity === app.identity ? knownJob.description : '');
    const activeResume = selectedResume();
    if (isAiFirstActive()) {
      const firstPlan = prepareAiFirstPagePlan(allQuestions, plan, savedState, app, answers, {
        jobDescription: description,
        targetKey,
        websiteFacts: websiteContext?.identity === app.identity ? websiteContext.facts : undefined,
        resumeSource: activeResume,
        resumeIntelligence:
          includeIntel && activeResume && activeResumeIntel?.hash === activeResume.hash
            ? activeResumeIntel
            : undefined,
        applicationSessions: savedSessionsCache,
        primaryFrameId: primary?.diagnostics.frameId,
        drafts
      });
      if (!targetKey && import.meta.env.MODE === 'diagnostics') lastRagSummary = firstPlan.ragSummary;
      return firstPlan.candidates.map((c) => {
        if (c.request) {
          c.request.applicationIdentity = activeSessionId;
          c.request.applicationSession = pageId();
        }
        return c;
      });
    }
    const page = pageId();
    const resumeContext = activeResume
      ? {
          source: activeResume,
          intelligence:
            includeIntel && activeResumeIntel?.hash === activeResume.hash ? activeResumeIntel : undefined
        }
      : undefined;
    return allQuestions.map((q, index) => {
      if (targetKey && q.controlKey !== targetKey) return { q, reason: 'Outside target' };
      const item = plan.find((p) => p.key === q.controlKey);
      if (!item || q.frameId !== primary?.diagnostics.frameId)
        return { q, item, reason: 'Outside the active form' };
      if (drafts.has(item.key)) return { q, item, reason: 'Candidate draft' };
      const { request, reason, localOnly, verifiedIds } = prepareAiRequest(
        q,
        item,
        savedState!,
        app,
        answers,
        description,
        resumeContext
      );
      if (localOnly) return { q, item, reason };
      if (request) {
        request.applicationIdentity = activeSessionId;
        request.applicationSession = page;
        request.question.id = 'q' + (index + 1);
      }
      return { q, item, request, reason, verifiedIds };
    });
  }
  function eligibleAiQuestions(includeIntel = true, candidates = aiCandidates(includeIntel)) {
    return candidates.filter(
      (e): e is typeof e & { item: FillPlanItem; request: AiRequest } =>
        !!e.request
    );
  }
  function aiStatusText(eligible: ReturnType<typeof eligibleAiQuestions>) {
    if (filling) return 'Filling verified fields…';
    if (!settings.aiEnabled) return 'AI disabled · Add your own API key in Settings';
    if (!config) return 'Checking AI configuration…';
    if (!config.configured) return 'Provider not configured · Add your own API key in Settings';
    if (!config.unlocked) return 'Previously saved key needs one-time unlock in Settings';
    if (!settings.pageAiConsent) return 'Consent required · Allow sending questions & evidence in Settings';
    if (aiStage) return aiStage;
    if (aiFailure) return 'Provider request failed';
    if (!eligible.length && !aiFilledMeta.size) return 'No eligible answerable questions';
    if (aiSuggestions.size || aiFilledMeta.size) {
      if (
        eligible.some(
          (e) =>
            aiSuggestions.get(e.item.key)?.result.proposedAnswer &&
            !aiRejected.has(e.item.key) &&
            !aiApproved.has(e.item.key)
        )
      )
        return 'Suggestions ready';
      if (aiFilledMeta.size > 0)
        return `Auto-filled ${aiFilledMeta.size} answer${aiFilledMeta.size === 1 ? '' : 's'} · Edit on the website`;
      return [...aiSuggestions.values()].some((s) => 'validationError' in s.result)
        ? 'Needs your input · Add your own answers'
        : 'Needs your input · Add your own answers';
    }
    return pageAiAttempts.get(currentPage)
      ? 'Page already requested · No current suggestions'
      : 'Analyzing questions…';
  }
  async function requestPageAi(retry = false, regenerateKey?: string) {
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
    const navGen = navigationGeneration;
    const rowKey = (e: { item: FillPlanItem; request: AiRequest }) => config?.revision + ':' + aiCacheKey(e.request);
    const needsRequest = (e: { item: FillPlanItem; request: AiRequest }) => {
      if (regenerateKey) return regenerateKey === e.item.key;
      const old = aiSuggestions.get(e.item.key);
      if (aiApproved.has(e.item.key) || userEditedKeys.has(e.item.key)) return false;
      // A rejection belongs to the reviewed evidence. An updated role or uncovered
      // preference may make the same website question answerable on a later pass.
      const previous = requestedRows.get(e.item.key);
      if (aiRejected.has(e.item.key) && (!previous || previous === rowKey(e))) return false;
      if (old && aiCacheKey(old.request) === aiCacheKey(e.request) && old.result.proposedAnswer) return false;
      return retry || requestedRows.get(e.item.key) !== rowKey(e);
    };
    if (!eligibleAiQuestions().some(needsRequest)) return;
    await navigator.locks.request('applypilot-' + pageId(), async () => {
      if (navGen !== navigationGeneration || pageKey !== currentPage || batchPending || isBusy()) return;
      config = await aiStatus().catch(() => undefined);
      if (navGen !== navigationGeneration || !config?.configured || !config.unlocked) {
        render();
        return;
      }
      await refreshResumeIntel();
      savedSessionsCache = await listSessions().catch(() => []);
      await restoreAiPage();
      const attempts = pageAiAttempts.get(pageKey) || 0;
      if (
        navGen !== navigationGeneration ||
        pageKey !== currentPage ||
        isBusy() ||
        phase !== 'active' ||
        !settings.pageAiConsent ||
        !settings.aiEnabled
      )
        return;
      aiStage = 'Retrieving candidate knowledge…';
      render();
      const retrievalStarted = performance.now();
      const eligible = eligibleAiQuestions().filter(needsRequest);
      if (eligible.length) void recordUsage(activeSessionId, {
        retrievalMs: performance.now() - retrievalStarted, retrievals: 1, manualRetries: retry ? 1 : 0
      });
      if (!eligible.length) {
        aiStage = '';
        render();
        return;
      }
      const activeResume = selectedResume();
      const rawResumeText = activeResume?.normalizedText || activeResume?.text || '';
      const resumeBootstrap =
        activeResume &&
        activeResume.hash &&
        !activeResume.interpretationFailed &&
        rawResumeText.trim() &&
        activeResumeIntel?.hash !== activeResume.hash &&
        eligible.some((entry) => !entry.request.question.general && (needsResumeContext(entry.request) || entry.request.evidence.length === 0))
          ? { sourceId: activeResume.id, hash: activeResume.hash, text: rawResumeText }
          : undefined;
      for (const e of eligible) {
        aiRejected.delete(e.item.key);
        requestedRows.set(e.item.key, rowKey(e));
      }
      pageAiAttempts.set(pageKey, attempts + 1);
      // A user can leave the step before the provider returns or the snapshot debounce fires.
      queueSessionSnapshot('active', true);
      batchPending = true;
      aiFailure = '';
      resumeIntelWarning = '';
      aiStage = 'Generating answers…';
      render();
      const identity = application().identity;
      try {
        await saveAiLedger(pageKey);
        if (navGen !== navigationGeneration || pageKey !== currentPage) return;
        const aiFirst = isAiFirstActive();
        const response = await requestAiBatch(
          eligible.map((e) => e.request),
          (stage) => {
            if (navGen !== navigationGeneration || pageKey !== currentPage) return;
            aiStage = stage;
            render();
          },
          retry,
          resumeBootstrap,
          {
            aiFirst,
            siteScope: JSON.stringify([activeTabId, identity, eligible.map(e => [e.q.documentId, e.q.controlKey])]),
            regenerate: !!regenerateKey,
            appRole: primaryFrame(frameResults)?.optionalContext?.jobTitle,
            budget: modelContextBudget(config.provider, config.model)
          }
        );
        if (response.partialFailure) aiFailure = redactSecrets(response.partialFailure);
        if (response.resumeIntelligenceSaved && activeResume) {
          bootstrappedResumeHashes.set(pageKey, activeResume.hash);
          await refreshResumeIntel();
        }
        if (response.resumeIntelligenceWarning) resumeIntelWarning = response.resumeIntelligenceWarning;
        if (recordAiMetric) {
          aiUsage.set(pageKey, response.usage);
          await recordAiMetric(
            { calls: response.calls, ...response.usage, cacheHits: response.cacheHits },
            identity
          ).catch(() => {});
        }
        if (
          navGen !== navigationGeneration ||
          pageKey !== currentPage ||
          !sessionActive ||
          !settings.pageAiConsent ||
          !settings.aiEnabled
        )
          return;
        // Recheck the inputs as sent. First-use extraction can change ranking,
        // summaries and the five-entry cutoff before the same response is rendered.
        const latest = eligibleAiQuestions(!resumeBootstrap);
        const hydrated = resumeBootstrap ? eligibleAiQuestions() : latest;
        for (const [index, e] of eligible.entries()) {
          const match = latest.find((v) => v.request.question.id === e.request.question.id);
          if (match && aiCacheKey(match.request) === aiCacheKey(e.request)) {
            const extra = response.supplementalEvidence?.[e.request.question.id] || [];
            const existingIds = new Set(e.request.evidence.map((ev) => ev.id));
            const enrichedRequest = extra.length
              ? {
                  ...e.request,
                  evidence: [...e.request.evidence, ...extra.filter((ev) => !existingIds.has(ev.id))]
                }
              : e.request;
            const res = response.results[index];
            // A bootstrap may add ranked excerpts to these inputs. Remember that exact context.
            const current = hydrated.find(v => v.item.key === match.item.key);
            if (current) requestedRows.set(match.item.key, rowKey(current));
            aiSuggestions.set(match.item.key, {
              request: enrichedRequest,
              result: res,
              session: application().session
            });

          }
        }
        for (const e of eligible) {
          if (pageKey !== currentPage || navGen !== navigationGeneration || !sessionActive || phase !== 'active' ||
              !settings.autoFillEnabled || settings.autoFillAiAnswers === false || !settings.pageAiConsent || !settings.aiEnabled) break;
          const key = e.item.key;
          const live = aiCandidates(true, key).find(c => c.item?.key === key);
          const suggestion = aiSuggestions.get(key);
          if (!live?.request || !suggestion || 'validationError' in suggestion.result || !live.item || aiRejected.has(key) || aiApproved.has(key) ||
              userEditedKeys.has(key) || aiReviewDrafts.has(key) || activeFills.has(key) ||
              aiCacheKey(live.request) !== aiCacheKey(suggestion.request)) continue;
          const ids = live.verifiedIds;
          if (!canAutomaticallyFill(live.q, live.item, live.request, suggestion.result, ids || [])) continue;
          const value = suggestion.result.proposedAnswer;
          const reply = await generatedChange(live.q, value, false);
          if (pageKey !== currentPage || navGen !== navigationGeneration || !sessionActive) break;
          if (reply?.ok && reply.result?.questions.some((q: UniversalQuestion) => q.controlKey === key && q.currentValue === value)) {
            learning.recordGeneratedAnswer(live.q.originalText, value, suggestion.result.supportingEvidenceIds, key);
            learning.observe(reply.result.questions.filter((q: UniversalQuestion) => q.controlKey === key), application(), 'extension');
            outcomes.set(key, { value, ok: true, byApplyZen: true, verification: reply.verification });
            aiApproved.add(key);
            autoWritten.add(key);
            aiFilledMeta.set(key, { ...suggestion, originalAnswer: value });
          }
          else if (reply?.result && !reply.result.questions.some((q: UniversalQuestion) => q.controlKey === key && q.currentValue && q.currentValue !== value)) {
            outcomes.set(key, { value, ok: false, reason: reply.reason || 'Check the website value.', byApplyZen: true, verification: reply.verification });
            aiRejected.add(key);
          }
          if (reply?.result) { adoptFrameResult(live.q.frameId, reply.result); mergeFrameResults(); rebuildPlan(); }
        }
        await saveAiLedger(pageKey);
        queueSessionSnapshot();
      } catch (e) {
        if (navGen !== navigationGeneration || pageKey !== currentPage) return;
        const rawErr =
          e instanceof Error && ['Error', 'ProviderError'].includes(e.name)
            ? e.message
            : 'AI validation failed. Continue manually or retry.';
        aiFailure = redactSecrets(rawErr);
        await recordAiMetric?.({ failedRequests: 1 }, identity).catch(() => {});
        await saveAiLedger(pageKey).catch(() => {});
      } finally {
        batchPending = false;
        aiStage = '';
        render();
        if (sessionActive && phase === 'active') scheduleAutoFill();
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

  function persistSessionMeta(suspended = false, stopped = false) {
    if (!chrome.storage?.session || activeTabId === undefined) return;
    const primary = primaryFrame(frameResults);
    const meta: SessionMeta = {
      tabId: activeTabId,
      resumeChoice,
      websiteContext,
      sessionId: activeSessionId,
      visited: [...visitedUrls].slice(-32),
      url: activeTabUrl || primary?.url || '',
      title: submittedMeta?.title || primary?.optionalContext?.jobTitle || primary?.title || '',
      company: submittedMeta?.company || primary?.optionalContext?.company || '',
      questionCount: allQuestions.length,
      phase,
      checkSubmission: phase === 'submitting' || phase === 'unconfirmed',
      suspended,
      stopped,
      updatedAt: Date.now(),
      senderId: instanceId
    };
    return saveTabSession(meta).catch(() => onStatus('Unable to preserve this application session.'));
  }

  function clearNavTimer() {
    if (navTimer) {
      clearTimeout(navTimer);
      navTimer = undefined;
    }
  }

  function scheduleAutoFill() {
    if (!sessionActive || phase !== 'active') return;
    const hasAutoFillable = () =>
      plan.some(
        (p) =>
          p.autoFillEligible &&
          p.status === 'ready' &&
          !attempted.has(p.key + ':' + p.value)
      );
    if (settings.autoFillEnabled && sessionActive && phase === 'active' && !isBusy() && hasAutoFillable()) {
      setTimeout(() => {
        if (settings.autoFillEnabled && sessionActive && phase === 'active' && !isBusy() && hasAutoFillable()) {
          void runAutofill(true);
        }
      }, 220);
    } else schedulePageAi();
  }

  function clearSessionState(nextPhase: WorkflowPhase = 'idle') {
    clearNavTimer();
    cancelPendingAi();
    scanGeneration++;
    navigationGeneration++;
    visitedUrls.clear();
    websiteContext = undefined;
    requestedRows.clear();
    userEditedKeys.clear();
    currentPage = '';
    sessionActive = false;
    submissionAttempted = false;
    phase = nextPhase;
    activeSessionId = '';
    reloadPendingUrl = '';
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
    const keepOutcome =
      nextPhase === 'submitted' || nextPhase === 'unconfirmed' || nextPhase === 'submission-failed';
    if (!keepOutcome) {
      lastSubmissionOutcome = { status: 'none', evidence: [] };
      submittedMeta = undefined;
      knownJobTitle = '';
      knownCompany = '';
      knownJob = undefined;
    }
    fieldFrameMap.clear();
    plan = [];
    attempted.clear();
    outcomes.clear();
    resumeOverrides.clear();
    resumeChoice = undefined;
    queuedFills.clear();
    drafts.clear();
    validationErrors.clear();
    optionalQuestionsOpen = undefined;
    aiSuggestions.clear();
    aiFilledMeta.clear();
    autoWritten.clear();
    aiReviewDrafts.clear();
    aiRejected.clear();
    aiApproved.clear();
    bootstrappedResumeHashes.clear();
    activeResumeIntel = undefined;
    resumeIntelWarning = '';
    if (nextPhase !== 'submitted') {
      learning.clear();
      reviewAnswers = [];
    }
    if (!keepOutcome) loadDashboardSummary();
  }

  function updateBadge(active: boolean, count: number) {
    if (activeTabId === undefined) return;
    void chrome.runtime
      .sendMessage({ type: 'applypilot:session-badge', tabId: activeTabId, active, count })
      .catch(() => {});
  }

  let learningSessionCompleted = false;
  let receipt: HTMLElement | undefined;
  function classifyLearningEntry(a: LearnedAnswer) {
    const country = savedState?.knowledge?.location.country || '';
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
    const planned = savedState?.knowledge && (a.canonical !== 'whatsapp' || savedState.knowledge.whatsapp)
      ? buildFillPlan([field], savedState.knowledge)[0] : undefined;
    const matchesProfile =
      !!planned?.autoFillEligible &&
      (answersEquivalent(planned.value || '', a.value, {
        canonical: a.canonical,
        label: a.question,
        country,
        matchedOption: planned.matchedOption
      }) ||
        (!!planned.matchedOption &&
          answersEquivalent(planned.matchedOption, a.value, {
            canonical: a.canonical,
            label: a.question,
            country
          })));
    const matchingSaved = savedState ? findAnswers(a.question, a.context, answers, savedState)
      .filter(match => !match.stale).map(match => match.answer) : [];
    const matchesSavedAnswer = matchingSaved.some((saved) =>
      answersEquivalent(saved.value, a.value, { canonical: a.canonical, label: a.question, country })
    );
    const profileConflict = !!planned?.autoFillEligible && !!planned.value && !matchesProfile;
    const savedConflict =
      !matchesSavedAnswer &&
      matchingSaved.some(
        (saved) =>
          saved.memory?.reuseScope === a.scope &&
          !answersEquivalent(saved.value, a.value, { canonical: a.canonical, label: a.question, country })
      );
    return {
      alreadyKnown: matchesProfile || matchesSavedAnswer,
      conflict: profileConflict || savedConflict
    };
  }

  function prepareLearningReview() {
    learningSessionCompleted = false;
    reviewConflicts.clear();
    reviewSelected.clear();
    reviewValues.clear();
    reviewScopes.clear();
    reviewDates.clear();
    const pending: LearnedAnswer[] = [];
    for (const a of learning.values()) {
      // A verified auto-write is not a new user claim. Subsequent manual
      // corrections are observed separately and remain reviewable.
      if (a.source === 'extension' && !a.userEdited) continue;
      const check = classifyLearningEntry(a);
      if (check.alreadyKnown) continue;
      pending.push(a);
      if (check.conflict) reviewConflicts.add(a.key);
      else reviewSelected.add(a.key);
    }
    reviewAnswers = pending;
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
    if (sessionActive && phase === 'active' &&
        ![...frameResults.values()].some(r => r.submissionOutcome?.status === 'verified')) {
      const app = application();
      learning.observe(allQuestions, app, 'website', new Set());
    }

    // Handle post-navigation or post-submission outcome transitions.
    const failedOutcome = [...frameResults.values()]
      .map((r) => r.submissionOutcome)
      .find((o) => o?.status === 'failed');
    if (failedOutcome && ['submitting', 'unconfirmed', 'active', 'validation-failed'].includes(phase)) {
      clearNavTimer();
      cancelPendingAi();
      lastSubmissionOutcome = failedOutcome;
      const p = primaryFrame(frameResults);
      submittedMeta = {
        title: p?.optionalContext?.jobTitle || knownJobTitle || p?.title || sanitizeLocation(activeTabUrl),
        company: p?.optionalContext?.company || knownCompany || '',
        url: activeTabUrl || p?.url || '',
        submittedAt: new Date().toISOString(),
        confirmedBy: 'website',
        failureMessage: failedOutcome.message,
        evidence: failedOutcome.evidence
      };
      phase = 'submission-failed';
      lastActionNote = failedOutcome.message || 'Submission failed on the website.';
      if (activeSessionId) {
        void markApplicationSession(activeSessionId, 'failed', failedOutcome.evidence).catch(() => {});
      }
      onStatus(lastActionNote);
      emitState();
      return;
    }

    if (
      phase === 'submitting' ||
      (['active', 'unconfirmed', 'validation-failed', 'navigating', 'submission-failed'].includes(phase) &&
        [...frameResults.values()].some((r) => r.submissionOutcome?.status === 'verified'))
    ) {
      const outcome = [...frameResults.values()]
        .map((r) => r.submissionOutcome)
        .find((o) => o?.status === 'verified');
      if (outcome) {
        clearNavTimer();
        cancelPendingAi();
        lastSubmissionOutcome = outcome;
        const p = primaryFrame(frameResults);
        const title =
          knownJobTitle || p?.optionalContext?.jobTitle || p?.title || sanitizeLocation(activeTabUrl);
        const company = knownCompany || p?.optionalContext?.company || '';
        const submittedAt = new Date().toISOString();
        submittedMeta = {
          title,
          company,
          url: activeTabUrl || p?.url || '',
          submittedAt,
          referenceNumber: outcome.referenceNumber,
          confirmedBy: 'website',
          evidence: outcome.evidence
        };
        const submissionKey = activeSessionId;
        if (!recordedSubmissions.has(submissionKey)) {
          recordedSubmissions.add(submissionKey);
          void recordHistory({
            id: activeSessionId,
            title,
            company,
            origin: urlOrigin(activeTabUrl || p?.url),
            submittedAt,
            referenceNumber: outcome.referenceNumber,
            status: 'verified'
          }).catch(() => onStatus('The site confirmed submission, but history could not be saved.'));
        }
        prepareLearningReview();
        void stopScan(true, 'submitted');
        onStatus('Application submitted successfully.');
        return;
      }
      // An intact form with errors can be corrected. A reset form must stay
      // frozen while the site prepares its receipt.
      if ([...frameResults.values()].some(r => r.submissionOutcome?.validationBlocked)) {
        clearNavTimer();
        phase = 'validation-failed';
        lastActionNote = 'Fix the highlighted fields before submitting.';
        onStatus(lastActionNote);
        void markApplicationSession(activeSessionId, 'failed', [lastActionNote]);
      }
      return;
    } else if (phase === 'navigating') {
      const sig = stepSignature();
      if (sig !== lastStepSignature && allQuestions.length > 0) {
        clearNavTimer();
        lastStepSignature = sig;
        void chrome.runtime
          .sendMessage({ type: 'applypilot:clear-step-nav', tabId: activeTabId })
          .catch(() => {});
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

    if (sessionActive && phase === 'active') {
      if (primary?.application && primary.optionalContext?.descriptionPreview)
        knownJob = { identity: primary.application.identity, description: primary.optionalContext.descriptionPreview };
      if (primary?.optionalContext?.jobTitle) knownJobTitle = primary.optionalContext.jobTitle;
      if (primary?.optionalContext?.company) knownCompany = primary.optionalContext.company;
      if (
        primary?.diagnostics.frameId === 0 &&
        primary.url &&
        urlOrigin(primary.url) === urlOrigin(activeTabUrl)
      )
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
      if (allQuestions.length) void saveAiLedger(aiPageKey()).catch(() => {});
      navigationGeneration++;
      cancelPendingAi();
      currentPage = '';
      aiSuggestions.clear();
      aiReviewDrafts.clear();
      aiRejected.clear();
      aiApproved.clear();
      aiFailure = '';
      attempted.clear();
      outcomes.clear();
      resumeOverrides.clear();
      drafts.clear();
      validationErrors.clear();
      if (
        phase !== 'submitting' &&
        phase !== 'submitted' &&
        phase !== 'submission-failed' &&
        phase !== 'navigating'
      ) {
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
      resumeHash: selectedResume()?.hash,
      company: primary?.optionalContext?.company || '',
      role: primary?.optionalContext?.jobTitle || ''
    };
  }

  const measuredPlans = new Map<string, string>();
  function rebuildPlan() {
    const explicitResumeId =
      resumeChoice && resumeChoice.identity === primaryFrame(frameResults)?.application?.identity
        ? resumeChoice.id
        : undefined;
    if (explicitResumeId) {
      const files = allDetectedFields.filter((f) => f.canonical === 'resume' && f.type === 'file');
      if (files.length === 1) resumeOverrides.set(files[0].key, explicitResumeId);
    }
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
      outcomes,
      resumeOverrides,
      explicitResumeId
    });
    for (const item of plan) {
      if (userEditedKeys.has(item.key) && item.status === 'ready') {
        item.selected = item.autoFillEligible = false;
        item.status = 'manual';
        item.decision = 'abstain';
        item.note = 'You edited this field. Complete it on the website.';
      }
    }
    if (plan.length && phase === 'active') queueSessionSnapshot();
    if (activeSessionId && plan.length && currentPage) {
      const local = plan.filter(p => p.status === 'ready' && p.decision === 'autofill');
      const reused = local.filter(p => p.evidence?.some(e => e.startsWith('answer-memory:') && !e.endsWith(':stale')));
      const marker = local.length + '/' + reused.length;
      if (local.length && measuredPlans.get(currentPage) !== marker) {
        measuredPlans.set(currentPage, marker);
        void recordUsage(activeSessionId, {}, { id: pageId(), local: local.length, reused: reused.length });
      }
    }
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
        onStatus('Access was not granted. Click the ApplyZen toolbar icon on the tab you want to scan.');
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
          byApplyZen: true,
          verification: result?.verification
        });
        drafts.delete(item.key);
        if (response?.result)
          learning.observe(
            (response.result as UniversalExtractionResult).questions.filter(q => q.controlKey === item.key),
            application(),
            'extension'
          );
      } else {
        outcomes.set(item.key, {
          value: val,
          ok: false,
          reason: result?.reason,
          byApplyZen: true,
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
                    : limits.minWords !== undefined && val.trim().split(/\s+/).length < limits.minWords
                      ? 'Use at least ' + limits.minWords + ' words.'
                      : limits.wordLimit !== undefined && val.trim().split(/\s+/).length > limits.wordLimit
                        ? `Use at most ${limits.wordLimit} words.`
                        : undefined;
    if (constraintError) {
      validationErrors.set(item.key, constraintError);
      onStatus(`${item.label}: ${constraintError}`);
      render();
      return;
    }
    if (!val.trim()) {
      const msg = options.length
        ? `Choose ${options.join(' or ')}.`
        : 'Please enter a valid answer.';
      validationErrors.set(item.key, msg);
      onStatus(`${item.label}: ${msg}`);
      render();
      return;
    }
    await fillValueDirect(q, item, field, val, options, allowOverwrite);
  }

  function generatedChange(q: UniversalQuestion, value: string, undo: boolean) {
    return chrome.tabs.sendMessage(activeTabId!, {
      type: 'applypilot:generated-fill', sessionId: activeSessionId, key: q.controlKey,
      documentId: q.documentId, label: q.originalText, value, undo,
      applicationSession: frameResults.get(q.frameId)?.application?.session
    }, { frameId: q.frameId }).catch(() => undefined);
  }

  async function undoGenerated(q: UniversalQuestion, value: string, regenerate: boolean) {
    const key = q.controlKey!, page = currentPage;
    if (!sessionActive || isBusy() || batchPending || !autoWritten.has(key)) return;
    activeFills.add(key);
    try {
      const reply = await generatedChange(q, value, true);
      if (page !== currentPage || !sessionActive) return;
      if (!reply?.ok) { onStatus(reply?.reason || 'The website field changed.'); return; }
      autoWritten.delete(key);
      aiApproved.delete(key);
      aiFilledMeta.delete(key);
      aiRejected.add(key);
      aiSuggestions.delete(key);
      outcomes.delete(key);
      if (reply.result) {
        learning.observe(reply.result.questions, application(), 'extension');
        adoptFrameResult(q.frameId, reply.result);
        mergeFrameResults();
        rebuildPlan();
      }
      await saveAiLedger(page);
      onStatus('Generated answer removed.');
    } finally { activeFills.delete(key); render(); }
    if (regenerate && page === currentPage) await requestPageAi(true, key);
  }

  async function focusQuestion(q: UniversalQuestion) {
    if (!sessionActive || activeTabId === undefined || !q.controlKey) {
      onStatus('This question has no accessible field. Complete it on the website.');
      return;
    }
    const tabId = activeTabId;
    const result = await chrome.tabs.sendMessage(tabId, {
      type: 'applypilot:focus-field', sessionId: activeSessionId, key: q.controlKey,
      applicationSession: frameResults.get(q.frameId)?.application?.session,
      documentId: q.documentId, label: q.originalText
    }, { frameId: q.frameId }).catch(() => undefined);
    if (result?.ok) await chrome.tabs.update(tabId, { active: true }).catch(() => {});
    else onStatus(result?.reason || 'This question could not be located. Complete it directly on the website.');
  }
  const renderUnansweredCard = questionEditor({
    validationErrors, aiSuggestions, focus: focusQuestion, copyText,
  });

  function renderResumeUploadCard(entry: ResumeUploadRow): HTMLElement {
    const card = document.createElement('div');
    card.className = 'ui-q-card ui-resume-card';
    const head = document.createElement('div');
    head.className = 'ui-resume-head';
    const title = document.createElement('span');
    title.className = 'ui-q-label';
    title.textContent = entry.label;
    if (entry.required) {
      const req = document.createElement('span');
      req.className = 'ui-req-mark';
      req.textContent = ' *';
      title.append(req);
    }
    const stagePill = document.createElement('span');
    stagePill.className = entry.stage === 'uploading' ? 'pill-info' : 'pill-muted';
    stagePill.textContent =
      entry.stage === 'uploading'
        ? 'Uploading…'
        : entry.stage === 'attached-to-page'
          ? 'Attached to page'
          : entry.stage === 'accepted-by-website'
            ? 'Accepted by website'
            : entry.stage === 'upload-completed'
              ? 'Upload completed'
              : 'Selected locally';
    head.append(title, stagePill);

    const note = document.createElement('p');
    note.className = 'ui-q-note';
    note.textContent = entry.note;
    card.append(head, note);

    const compatibleDocs =
      savedState?.documents.length && entry.field
        ? compatibleResumes(
            savedState.documents,
            {
              ...entry.field,
              instructions: entry.field.label + ' ' + (entry.question?.instructions || '')
            },
            {
              jobTitle: primaryFrame(frameResults)?.optionalContext?.jobTitle,
              jobDescription: primaryFrame(frameResults)?.optionalContext?.descriptionPreview
            }
          )
        : [];
    if (compatibleDocs.length > 1 && entry.fileKey) {
      const pickerLabel = document.createElement('label');
      pickerLabel.className = 'ui-resume-picker';
      pickerLabel.textContent = 'Resume version (recommended first)';
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Select resume for ${entry.label}`);
      for (const doc of compatibleDocs) {
        const opt = document.createElement('option');
        opt.value = doc.id;
        opt.textContent = doc.name;
        if (doc.id === entry.fileDocId) opt.selected = true;
        select.append(opt);
      }
      select.onchange = () => {
        resumeChoice = { id: select.value, identity: application().identity };
        resumeOverrides.set(entry.fileKey!, select.value);
        void persistSessionMeta();
        syncPage();
        aiSuggestions.clear();
        aiReviewDrafts.clear();
        rebuildPlan();
        void refreshResumeIntel().then(() => {
          if (sessionActive) {
            render();
            schedulePageAi();
          }
        });
        render();
      };
      pickerLabel.append(select);
      card.append(pickerLabel);
    }

    const row = document.createElement('div');
    row.className = 'ui-resume-actions';
    if (entry.fileDocId && entry.fileKey && entry.fileFrameId !== undefined) {
      const attach = document.createElement('button');
      attach.type = 'button';
      attach.className = 'btn-sm';
      attach.textContent = 'Attach resume';
      attach.onclick = () =>
        void attachSavedFile(entry.fileDocId!, entry.fileKey!, entry.fileFrameId!, attach);
      row.append(attach);
    }
    if (entry.fileDocId) {
      const dl = document.createElement('button');
      dl.type = 'button';
      dl.className = 'btn-secondary btn-sm';
      dl.textContent = 'Download';
      dl.onclick = async () => {
        const file = await getOriginal(entry.fileDocId!);
        if (file) download(file, entry.fileName || file.name);
        else onStatus('Original resume file is not saved yet.');
      };
      row.append(dl);
    }
    if (row.children.length) card.append(row);
    return card;
  }

  async function attachSavedFile(
    fileDocId: string,
    fileKey: string,
    fileFrameId: number,
    button: HTMLButtonElement
  ) {
    if (activeTabId === undefined) return;
    const original = await getOriginal(fileDocId);
    if (!original) {
      onStatus('Original resume is unavailable. Re-import it in Resumes.');
      return;
    }
    button.disabled = true;
    try {
      const response = await chrome.tabs.sendMessage(
        activeTabId,
        {
          type: 'applypilot:fill',
          sessionId: activeSessionId,
          applicationSession: frameResults.get(fileFrameId)?.application?.session,
          items: [{ key: fileKey, type: 'file', openUploadControl: true, value: original.name, file: await resumePayload(original) }]
        },
        { frameId: fileFrameId }
      );
      const result = response?.results?.[0] as FillResultItem | undefined;
      if (result) {
        outcomes.set(fileKey, {
          ok: result.ok,
          value: original.name,
          byApplyZen: true,
          reason: result.reason,
          uploadStage: result.uploadStage,
          verification: result.verification
        });
      }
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
      button.disabled = false;
    }
  }

  function renderWebsiteOnlyRow(
    label: string,
    note: string,
    fileDocId?: string,
    fileName?: string,
    copyVal?: string,
    fileKey?: string,
    fileFrameId?: number,
    question?: UniversalQuestion
  ): HTMLElement {
    const row = document.createElement('div');
    row.className = 'ui-manual-row';
    const text = document.createElement('div');
    text.className = 'ui-manual-text';
    const title = document.createElement(question?.controlKey ? 'button' : 'span');
    if (title instanceof HTMLButtonElement && question) {
      title.type = 'button';
      title.onclick = () => void focusQuestion(question);
    }
    title.className = 'ui-q-label';
    title.textContent = label;
    const sub = document.createElement('span');
    sub.className = 'ui-q-note';
    sub.textContent = question && !question.controlKey ? note + ' · No matching website control was found.' : note;
    text.append(title, sub);
    row.append(text);

    if (fileDocId) {
      if (fileKey && fileFrameId !== undefined) {
        const attach = document.createElement('button');
        attach.type = 'button';
        attach.className = 'btn-secondary btn-sm';
        attach.textContent = 'Attach resume';
        attach.onclick = () => void attachSavedFile(fileDocId, fileKey, fileFrameId, attach);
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

  async function executeAction(action: ApplicationAction) {
    if (!sessionActive || activeTabId === undefined) return;
    if (action.isFinalSubmission) {
      const target = activeTabId;
      const result = await chrome.tabs.sendMessage(target, {
        type: 'applypilot:focus-action', actionKey: action.key, expectedLabel: action.label,
        sessionId: activeSessionId, applicationSession: frameResults.get(action.frameId)?.application?.session,
        isFinalSubmission: true
      }, { frameId: action.frameId }).catch(() => undefined);
      if (result?.ok) await chrome.tabs.update(target, { active: true }).catch(() => {});
      onStatus('Review and submit directly on the website.');
      return;
    }
    lastStepSignature = stepSignature();
    phase = 'navigating';
    lastActionNote = `Opening "${action.label}"…`;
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
        void chrome.runtime
          .sendMessage({ type: 'applypilot:clear-step-nav', tabId: activeTabId })
          .catch(() => {});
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
        2000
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
    const openCompletedKeys = new Set(
      [...output.querySelectorAll<HTMLDetailsElement>('.ui-done-row[open]')]
        .map((el) => el.dataset.fieldKey)
        .filter((k): k is string => !!k)
    );
    const openEvidenceKeys = new Set(
      [...output.querySelectorAll<HTMLDetailsElement>('.ui-done-row[open] details[open]')]
        .map((el) => el.closest<HTMLDetailsElement>('.ui-done-row')?.dataset.fieldKey)
        .filter((k): k is string => !!k)
    );
    const diagnosticsOpen =
      import.meta.env.MODE === 'diagnostics' &&
      output.querySelector<HTMLDetailsElement>('#diagnostics-panel')?.open;
    output.replaceChildren();

    if (permissionMessage) {
      permText.textContent = permissionMessage;
      permBanner.hidden = false;
      permBtn.hidden = !permissionCanRequest;
      permBtn.textContent = 'Grant access to this site';
    } else {
      permBanner.hidden = true;
    }

    if (phase === 'submitting') {
      footer.hidden = true;
      const pending = document.createElement('p');
      pending.id = 'submission-pending';
      pending.setAttribute('role', 'status');
      pending.textContent = submissionAttempted ? 'Submission attempted. Checking the website…' : 'Waiting for submission confirmation…';
      output.append(pending);
      emitState();
      return;
    }
    if (phase === 'submitted') {
      footer.hidden = true;
      footer.replaceChildren();
      const confirmation = submissionReview({
          lastSubmissionOutcome,
          meta: submittedMeta,
          reviewAnswers,
          reviewSelected,
          reviewValues,
          reviewScopes,
          reviewDates,
          reviewConflicts,
          approveLearning,
          savingLearning,
          learningError,
          render,
          openHistory: () => ctx.onOpenHistory?.(),
          done: () => {
            finishPostSubmission();
          },
          skipLearning: () => {
            if (savingLearning) return;
            finishPostSubmission('Answers were not saved.');
          }
        });
      if (!reviewAnswers.length && !savingLearning) {
        receipt = confirmation;
        finishPostSubmission('', true);
        return;
      }
      output.append(confirmation);
      emitState();
      return;
    }

    if (phase === 'unconfirmed') {
      footer.hidden = true;
      output.append(
        unconfirmedSubmission(
          rescanActiveTab,
          () => stopScan(),
          () => {
            prepareLearningReview();
            const p = primaryFrame(frameResults);
            const submittedAt = new Date().toISOString();
            const title =
              submittedMeta?.title ||
              p?.optionalContext?.jobTitle ||
              p?.title ||
              sanitizeLocation(activeTabUrl);
            const company = submittedMeta?.company || p?.optionalContext?.company || '';
            submittedMeta = {
              title,
              company,
              url: activeTabUrl || p?.url || '',
              submittedAt,
              confirmedBy: 'user'
            };
            lastSubmissionOutcome = {
              status: 'unconfirmed',
              evidence: ['Candidate manually confirmed submission'],
              message: 'Submission confirmed by you on the website.'
            };
            void recordHistory({ id: activeSessionId, title, company, origin: urlOrigin(activeTabUrl),
              submittedAt, status: 'unconfirmed' }).catch(() => onStatus('Could not save application history.'));
            void stopScan(true, 'submitted');
            render();
          },
          lastSubmissionOutcome.evidence
        )
      );
      emitState();
      return;
    }

    if (phase === 'submission-failed') {
      footer.hidden = true;
      output.append(
        failedSubmission(
          submittedMeta?.failureMessage || lastSubmissionOutcome.message || '',
          rescanActiveTab,
          () => stopScan()
        )
      );
      emitState();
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
      emitState();
      return;
    }

    if (!sessionActive) {
      footer.hidden = true;
      if (receipt) output.append(receipt);
      if (!dashboardLoaded) loadDashboardSummary();
      const shell = document.createElement('div');
      shell.className = ctx.isExpandedView ? 'dashboard-shell' : 'af-empty';
      if (ctx.isExpandedView) {
        const hero = document.createElement('div');
        hero.className = 'dashboard-hero';
        const heading = document.createElement('h1');
        heading.textContent = phase === 'stopped' ? 'Session paused' : 'ApplyZen Workspace';
        const hint = document.createElement('p');
        hint.textContent =
          phase === 'stopped'
            ? 'Active monitoring is stopped. Start a scan when you are ready to assist on an application tab.'
            : 'No active application right now. Open a job application tab to scan automatically, or manage your profile, resumes, history, and settings below.';
        const actions = document.createElement('div');
        actions.className = 'dashboard-hero-actions';
        const startBtn = document.createElement('button');
        startBtn.type = 'button';
        startBtn.id = 'start-scan-btn';
        startBtn.className = 'af-primary-btn';
        startBtn.textContent = phase === 'stopped' ? 'Scan again' : 'Scan application tab';
        startBtn.onclick = () => void startScan();
        actions.append(startBtn);
        hero.append(heading, hint, actions);
        shell.append(hero);

        const knowledge = ctx.getKnowledge();
        const docsCount = ctx.getDocumentsCount?.() ?? 0;
        const pendingCount = ctx.getPendingImportsCount?.() ?? 0;
        const stats = document.createElement('div');
        stats.className = 'dashboard-stats';
        const makeStat = (label: string, value: string, note: string) => {
          const card = document.createElement('div');
          card.className = 'dashboard-stat';
          const l = document.createElement('span');
          l.className = 'dashboard-stat-label';
          l.textContent = label;
          const v = document.createElement('strong');
          v.className = 'dashboard-stat-value';
          v.textContent = value;
          const n = document.createElement('span');
          n.className = 'dashboard-stat-note';
          n.textContent = note;
          card.append(l, v, n);
          return card;
        };
        stats.append(
          makeStat(
            'Profile',
            knowledge.name?.trim() || 'Not set',
            pendingCount ? `${pendingCount} pending review` : `${knowledge.skills.length} skills saved`
          ),
          makeStat(
            'Resumes',
            String(docsCount),
            docsCount === 1 ? 'Original stored locally' : 'Originals stored locally'
          ),
          makeStat(
            'Applications',
            String(dashboardHistoryCount),
            dashboardHistoryCount === 1 ? 'Confirmed submission' : 'Confirmed submissions'
          ),
          makeStat(
            'AI Assistance',
            config?.unlocked && settings.aiEnabled
              ? 'Ready'
              : config?.configured
                ? 'Locked'
                : 'API key required',
            config?.unlocked && settings.aiEnabled
              ? 'Local profile + AI fallback'
              : 'Configure your key in Settings'
          )
        );
        shell.append(stats);

        const links = document.createElement('div');
        links.className = 'dashboard-links';
        for (const [screen, title, desc] of [
          ['profile', 'Candidate profile', 'Review facts, education, experience, and skills'],
          ['upload', 'Resumes & sources', 'Manage saved originals and project reports'],
          ['history', 'Application history', 'View tracked steps and confirmed submissions'],
          ['settings', 'Settings & permissions', 'Configure autofill, AI consent, and site access']
        ] as const) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'dashboard-link-card';
          const st = document.createElement('strong');
          st.textContent = title;
          const sp = document.createElement('span');
          sp.textContent = desc;
          btn.append(st, sp);
          btn.onclick = () => ctx.onNavigate?.(screen);
          links.append(btn);
        }
        shell.append(links);

        if (recentDashboardSessions.length) {
          const recent = document.createElement('div');
          recent.className = 'dashboard-recent';
          const rh = document.createElement('h3');
          rh.textContent = 'Recent applications';
          recent.append(rh);
          for (const s of recentDashboardSessions) {
            const item = document.createElement('div');
            item.className = 'dashboard-recent-item';
            const text = document.createElement('div');
            text.className = 'dashboard-recent-text';
            const titleEl = document.createElement('strong');
            titleEl.textContent = s.role || s.title || 'Application';
            const metaEl = document.createElement('span');
            metaEl.textContent = `${s.company ? s.company + ' · ' : ''}${s.pages.length} page${s.pages.length === 1 ? '' : 's'}`;
            text.append(titleEl, metaEl);
            const pill = document.createElement('span');
            pill.className =
              s.submissionState === 'submitted'
                ? 'pill-ok'
                : s.submissionState === 'unconfirmed'
                  ? 'pill-warn'
                  : 'pill-muted';
            pill.textContent = s.submissionState;
            item.append(text, pill);
            recent.append(item);
          }
          shell.append(recent);
        }
      } else {
        const heading = document.createElement('p');
        heading.className = 'ux-idle-title';
        heading.textContent =
          phase === 'stopped' ? 'Stopped — ApplyZen is inactive on this page.' : 'Ready to scan this page';
        const hint = document.createElement('p');
        hint.className = 'af-note';
        hint.textContent =
          'ApplyZen extracts questions from any webpage and safely auto-fills verified details.';
        const startBtn = document.createElement('button');
        startBtn.type = 'button';
        startBtn.id = 'start-scan-btn';
        startBtn.className = 'af-primary-btn';
        startBtn.textContent = phase === 'stopped' ? 'Scan again' : 'Start Scan';
        startBtn.onclick = () => void startScan();
        shell.append(heading, hint, startBtn);
      }
      output.append(shell);
      emitState();
      return;
    }

    const primary = primaryFrame(frameResults);
    const {
      generalIssues,
      completedRows,
      requiredNeeds,
      optionalNeeds,
      resumeUploadRows,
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
      aiApproved,
      outcomes,
      filling
    });
    // Share one retrieval pass across the status, dependency hints, review and diagnostics.
    const candidateRows = (settings.aiEnabled && settings.pageAiConsent && config?.unlocked) ||
      (import.meta.env.MODE === 'diagnostics' && settings.developerMode) ? aiCandidates() : [];
    const eligibleRows = eligibleAiQuestions(true, candidateRows);
    if (isAiFirstActive()) {
      const reasons = new Map(candidateRows.map(c => [c.item?.key, c.reason]));
      for (const entry of [...requiredNeeds, ...optionalNeeds]) {
        const note = reasons.get(entry.item.key);
        if (note && /^(?:First answer|Choose the position)/.test(note))
          entry.item = { ...entry.item, note };
      }
    }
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
    aiNote.textContent = aiStatusText(eligibleRows);
    overview.append(aiNote);
    if (completedRows.some(({ item, q }) => aiFilledMeta.get(item.key)?.originalAnswer === q.currentValue && q.currentValue)) {
      const reminder = document.createElement('p');
      reminder.className = 'review-warning';
      reminder.textContent = 'Review AI drafts on the website before submitting. Edit any incorrect details.';
      overview.append(reminder);
    }
    if (config && (!config.configured || !config.unlocked)) {
      const setupCard = document.createElement('div');
      setupCard.id = 'ai-setup-required';
      setupCard.className = 'ui-q-card';
      const title = document.createElement('strong');
      title.textContent = !config.configured
        ? 'API key required for AI autofill'
        : 'Finish migrating your saved API key';
      const desc = document.createElement('p');
      desc.className = 'helper-text';
      desc.textContent = !config.configured
        ? 'ApplyZen does not include a built-in AI service or charge for requests. Connect your own API key in Settings to answer application questions.'
        : 'Enter your previous password once in Settings so ApplyZen can keep your saved key ready automatically.';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'open-ai-setup-btn';
      btn.className = 'btn-secondary btn-sm';
      btn.textContent = !config.configured ? 'Set up AI provider' : 'Migrate saved key';
      btn.onclick = () => ctx.onNavigate?.('settings');
      setupCard.append(title, desc, btn);
      output.append(setupCard);
    }
    if (
      !aiFailure &&
      !batchPending &&
      settings.aiEnabled &&
      settings.pageAiConsent &&
      config?.unlocked &&
      pageAiAttempts.get(currentPage) &&
      (!aiSuggestions.size || [...aiSuggestions.values()].some((s) => 'validationError' in s.result || ['invalid-structure', 'option-mismatch', 'limit-violation'].includes(s.result.validationStatus || ''))) &&
      eligibleRows.length
    ) {
      const retry = document.createElement('button');
      retry.textContent = 'Retry AI for this page';
      retry.onclick = () => void requestPageAi(true);
      output.append(retry);
    }
    // The website owns the editable value.
    if (completedRows.length > 0) {
      const hasAutoFilled = completedRows.some(
        (entry) => aiFilledMeta.has(entry.item.key) || !!outcomes.get(entry.item.key)?.byApplyZen
      );
      const det = document.createElement('details');
      det.id = 'completed-section';
      det.open = completedOpen ?? (hasAutoFilled && settings.autoFillAiAnswers !== false && aiFilledMeta.size > 0);
      det.className = 'af-completed-details ui-collapse';
      const sum = document.createElement('summary');
      sum.textContent = `Completed fields (${completedRows.length})`;
      det.append(sum);
      const list = document.createElement('div');
      list.className = 'ui-done-list';
      for (const entry of completedRows) {
        const outcome = outcomes.get(entry.item.key);
        const stageLbl = entry.q.questionType === 'file' ? uploadStageLabel(entry.q.uploadStage || outcome?.uploadStage) : undefined;
        const aiMeta = aiFilledMeta.get(entry.item.key);
        const row = renderCompletedRow(entry.q, entry.item, !!outcome?.byApplyZen || (!!aiMeta && aiMeta.originalAnswer === entry.q.currentValue), copyText, stageLbl);
        row.dataset.fieldKey = entry.item.key;
        if (openCompletedKeys.has(entry.item.key)) (row as HTMLDetailsElement).open = true;
        const actions = document.createElement('div');
        actions.className = 'ux-session-actions ui-filled-actions';
        const focus = document.createElement('button');
        focus.type = 'button';
        focus.className = 'btn-secondary btn-sm';
        focus.textContent = aiMeta ? 'View or edit on website' : 'Edit on website';
        focus.onclick = () => void focusQuestion(entry.q);
        actions.append(focus);
        if (aiMeta) {
          const badge = document.createElement('small');
          badge.className = 'ui-ai-badge';
          badge.textContent = entry.q.currentValue === aiMeta.originalAnswer ? 'Generated and filled by AI' : 'Edited on website';
          row.querySelector('summary')?.append(badge);
          const evidence = document.createElement('details');
          if (openEvidenceKeys.has(entry.item.key)) evidence.open = true;
          const title = document.createElement('summary');
          title.textContent = 'Supporting evidence';
          evidence.append(title);
          const ids = 'supportingEvidenceIds' in aiMeta.result ? aiMeta.result.supportingEvidenceIds : [];
          for (const source of aiMeta.request.evidence.filter(e => ids.includes(e.id))) {
            const excerpt = document.createElement('p');
            excerpt.textContent = source.text;
            evidence.append(excerpt);
          }
          if (evidence.childElementCount > 1) row.append(evidence);
          if (autoWritten.has(entry.item.key) && !userEditedKeys.has(entry.item.key) && entry.q.currentValue === aiMeta.originalAnswer &&
              ['text', 'textarea', 'select'].includes(entry.q.questionType) && !entry.q.widgetAdapter) {
            for (const regenerate of [false, true]) {
              const button = document.createElement('button');
              button.type = 'button';
              button.className = 'btn-secondary btn-sm';
              button.textContent = regenerate ? 'Regenerate' : 'Undo autofill';
              button.onclick = () => void undoGenerated(entry.q, aiMeta.originalAnswer, regenerate);
              actions.append(button);
            }
          }
        }
        row.append(actions);
        list.append(row);
      }
      det.append(list);
      overview.append(det);
    }

    const reviewEntries = aiSuggestions.size
      ? eligibleRows.filter(
          (e) =>
            aiSuggestions.get(e.item.key)?.result.proposedAnswer &&
            !aiRejected.has(e.item.key) &&
            !aiApproved.has(e.item.key)
        )
      : [];
    if (batchPending || aiFailure || reviewEntries.length) {
      const page = currentPage;
      const displayed = new Map(reviewEntries.map(row => [row.item.key, aiCacheKey(row.request)]));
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
          validationErrors,
          allDetectedFields,
          retry: () => void requestPageAi(true),
          focus: focusQuestion,
          copyText,
          reject: (key) => {
            aiRejected.add(key);
            aiReviewDrafts.delete(key);
            persistReview();
            render();
          },
          approve: async (entry, field, value) => {
            const key = entry.item.key;
            if (
              page !== currentPage ||
              !aiSuggestions.has(key) ||
              aiRejected.has(key) ||
              !eligibleAiQuestions().some((e) => e.item.key === key && aiCacheKey(e.request) === displayed.get(key))
            )
              return;
            const suggestion = aiSuggestions.get(key);
            if (suggestion && !('validationError' in suggestion.result)) {
              learning.recordGeneratedAnswer(entry.q.originalText, suggestion.result.proposedAnswer,
                suggestion.result.supportingEvidenceIds, key);
            }
            await fillSingleItem(entry.q, entry.item, field, value, entry.q.options, false);
            if (page !== currentPage || !outcomes.get(key)?.ok) return;
            const s = aiSuggestions.get(key);
            if (s) {
              aiFilledMeta.set(key, {
                request: s.request,
                result: s.result,
                originalAnswer: s.result.proposedAnswer
              });
            }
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

    // Needs your input (required / invalid / automatic resume upload first)
    if (resumeUploadRows.length) {
      const uploads = document.createElement('section');
      const title = document.createElement('h3');
      title.textContent = 'Resume upload';
      uploads.append(title, ...resumeUploadRows.map(renderResumeUploadCard));
      output.append(uploads);
    }
    if (requiredNeeds.length > 0) {
      const group = document.createElement('div');
      group.className = 'ui-section';
      const gHead = document.createElement('h3');
      gHead.className = 'ui-section-title';
      gHead.textContent = `Needs your input (${requiredNeeds.length})`;
      group.append(gHead);
      for (const entry of requiredNeeds) {
        group.append(
          renderUnansweredCard(entry.q, entry.item, entry.serverError, entry.partialNote)
        );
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
        list.append(
          renderUnansweredCard(entry.q, entry.item, entry.serverError, entry.partialNote)
        );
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
            m.fileFrameId,
            m.question
          )
        );
      }
      det.append(list);
      output.append(det);
    }

    if (import.meta.env.MODE === 'diagnostics' && settings.developerMode) {
      const diagnostics = renderDiagnostics({
        frameResults,
        activeSessionId,
        pageId: pageId(),
        config,
        usage: aiUsage.get(currentPage),
        attempts: pageAiAttempts.get(currentPage) || 0,
        aiStatus:
          aiFailure || (resumeIntelWarning ? `${aiStatusText(eligibleRows)} (${resumeIntelWarning})` : aiStatusText(eligibleRows)),
        candidates: candidateRows,
        aiApproved,
        outcomes,
        activeRegionInfo,
        allActions,
        allValidationIssues,
        allQuestions,
        plan,
        allDetectedFields,
        allTextCandidates,
        ragSummary: lastRagSummary,
        aiSuggestions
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
    renderFooter({ footer, sessionActive, phase, executeAction, allActions });

    emitState(completedRows.length, totalTrackable - completedRows.length);
    restoreFocus();
  }

  function finishPostSubmission(message = '', keepReceipt = false) {
    if (!keepReceipt) receipt = undefined;
    const completedTabId = activeTabId;
    if (!ctx.isExpandedView) ctx.targetTabId = undefined;
    learningSessionCompleted = true;
    reviewAnswers = [];
    reviewSelected.clear();
    reviewValues.clear();
    reviewScopes.clear();
    reviewDates.clear();
    reviewConflicts.clear();
    learningError = '';
    learning.clear();
    clearSessionState('idle');
    void clearTabSession(completedTabId, activeTabUrl).catch(() =>
      onStatus('Could not clear this tab’s saved scan. Stop the scan if it reopens.'));
    loadDashboardSummary();
    render();
    ctx.onNavigate?.('detect');
    if (message) onStatus(message);
  }

  async function approveLearning(replace = false, onlyKey?: string) {
    if (savingLearning || learningSessionCompleted) return;
    savingLearning = true;
    learningError = '';
    render();
    const country = savedState?.knowledge?.location.country || '';
    let savedCount = 0;
    let skippedConflicts = 0;
    let skippedInvalid = 0;
    let storageFailed = false;
    try {
      for (const a of [...reviewAnswers]) {
        if (onlyKey ? a.key !== onlyKey : !reviewSelected.has(a.key)) continue;
        const value = (reviewValues.get(a.key) ?? a.value).trim();
        if (!value) {
          skippedInvalid++;
          continue;
        }
        try {
          const field = {
            key: a.key,
            label: a.question,
            type: a.controlType,
            status: 'recognized',
            canonical: a.canonical,
            options: a.options
          } as DetectedField;
          const planned = savedState?.knowledge && (a.canonical !== 'whatsapp' || savedState.knowledge.whatsapp)
            ? buildFillPlan([{ ...field, existingValue: false, currentValue: '' }], savedState.knowledge)[0]
            : undefined;
          const matchesProfile =
            !!planned?.autoFillEligible &&
            (answersEquivalent(planned.value || '', value, {
              canonical: a.canonical,
              label: a.question,
              country,
              matchedOption: planned.matchedOption
            }) ||
              (!!planned.matchedOption &&
                answersEquivalent(planned.matchedOption, value, {
                  canonical: a.canonical,
                  label: a.question,
                  country
                })));
          if (matchesProfile) {
            reviewAnswers = reviewAnswers.filter((x) => x.key !== a.key);
            reviewSelected.delete(a.key);
            reviewConflicts.delete(a.key);
            continue;
          }
          if (planned?.autoFillEligible && planned.value && !replace) {
            skippedConflicts++;
            reviewConflicts.add(a.key);
            continue;
          }
          const saved = await remember(field, value, activeTabUrl || a.context.identity, replace, {
            app: a.context,
            scope: reviewScopes.get(a.key) || a.scope,
            expiresAt: reviewDates.get(a.key),
            origin: 'learned-approved',
            ...(a.generatedAnswer !== undefined ? { generatedAnswer: a.generatedAnswer } : {}),
            ...(a.generatedAnswer !== undefined ? { userEdited: value !== a.generatedAnswer } : {}),
            ...(a.evidenceIds?.length ? { evidenceIds: a.evidenceIds } : {}),
            learnedProvenance:
              a.generatedAnswer !== undefined
                ? value !== a.generatedAnswer
                  ? 'user-edited-ai-answer'
                  : 'ai-generated-and-user-approved'
                : 'user-provided',
            submittedAt: submittedMeta?.submittedAt
          });
          if (!saved) {
            skippedConflicts++;
            reviewConflicts.add(a.key);
            continue;
          }
          // Keep this row available for retry until the storage read also succeeds.
          [answers, savedState] = await Promise.all([approvedAnswers(), load()]);
          savedCount++;
          reviewAnswers = reviewAnswers.filter((x) => x.key !== a.key);
          reviewSelected.delete(a.key);
          reviewConflicts.delete(a.key);
        } catch (e) {
          if (e instanceof LearningValidationError) {
            skippedInvalid++;
            continue;
          }
          storageFailed = true;
          learningError =
            e instanceof Error && e.message
              ? `Could not save answers to browser storage: ${redactSecrets(e.message)}`
              : 'Could not save answers to browser storage. Please retry.';
          break;
        }
      }
      if (storageFailed) return;
      if (onlyKey) {
        if (!reviewAnswers.length) {
          finishPostSubmission(savedCount > 0 ? 'Answers saved successfully.' : 'No new answers saved.');
        }
        return;
      }
      // Always finish the learning flow on Yes, remember when storage succeeded:
      // unresolved conflicts keep their existing saved values and never trap the user.
      const totalConflicts = Math.max(skippedConflicts, reviewConflicts.size);
      const msg =
        savedCount > 0 && totalConflicts === 0 && skippedInvalid === 0
          ? 'Answers saved successfully.'
          : savedCount > 0
            ? 'Answers saved. Existing values were kept for skipped items.'
            : totalConflicts > 0
              ? 'Existing saved values were kept.'
              : 'No new answers saved.';
      finishPostSubmission(msg);
    } finally {
      savingLearning = false;
      if (phase === 'submitted' && !learningSessionCompleted) render();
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

  async function startScan(opts?: { keepPhase?: WorkflowPhase; isStepTransition?: boolean; automatic?: boolean }) {
    const epoch = scanGeneration;
    if (savingLearning || phase === 'submitted' || (opts?.isStepTransition && !sessionActive)) return;
    permissionBlockedOrigin = undefined;
    permissionCanRequest = false;
    permissionMessage = '';
    if (!opts?.isStepTransition) {
      receipt = undefined;
      phase = 'scanning';
      onStatus('');
      render();
    }
    try {
      settings = await loadSettings();
      config = await aiStatus().catch(() => undefined);
      const tab =
        opts?.isStepTransition && activeTabId !== undefined
          ? await chrome.tabs.get(activeTabId)
          : await resolveTargetTab();
      if (epoch !== scanGeneration || learningSessionCompleted && opts?.isStepTransition) return;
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

      if (opts?.automatic && await completedPage(tab.id, tab.url)) {
        phase = 'idle';
        render();
        return;
      }
      if (!opts?.isStepTransition) {
        learningSessionCompleted = false;
        await chrome.storage.session.remove(completedKey(tab.id));
      }
      const prevUrl = activeTabUrl;
      activeTabId = tab.id;
      activeTabUrl = tab.url || '';
      if (opts?.isStepTransition && currentPage && allQuestions.length) {
        await saveAiLedger(currentPage).catch(() => {});
      }
      const generation = ++scanGeneration;
      const navGen = ++navigationGeneration;
      cancelPendingAi();
      if (opts?.isStepTransition) {
        attempted.clear();
        outcomes.clear();
        resumeOverrides.clear();
        drafts.clear();
        validationErrors.clear();
        aiSuggestions.clear();
        aiReviewDrafts.clear();
        aiRejected.clear();
        aiApproved.clear();
        aiFailure = '';
      }
      if (!opts?.isStepTransition || !activeSessionId) {
        const meta = await readTabSession(tab.id);
        if (
          meta?.tabId === tab.id &&
          meta.sessionId &&
          (!meta.stopped || (meta.phase === 'stopped' && meta.url === tab.url)) &&
          urlOrigin(meta.url) &&
          urlOrigin(meta.url) === urlOrigin(tab.url)
        ) {
          activeSessionId = meta.sessionId;
          resumeChoice = meta.resumeChoice;
          websiteContext = meta.websiteContext;
          for (const url of meta.visited || []) visitedUrls.add(url);
          if (meta.checkSubmission) opts = { ...opts, keepPhase: 'submitting' };
        } else {
          activeSessionId = crypto.randomUUID();
          resumeChoice = undefined;
        }
      }
      if (opts?.isStepTransition && prevUrl && urlOrigin(prevUrl) !== urlOrigin(activeTabUrl)) {
        activeSessionId = crypto.randomUUID();
      }
      reloadPendingUrl = '';
      currentPage = '';
      savedState = await load();
      answers = await approvedAnswers();
      if (generation !== scanGeneration || navGen !== navigationGeneration) return;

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
            const ping = (await chrome.tabs.sendMessage(
              tab.id,
              { type: 'applypilot:ping' },
              { frameId: 0 }
            )) as { ok?: boolean } | undefined;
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
                ? 'Grant access to this site to scan it, or use the ApplyZen toolbar icon.'
                : 'Access to this tab has not been granted yet. Click the ApplyZen toolbar icon on the application page.';
            clearSessionState('idle');
            render();
            return;
          }
        }
      }

      if (generation !== scanGeneration || navGen !== navigationGeneration) return;
      frameResults.clear();
      pendingUpdates.clear();
      sessionActive = true;
      phase = opts?.keepPhase || 'active';
      if (phase === 'submitting') waitForReceipt(false);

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
            if (generation === scanGeneration && navGen === navigationGeneration && resp?.ok && resp.result) {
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

      if (generation !== scanGeneration || navGen !== navigationGeneration) return;
      if (!frameResults.size) {
        clearSessionState('idle');
        onStatus('Could not read this page. Refresh it and retry.');
        render();
        return;
      }

      mergeFrameResults();
      lastStepSignature = stepSignature();
      rebuildPlan();
      await refreshResumeIntel();
      await restoreAiPage();
      if (generation !== scanGeneration || navGen !== navigationGeneration) return;
      render();

      const eligible = plan.filter((p) => p.autoFillEligible && p.status === 'ready');
      if (settings.autoFillEnabled && eligible.length > 0 && phase === 'active') {
        await runAutofill(true);
      } else if (phase === 'active') {
        onStatus(`Found ${allQuestions.length} field${allQuestions.length === 1 ? '' : 's'}.`);
      }
      if (phase === 'active' && generation === scanGeneration && navGen === navigationGeneration) {
        schedulePageAi();
      }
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
    if (rescanInFlight) {
      rescanQueued = true;
      return;
    }
    rescanInFlight = true;
    const navGen = navigationGeneration;
    let reneedFullScan = false;
    try {
      settings = await loadSettings();
      savedState = await load();
      answers = await approvedAnswers();
      if (navGen !== navigationGeneration || !sessionActive || activeTabId === undefined) return;
      const frameIds = [...frameResults.keys()];
      let primaryResponded = false;
      await Promise.all(
        (frameIds.length ? frameIds : [0]).map(async (fId) => {
          try {
            const resp = (await chrome.tabs.sendMessage(
              activeTabId!,
              { type: 'applypilot:rescan', sessionId: activeSessionId },
              { frameId: fId }
            )) as { ok?: boolean; result?: UniversalExtractionResult } | undefined;
            if (navGen !== navigationGeneration) return;
            if (resp?.ok && resp.result) {
              if (fId === 0) primaryResponded = true;
              adoptFrameResult(fId, resp.result);
            }
          } catch {
            frameResults.delete(fId);
          }
        })
      );
      if (navGen !== navigationGeneration || !sessionActive) return;
      if (!primaryResponded && !frameResults.size) {
        reneedFullScan = true;
        return;
      }
      mergeFrameResults();
      rebuildPlan();
      await refreshResumeIntel();
      await restoreAiPage();
      if (navGen !== navigationGeneration || !sessionActive) return;
      render();
      if (settings.autoFillEnabled && phase === 'active') scheduleAutoFill();
      else if (phase === 'active') schedulePageAi();
    } finally {
      rescanInFlight = false;
      if (reneedFullScan && sessionActive) {
        rescanQueued = false;
        void startScan({
          keepPhase: phase === 'submitting' ? 'submitting' : 'active',
          isStepTransition: true
        });
      } else if (rescanQueued && sessionActive) {
        rescanQueued = false;
        void rescanActiveTab();
      }
    }
  }

  async function stopScan(silent = false, nextPhase: WorkflowPhase = 'stopped') {
    const tabId = activeTabId;
    const fIds = [...frameResults.keys()];
    // Move to a terminal phase before awaiting any I/O. Otherwise late
    // extraction events can start a second submission review.
    if (activeSessionId && allQuestions.length) void saveAiLedger(aiPageKey()).catch(() => {});
    if (nextPhase === 'submitted' && learningSessionCompleted) return;
    // Confirmation pages and reset controls must not replace the final pre-submit values.
    if (nextPhase !== 'submitted' && phase !== 'submitting' && phase !== 'unconfirmed' && phase !== 'submission-failed')
      queueSessionSnapshot('stopped', true);
    const recordedId = activeSessionId,
      recordedEvidence = [...lastSubmissionOutcome.evidence];
    if (recordedId) {
      const state =
        nextPhase === 'submitted' ? 'submitted' : nextPhase === 'unconfirmed' || phase === 'unconfirmed'
          ? 'unconfirmed' : phase === 'submission-failed' ? 'failed' : 'stopped';
      void markApplicationSession(recordedId, state, recordedEvidence).catch(() => {});
    }
    phase = nextPhase;
    const persisted = persistSessionMeta(true, true);
    clearSessionState(nextPhase);
    const stopGen = scanGeneration;
    if (nextPhase === 'submitted') render();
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
    if (scanGeneration !== stopGen) return;
    await persisted;
    if (!silent && !sessionActive && phase === nextPhase)
      onStatus('Stopped. ApplyZen is inactive on this page.');
    render();
  }

  async function suspendForCollapse() {
    if (sessionActive) {
      await persistSessionMeta(true, false);
      if (allQuestions.length) await saveAiLedger(aiPageKey()).catch(() => {});
    }
  }

  async function runAutofill(automatic = false) {
    if (!sessionActive || activeTabId === undefined || isBusy() || (automatic && !settings.autoFillEnabled))
      return;
    if (phase === 'submitting' || phase === 'submitted' || phase === 'unconfirmed') return;
    const generation = scanGeneration;
    const navGen = navigationGeneration;
    savedState = await load();
    answers = await approvedAnswers();
    rebuildPlan();
    if (generation !== scanGeneration || navGen !== navigationGeneration || !sessionActive) return;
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
              getOriginal,
              {
                preferredDocId:
                  resumeOverrides.get(item.key) ||
                  (resumeChoice && resumeChoice.identity === primaryFrame(frameResults)?.application?.identity
                    ? resumeChoice.id
                    : undefined),
                context: {
                  jobTitle: primaryFrame(frameResults)?.optionalContext?.jobTitle,
                  jobDescription: primaryFrame(frameResults)?.optionalContext?.descriptionPreview
                }
              }
            ).catch(() => undefined));
          if (!choice) {
            outcomes.set(item.key, {
              ok: false,
              byApplyZen: true,
              value: item.value,
              missingOriginal: true,
              uploadStage: 'manual-required',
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
        if (generation !== scanGeneration || navGen !== navigationGeneration || !sessionActive) return;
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
        if (generation !== scanGeneration || navGen !== navigationGeneration || !sessionActive) return;
        if (!res?.ok || !Array.isArray(res.results)) {
          for (const file of payload.filter((p) => p.file))
            outcomes.set(file.key, {
              value: file.value,
              ok: false,
              byApplyZen: true,
              uploadStage: 'manual-required',
              reason: 'No reply from the page. Check the file picker and attach manually if necessary.'
            });
          continue;
        }
        for (const r of res.results) {
          const sent = selected.find((p) => p.key === r.key);
          if (sent) {
            outcomes.set(r.key, {
              value: r.ok ? sent.matchedOption || sent.value : sent.value,
              ok: r.ok,
              reason: r.reason,
              uploadStage: r.uploadStage,
              byApplyZen: true,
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

  function waitForReceipt(attempted: boolean) {
    cancelPendingAi();
    clearNavTimer();
    submissionAttempted = attempted;
    phase = 'submitting';
    lastActionNote = '';
    onStatus('');
    render();
    if (attempted) navTimer = setTimeout(() => {
      if (phase !== 'submitting') return;
      void markApplicationSession(activeSessionId, 'pending', []);
      waitForReceipt(false);
    }, 250);
    else navTimer = setTimeout(() => {
      if (phase !== 'submitting') return;
      phase = 'unconfirmed';
      lastSubmissionOutcome = { status: 'unconfirmed', evidence: ['No explicit application confirmation was detected.'] };
      void markApplicationSession(activeSessionId, 'unconfirmed', lastSubmissionOutcome.evidence);
      render();
    }, 4250);
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg?.type === 'applypilot:draft-inserted' && sessionActive && msg.sessionId === activeSessionId &&
        sender.tab?.id === activeTabId && sender.frameId === fieldFrameMap.get(msg.key)) {
      const q = allQuestions.find(q => q.controlKey === msg.key && q.documentId === msg.documentId);
      const draft = aiSuggestions.get(msg.key)?.result;
      if (q && draft && !('validationError' in draft) && draft.proposedAnswer)
        learning.recordGeneratedAnswer(q.originalText, draft.proposedAnswer, draft.supportingEvidenceIds, msg.key);
    }
    if (
      msg?.type === 'applypilot:website-step-nav' &&
      sessionActive &&
      msg.sessionId === activeSessionId &&
      sender.tab?.id === activeTabId
    ) {
      if (allQuestions.length && currentPage) void saveAiLedger(currentPage).catch(() => {});
      navigationGeneration++;
      cancelPendingAi();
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
      if (phase !== 'submitting') {
        navigationGeneration++;
        lastSubmissionOutcome = { status: 'none', evidence: [] };
        queueSessionSnapshot(msg.submitted ? 'pending' : 'attempted', true);
      } else if (msg.submitted) void markApplicationSession(activeSessionId, 'pending', []);
      waitForReceipt(!msg.submitted);
      void persistSessionMeta();
    }
    if (msg?.type === 'applypilot:website-invalid' && sessionActive && phase === 'submitting' &&
        submissionAttempted && msg.sessionId === activeSessionId && sender.tab?.id === activeTabId) {
      clearNavTimer();
      phase = 'validation-failed';
      lastActionNote = 'Fix the highlighted fields before submitting.';
      onStatus(lastActionNote);
      void markApplicationSession(activeSessionId, 'failed', ['Browser validation blocked submission.']);
      render();
    }
    if (msg?.type === 'applypilot:extraction-update' && msg.result) {
      if (!sessionActive || msg.sessionId !== activeSessionId || sender.tab?.id !== activeTabId) return;
      const fId = sender.frameId ?? msg.frameId ?? 0;
      const frame = msg.result as UniversalExtractionResult;
      if (frame.application?.identity === frameResults.get(fId)?.application?.identity) {
        const edits = new Set<string>(msg.userEdits || []);
        for (const key of edits) {
          userEditedKeys.add(key);
          validationErrors.delete(key);
          if (outcomes.get(key)?.ok === false) outcomes.delete(key);
        }
        if (edits.size) learning.observe(frame.questions.filter(q => q.controlKey && edits.has(q.controlKey)),
          application(), 'website', edits);
      }
      if (frame.application && Array.isArray(msg.editedKeys) && fId === primaryFrame(frameResults)?.diagnostics.frameId) {
        for (const q of frame.questions) {
          if (!q.controlKey || !msg.editedKeys.includes(q.controlKey) || q.isConsent) continue;
          const key = suppliedFact(q.originalText);
          if (!key || frame.questions.filter(other => suppliedFact(other.originalText) === key).length !== 1) continue;
          if (websiteContext?.identity !== frame.application.identity) websiteContext = { identity: frame.application.identity, facts: {} };
          const value = (q.currentValue || '').trim().slice(0, 300);
          if (value) websiteContext.facts[key] = value;
          else delete websiteContext.facts[key];
          void persistSessionMeta();
        }
      }
      if (isBusy() && !msg.beforeSubmit && !['verified', 'failed'].includes(frame.submissionOutcome?.status || '')) {
        pendingUpdates.set(fId, msg.result as UniversalExtractionResult);
        return;
      }
      adoptFrameResult(fId, msg.result as UniversalExtractionResult);
      mergeFrameResults();
      if (!sessionActive || phase === 'submitting' || phase === 'unconfirmed' || phase === 'submission-failed') {
        render();
        return;
      }
      rebuildPlan();
      const current = eligibleAiQuestions();
      for (const [key, old] of aiSuggestions) {
        const entry = current.find(e => e.item.key === key);
        if (!entry || (aiCacheKey(old.request) !== aiCacheKey(entry.request) &&
            requestedRows.get(key) !== config?.revision + ':' + aiCacheKey(entry.request))) {
          if (aiApproved.has(key)) continue;
          aiSuggestions.delete(key);
          aiReviewDrafts.delete(key);
        }
      }
      void restoreAiPage();
      render();
      scheduleAutoFill();
    }
    if (
      msg?.type === 'applypilot:session-navigated' &&
      msg.sessionId === activeSessionId &&
      sender.tab?.id === activeTabId
    ) {
      if (allQuestions.length && currentPage) void saveAiLedger(currentPage).catch(() => {});
      navigationGeneration++;
      cancelPendingAi();
      attempted.clear();
      activeTabUrl = msg.toUrl || activeTabUrl;
      if (phase === 'active') phase = 'navigating';
      void rescanActiveTab();
    }
    if (
      msg?.type === 'applypilot:step-navigation-complete' &&
      msg.tabId === activeTabId &&
      msg.sessionId === activeSessionId &&
      sessionActive
    ) {
      const targetUrl = String(msg.url || activeTabUrl);
      const tKey = `${msg.sessionId}:${targetUrl}:${msg.isFinalSubmission ? '1' : '0'}`;
      if (tKey === lastTransitionKey && Date.now() - lastTransitionAt < 400) return;
      lastTransitionKey = tKey;
      lastTransitionAt = Date.now();
      clearNavTimer();
      cancelPendingAi();
      const prevKey = currentPage;
      const hadQuestions = allQuestions.length > 0;
      const flush = prevKey && hadQuestions ? saveAiLedger(prevKey).catch(() => {}) : Promise.resolve();
      reloadPendingUrl = '';
      activeTabUrl = targetUrl;
      void flush.then(() => {
        attempted.clear();
        outcomes.clear();
        resumeOverrides.clear();
        drafts.clear();
        validationErrors.clear();
        if (msg.isFinalSubmission || phase === 'submitting' || phase === 'unconfirmed') {
          void startScan({ keepPhase: 'submitting', isStepTransition: true });
        } else {
          void startScan({ keepPhase: 'active', isStepTransition: true });
        }
      });
    }
  });

  chrome.tabs.onUpdated.addListener((id, change, tab) => {
    if (id !== activeTabId || !sessionActive) return;
    if (change.url) {
      const sameOrigin = urlOrigin(change.url) === urlOrigin(activeTabUrl);
      if (sameOrigin && change.url !== activeTabUrl) {
        if (allQuestions.length && currentPage) void saveAiLedger(currentPage).catch(() => {});
        navigationGeneration++;
        cancelPendingAi();
        activeTabUrl = change.url;
        attempted.clear();
        if (!change.status) {
          // pushState and replaceState need not produce a DOM mutation or popstate.
          void rescanActiveTab();
        }
      }
    }
    if (change.status === 'loading' && phase !== 'navigating' && phase !== 'submitting') {
      if (allQuestions.length && currentPage) void saveAiLedger(currentPage).catch(() => {});
      navigationGeneration++;
      cancelPendingAi();
      reloadPendingUrl = activeTabUrl;
      phase = 'navigating';
      onStatus('Checking the next page…');
      render();
    }
    if (
      change.status === 'complete' &&
      (reloadPendingUrl ||
        phase === 'navigating' ||
        (!!tab.url && tab.url !== activeTabUrl && urlOrigin(tab.url) === urlOrigin(activeTabUrl)))
    ) {
      const prior = reloadPendingUrl || activeTabUrl;
      reloadPendingUrl = '';
      const nextUrl = tab.url || '';
      const sameOrigin = !!nextUrl && urlOrigin(nextUrl) === urlOrigin(prior);
      if (sameOrigin) {
        const tKey = `${activeSessionId}:${nextUrl}:${phase === 'submitting' ? '1' : '0'}`;
        if (tKey === lastTransitionKey && Date.now() - lastTransitionAt < 400) return;
        lastTransitionKey = tKey;
        lastTransitionAt = Date.now();
        activeTabUrl = nextUrl;
        void startScan({
          keepPhase: phase === 'submitting' ? 'submitting' : 'active',
          isStepTransition: true
        });
      } else if (nextUrl) {
        void stopScan(true, 'stopped');
        onStatus('Navigated to a different site — click the ApplyZen toolbar icon to continue there.');
      }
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
      const target = changes.applypilotActivation.newValue as
        | { tabId: number; windowId?: number }
        | undefined;
      if (target?.tabId !== undefined && (target.tabId !== activeTabId || !sessionActive)) {
        void panelWindow.then((id) => {
          if (target.windowId !== undefined && target.windowId !== id) return;
          ctx.targetTabId = target.tabId;
          void startScan({ automatic: true });
        });
      }
    }
    if (area === 'session' && changes.applypilotAiPageLedger && sessionActive && currentPage) {
      const next = changes.applypilotAiPageLedger.newValue as Record<string, PageReview> | undefined;
      const entry = next?.[currentPage];
      if (entry && entry.senderId && entry.senderId !== instanceId) {
        void restoreAiPage(true);
      }
    }
    if (area === 'session' && changes.applypilotSessionMeta && sessionActive) {
      const next = changes.applypilotSessionMeta.newValue as SessionMeta | undefined;
      if (
        next &&
        next.senderId &&
        next.senderId !== instanceId &&
        next.tabId === activeTabId &&
        next.stopped
      ) {
        clearSessionState('stopped');
        render();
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
        .catch(() => onStatus('Could not refresh settings. Reopen ApplyZen.'));
    }
    if (changes.applypilotAiVault) {
      aiSuggestions.clear();
      clearAiCache();
      void refreshConfig();
    }
    if ((changes.candidate || changes.approvedAnswers) && sessionActive) {
      aiSuggestions.clear();
      void Promise.all([load(), approvedAnswers()])
        .then(([s, a]) => {
          if (!sessionActive) return;
          savedState = s;
          answers = a;
          syncPage();
          if (isBusy()) return;
          rebuildPlan();
          render();
          scheduleAutoFill();
        })
        .catch(() => {
          void stopScan(true).then(() =>
            onStatus('Profile storage unavailable. Check your saved data and retry.')
          );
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
    void startScan({ automatic: true });
  } else {
    render();
  }

  return {
    scan: (tabIdOverride?: number) => {
      if (tabIdOverride !== undefined) ctx.targetTabId = tabIdOverride;
      return startScan();
    },
    stop: () => stopScan(),
    prepareForDataDeletion: async () => {
      await stopScan(true);
      if (sessionSnapshotTimer) {
        clearTimeout(sessionSnapshotTimer);
        sessionSnapshotTimer = undefined;
      }
      await aiLedgerWrite;
      await waitForApplicationSessionWrites();
      const keys = Object.keys(await chrome.storage.session.get()).filter((k) =>
        k.startsWith('applypilotTab:') || k.startsWith('applyzenCompleted:') || k.startsWith('applypilotStep:')
      );
      await chrome.storage.session?.remove(['applypilotAiPageLedger', 'applypilotSessionMeta', 'applypilotActivation', ...keys]);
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
    getPhase: () => phase,
    refresh: () => {
      loadDashboardSummary();
      rebuildPlan();
      render();
    }
  };
}
