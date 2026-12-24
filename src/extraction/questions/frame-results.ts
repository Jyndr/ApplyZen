import type { DetectedField } from '../../core/questions/field-classifier';
import type {
  ApplicationAction,
  ApplicationRegionInfo,
  UniversalExtractionResult,
  UniversalQuestion,
  ValidationIssue
} from '../../core/questions/question-model';
export function primaryFrame(
  frameResults: ReadonlyMap<number, UniversalExtractionResult>
): UniversalExtractionResult | undefined {
  const entries = [...frameResults.values()];
  if (!entries.length) return undefined;
  return entries.sort(
    (a, b) =>
      b.questions.length - a.questions.length ||
      Number(a.diagnostics.frameId === 0 ? -1 : 1) - Number(b.diagnostics.frameId === 0 ? -1 : 1)
  )[0];
}

export function combineFrames(frameResults: ReadonlyMap<number, UniversalExtractionResult>) {
  const sortedFrames = [...frameResults.entries()].sort(([a], [b]) => a - b);
  const allQuestions: UniversalQuestion[] = [];
  const allTextCandidates: UniversalQuestion[] = [];
  const allSensitiveMeta: Array<{ label: string; kind: 'password' | 'verification' }> = [];
  const allDetectedFields: DetectedField[] = [];
  const allActions: ApplicationAction[] = [];
  const allValidationIssues: ValidationIssue[] = [];
  let allRegions: ApplicationRegionInfo[] = [];
  let activeRegionInfo: ApplicationRegionInfo | undefined;
  const fieldFrameMap = new Map<string, number>();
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
      if (sm.kind === 'verification' && allSensitiveMeta.some((x) => x.kind === 'verification')) continue;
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

  const primary = primaryFrame(frameResults);
  if (primary?.regions?.length) allRegions = primary.regions;
  if (primary?.activeRegion) activeRegionInfo = primary.activeRegion;
  return {
    primary,
    allQuestions,
    allTextCandidates,
    allSensitiveMeta,
    allDetectedFields,
    allActions,
    allValidationIssues,
    allRegions,
    activeRegionInfo,
    fieldFrameMap
  };
}
