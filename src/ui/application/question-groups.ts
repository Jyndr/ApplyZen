import { type AiResult } from '../../ai/answer-assistance';
import { type FillPlanItem, type UploadStage } from '../../core/answers/answer-resolver';
import type { DetectedField } from '../../core/questions/field-classifier';
import type { UniversalQuestion, ValidationIssue } from '../../core/questions/question-model';
import { partialReason } from './answer-controls';

import type { WorkflowPhase } from './application-navigation';
import type { FillOutcome } from './page-plan';
interface GroupInput {
  allQuestions: UniversalQuestion[];
  allDetectedFields: DetectedField[];
  allValidationIssues: ValidationIssue[];
  allSensitiveMeta: Array<{ label: string; kind: 'password' | 'verification' }>;
  phase: WorkflowPhase;
  plan: FillPlanItem[];
  validationErrors: ReadonlyMap<string, string>;
  aiSuggestions: ReadonlyMap<string, { result: AiResult }>;
  aiRejected: ReadonlySet<string>;
  aiApproved: ReadonlySet<string>;
  outcomes?: ReadonlyMap<string, FillOutcome>;
  filling: boolean;
}
export interface ResumeUploadRow {
  label: string;
  note: string;
  stage: UploadStage;
  required?: boolean;
  fileDocId?: string;
  fileName?: string;
  fileKey?: string;
  fileFrameId?: number;
  field?: DetectedField;
  question?: UniversalQuestion;
}
export function groupQuestions({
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
}: GroupInput) {
  const issueByField = new Map<string, string>();
  const generalIssues: ValidationIssue[] = [];
  for (const issue of allValidationIssues) {
    // Avoid painting empty required fields red before the user tries to advance/submit.
    if (issue.source === 'native' && phase !== 'validation-failed' &&
        !allDetectedFields.some(f => f.key === issue.fieldKey && f.existingValue)) continue;
    if (issue.fieldKey) {
      if (!issueByField.has(issue.fieldKey)) issueByField.set(issue.fieldKey, issue.message);
    } else {
      generalIssues.push(issue);
    }
  }

  const completedRows: Array<{ q: UniversalQuestion; item: FillPlanItem }> = [];
  const requiredNeeds: Array<{
    q: UniversalQuestion;
    item: FillPlanItem;
    field: DetectedField;
    serverError?: string;
    partialNote?: string;
  }> = [];
  const optionalNeeds: Array<{
    q: UniversalQuestion;
    item: FillPlanItem;
    field: DetectedField;
    serverError?: string;
    partialNote?: string;
  }> = [];
  let suggested = 0,
    requiredSuggestions = 0;
  const resumeUploadRows: ResumeUploadRow[] = [];
  const manualWebsiteRows: Array<{
    question?: UniversalQuestion;
    label: string;
    note: string;
    required?: boolean;
    fileDocId?: string;
    fileName?: string;
    fileKey?: string;
    fileFrameId?: number;
    copyVal?: string;
  }> = [];

  const seenQuestionIds = new Set<string>();
  for (const q of allQuestions) {
    if (seenQuestionIds.has(q.id)) continue;
    seenQuestionIds.add(q.id);
    const item = q.controlKey ? plan.find((p) => p.key === q.controlKey) : undefined;
    const field = q.controlKey ? allDetectedFields.find((f) => f.key === q.controlKey) : undefined;
    const serverErr = q.controlKey ? issueByField.get(q.controlKey) : undefined;
    const partialNote = partialReason(q);

    if (q.questionType === 'file' && item) {
      if (!serverErr && q.uploadStage === 'upload-completed') {
        completedRows.push({ q, item: { ...item, displayValue: q.currentValue || item.displayValue } });
        continue;
      }
      if (q.uploadStage === 'uploading' || q.uploadStage === 'attached-to-page' ||
          (q.answerState === 'has-value' && !serverErr && q.uploadStage !== 'rejected')) {
        resumeUploadRows.push({ label: q.originalText, question: q, required: q.required === 'required',
          stage: q.uploadStage || 'attached-to-page',
          note: (q.currentValue || item.displayValue || 'File') + ' · Waiting for website confirmation.' });
        continue;
      }
    }

    if (q.questionType !== 'file' && item && !serverErr && !partialNote && (item.status === 'filled' || item.status === 'existing')) {
      completedRows.push({ q, item });
      continue;
    }

    if (
      item &&
      item.status !== 'failed' &&
      aiSuggestions.has(item.key) &&
      !aiRejected.has(item.key) && !aiApproved.has(item.key) &&
      aiSuggestions.get(item.key)?.result.proposedAnswer
    ) {
      suggested++;
      if (q.required === 'required') requiredSuggestions++;
      continue;
    }

    if (q.isConsent || field?.canonical === 'consent') {
      manualWebsiteRows.push({
        question: q,
        label: q.originalText,
        note: serverErr || 'Review and accept on the website',
        required: q.required === 'required'
      });
      continue;
    }

    if (q.questionType === 'file' || field?.type === 'file') {
      const outcome = item ? outcomes?.get(item.key) : undefined;
      if (item?.status === 'ready' && field?.type === 'file' && q.autofillStatus === 'supported' && q.uploadStage !== 'rejected') {
        // Attempted automatically first — surface cleanly as an active Resume upload card, not buried in manual fallback.
        resumeUploadRows.push({
          label: q.originalText,
          note: filling
            ? `Attaching ${item.fileName || 'saved resume'}…`
            : `Selected locally · Ready to attach ${item.fileName || 'saved resume'}`,
          stage: filling ? 'uploading' : 'selected-local',
          required: q.required === 'required',
          fileDocId: item.fileDocId,
          fileName: item.fileName,
          fileKey: filling ? undefined : q.controlKey,
          fileFrameId: q.frameId,
          field,
          question: q
        });
      } else {
        manualWebsiteRows.push({
          question: q,
          label: q.originalText,
          note:
            serverErr || (q.uploadStage === 'rejected' ? 'The website rejected this file.' : '') ||
            (item?.status === 'failed' || item?.note?.startsWith('No compatible')
              ? item.note
              : outcome?.reason
                ? outcome.reason
                : item?.fileDocId
                  ? 'Upload using the page file dialog · Download the saved resume and choose it on the website if the picker is protected.'
                  : 'Upload directly on the website') ||
            'Choose a file on the website',
          required: q.required === 'required' && q.answerState !== 'has-value',
          fileDocId: item?.fileDocId,
          fileName: item?.fileName,
          fileKey:
            q.autofillStatus === 'file-manual' && !item?.note?.startsWith('No compatible')
              ? q.controlKey
              : undefined,
          fileFrameId: q.frameId
        });
      }
      continue;
    }

    if (
      (q.questionType === 'matrix' || q.questionType === 'composite-date') &&
      q.answerState === 'has-value' &&
      !serverErr
    ) {
      completedRows.push({
        q,
        item: {
          key: q.controlKey || q.id,
          label: q.originalText,
          type: q.questionType,
          status: 'existing',
          value: q.currentValue || '',
          displayValue: q.currentValue || '',
          selected: false,
          autoFillEligible: false,
          decision: 'abstain'
        }
      });
      continue;
    }

    if (q.questionType === 'matrix' || q.questionType === 'composite-date' || !field || !item) {
      manualWebsiteRows.push({
        question: q,
        label: q.originalText,
        note: serverErr || partialNote || 'Complete directly on the website',
        required: q.required === 'required' && q.answerState !== 'has-value',
        copyVal: item?.value || undefined
      });
      continue;
    }

    if (field.status === 'unsupported' && !item.value && q.autofillStatus !== 'widget-adapter') {
      manualWebsiteRows.push({
        question: q,
        label: q.originalText,
        note: serverErr || partialNote || 'Select directly on the website',
        required: q.required === 'required' && q.answerState !== 'has-value'
      });
      continue;
    }

    if (
      q.required === 'required' ||
      serverErr ||
      partialNote ||
      item.status === 'failed' ||
      validationErrors.has(item.key)
    ) {
      requiredNeeds.push({ q, item, field, serverError: serverErr, partialNote });
    } else {
      optionalNeeds.push({ q, item, field, serverError: serverErr, partialNote });
    }
  }

  // Prioritize invalid and partially answered fields to the top of Needs your input.
  requiredNeeds.sort(
    (a, b) =>
      Number(!!b.serverError) - Number(!!a.serverError) || Number(!!b.partialNote) - Number(!!a.partialNote)
  );

  for (const sm of allSensitiveMeta) {
    manualWebsiteRows.push({
      label: sm.label,
      note: sm.kind === 'password' ? 'Enter directly on the website' : 'Complete verification on the website'
    });
  }

  const requiredManual = manualWebsiteRows.filter((r) => r.required).length;
  const requiredUploads = resumeUploadRows.filter((r) => r.required).length;
  const partialCount =
    requiredNeeds.filter((r) => !!r.partialNote).length + optionalNeeds.filter((r) => !!r.partialNote).length;
  const invalidCount = requiredNeeds.filter((r) => !!r.serverError || validationErrors.has(r.item.key)).length;
  const totalTrackable =
    suggested +
    completedRows.length +
    requiredNeeds.length +
    optionalNeeds.length +
    resumeUploadRows.length +
    manualWebsiteRows.length;

  return {
    generalIssues,
    completedRows,
    requiredNeeds,
    optionalNeeds,
    suggested,
    requiredSuggestions,
    resumeUploadRows,
    requiredUploads,
    manualWebsiteRows,
    requiredManual,
    partialCount,
    invalidCount,
    totalTrackable
  };
}
