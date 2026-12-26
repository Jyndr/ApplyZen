import { type AiRequest, type AiResult } from '../../ai/answer-assistance';
import { type AiStatus } from '../../ai/client';
import { redactSecrets } from '../../ai/security';
import { type FillPlanItem } from '../../core/answers/answer-resolver';
import type { DetectedField } from '../../core/questions/field-classifier';
import type {
  ApplicationAction,
  ApplicationRegionInfo,
  ExtractionDiagnostics,
  UniversalExtractionResult,
  UniversalQuestion,
  ValidationIssue
} from '../../core/questions/question-model';
import { type PageReview } from '../../storage/page-review';
import { type FillOutcome } from './page-plan';

function sanitized(text: string) {
  return redactSecrets(text)
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, '[email]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[phone]')
    .replace(/\b\d+\s+[\w .-]{1,60}\b(?:street|road|lane|drive|avenue|st|rd|ave|ln)\b/gi, '[address]');
}

interface DiagnosticsInput {
  frameResults: ReadonlyMap<number, UniversalExtractionResult>;
  activeSessionId: string;
  pageId: string;
  config?: AiStatus;
  usage?: PageReview['usage'];
  attempts: number;
  aiStatus: string;
  candidates: Array<{ request?: AiRequest; q: UniversalQuestion; reason?: string }>;
  aiApproved: ReadonlySet<string>;
  outcomes: ReadonlyMap<string, FillOutcome>;
  activeRegionInfo?: ApplicationRegionInfo;
  allActions: ApplicationAction[];
  allValidationIssues: ValidationIssue[];
  allQuestions: UniversalQuestion[];
  plan: FillPlanItem[];
  allDetectedFields: DetectedField[];
  allTextCandidates: UniversalQuestion[];
  ragSummary?: {
    structuredHits: number;
    keywordHits: number;
    semanticHits: number;
    dedupedCount: number;
    cacheHits: number;
    excludedForeignOrStale: number;
  };
  aiSuggestions?: ReadonlyMap<string, { request: AiRequest; result: AiResult }>;
}
export function renderDiagnostics({
  frameResults,
  activeSessionId,
  pageId,
  config,
  usage,
  attempts,
  aiStatus,
  candidates,
  aiApproved,
  outcomes,
  activeRegionInfo,
  allActions,
  allValidationIssues,
  allQuestions,
  plan,
  allDetectedFields,
  allTextCandidates,
  ragSummary,
  aiSuggestions
}: DiagnosticsInput) {
  const details = document.createElement('details');
  details.id = 'diagnostics-panel';
  details.className = 'ux-diagnostics';
  const summary = document.createElement('summary');
  summary.textContent = 'Developer diagnostics';
  details.append(summary);

  const body = document.createElement('div');
  body.className = 'ux-diag-body';
  const list: ExtractionDiagnostics[] = [...frameResults.values()].map((r) => r.diagnostics);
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
  const strategies = [...new Set(list.flatMap((d) => d.strategiesUsed))];
  const inaccessible = [...new Set(list.flatMap((d) => d.inaccessibleComponents))];
  const limitations = [...new Set(list.flatMap((d) => d.limitations))];

  const dl = document.createElement('dl');
  dl.className = 'ux-diag-grid';

  const resolved = plan.filter(
    (p) =>
      !aiApproved.has(p.key) &&
      (p.status === 'ready' ||
        p.status === 'filled' ||
        (p.status === 'existing' && !!outcomes.get(p.key)?.ok))
  ).length;
  const qcNotes: string[] = [];
  let qcRepairedCount = 0;
  if (aiSuggestions) {
    for (const s of aiSuggestions.values()) {
      if ('validationError' in s.result) {
        qcNotes.push(s.result.validationError);
      } else {
        if (s.result.qcRepaired) qcRepairedCount++;
        if (s.result.qcNotes?.length) qcNotes.push(...s.result.qcNotes);
        if (s.result.diagnosticMessage && !s.result.proposedAnswer) qcNotes.push(s.result.diagnosticMessage);
      }
    }
  }
  for (const [k, v] of [
    ['Session', activeSessionId],
    ['Page', pageId],
    ['Logical questions', String(allQuestions.length)],
    ['Deterministically resolved', String(resolved)],
    ['Unresolved', String(allQuestions.filter((q) => q.answerState !== 'has-value').length)],
    ['AI eligible', String(candidates.filter((c) => c.request).length)],
    [
      'Hybrid RAG',
      ragSummary
        ? `structured=${ragSummary.structuredHits} keyword=${ragSummary.keywordHits} semantic=${ragSummary.semanticHits} deduped=${ragSummary.dedupedCount} cacheHits=${ragSummary.cacheHits} filtered=${ragSummary.excludedForeignOrStale}`
        : 'Not run'
    ],
    [
      'Internal QC',
      qcRepairedCount || qcNotes.length
        ? `repaired=${qcRepairedCount}${qcNotes.length ? ' · ' + qcNotes.slice(0, 6).join(' | ') : ''}`
        : 'Clean'
    ],
    ['Generation attempts', String(attempts)],
    ['Provider / model', config?.configured ? config.provider + ' / ' + config.model : 'None'],
    ['Latency', usage ? usage.latencyMs + ' ms' : 'Unavailable'],
    ['Tokens in / out', usage ? usage.inputTokens + ' / ' + usage.outputTokens : 'Unavailable'],
    ['AI status', aiStatus],
    [
      'Excluded',
      candidates
        .filter((c) => !c.request)
        .map((c) => 'Q' + (c.q.order + 1) + ' — ' + c.reason)
        .join(' · ') || 'None'
    ],
    ['Active region', activeRegionInfo ? `${activeRegionInfo.label} (${activeRegionInfo.kind})` : 'document'],
    ['Frames scanned', String(list.length)],
    ['Controls', `${totalNative} native · ${totalCustom} custom`],
    ['Open Shadow DOM', String(totalShadows)],
    ['Sensitive excluded', String(totalSensitive)],
    ['Candidates / merged', `${totalCandidates} / ${totalMerged}`],
    [
      'Actions discovered',
      allActions.map((a) => `${a.label} [${a.category}${a.enabled ? '' : ':disabled'}]`).join(', ') || 'none'
    ],
    ['Validation issues', String(allValidationIssues.length)],
    ['Strategies', strategies.join(', ') || 'none'],
    ['Unresolved / text fallback', `${totalUnresolved} / ${totalTextFallback}`],
    ['Inaccessible', inaccessible.length ? inaccessible.join('; ') : 'none'],
    ['Duration', `${totalDuration} ms`]
  ] as Array<[string, string]>) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = sanitized(v);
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
      const item = q.controlKey ? plan.find((p) => p.key === q.controlKey) : undefined;
      const field = q.controlKey ? allDetectedFields.find((f) => f.key === q.controlKey) : undefined;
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
      li.textContent = sanitized(
        [
          `Q${q.order + 1} type=${q.questionType} options=${q.options.length}`,
          `req=${q.required}${limParts.length ? ` constraints=${limParts.join(',')}` : ''}`,
          `intent=${field?.canonical || q.canonical || 'unknown'}`,
          `decision=${item?.decision || 'none'}`,
          `state=${q.answerState}`,
          `strategies=${q.strategies.join(',')}`,
          ...(q.questionType === 'file' ? ['upload=' + (q.uploadStage || out?.uploadStage || 'detected'), out?.reason || ''] : []),
          `verify=[${ver}]`
        ].join(' | ')
      );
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
      li.textContent = sanitized(tc.originalText);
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
      li.textContent = sanitized(l);
      ul.append(li);
    }
    body.append(limTitle, ul);
  }
  details.append(body);
  return details;
}
