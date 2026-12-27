import type { ApplicationContext } from '../answers/answer-memory';
import type { WidgetAdapter } from '../questions/widget-model';
import type { CanonicalField, DetectedField } from './field-classifier';

export type QuestionType =
  | 'text'
  | 'textarea'
  | 'email'
  | 'phone'
  | 'url'
  | 'number'
  | 'date'
  | 'month'
  | 'time'
  | 'select'
  | 'combobox'
  | 'radio'
  | 'checkbox'
  | 'checkbox-group'
  | 'rating-scale'
  | 'matrix'
  | 'file'
  | 'composite-date'
  | 'contenteditable'
  | 'open-prompt'
  | 'unknown';

export type RequiredStatus = 'required' | 'optional' | 'unknown';

export type ExtractionStrategy =
  | 'explicit-association'
  | 'structural-association'
  | 'spatial-association'
  | 'grouped-extraction'
  | 'text-fallback';

/** Categorical certainty grounded in extraction evidence — never an invented probability. */
export type ExtractionCertainty = 'clear' | 'uncertain' | 'unresolved';

export type AutofillCompatibility =
  | 'supported'
  | 'widget-adapter'
  | 'manual-copy'
  | 'file-manual'
  | 'unsupported'
  | 'no-control';

export interface ApplicationRegionInfo {
  id: string;
  label: string;
  kind: 'dialog' | 'form' | 'main' | 'document';
  controlCount: number;
  isActive: boolean;
}

export type ActionCategory = 'next' | 'continue' | 'review' | 'back' | 'submit' | 'save' | 'ambiguous';

export interface ApplicationAction {
  id: string;
  key: string;
  label: string;
  category: ActionCategory;
  regionId: string;
  frameId: number;
  documentId: string;
  enabled: boolean;
  disabledReason?: string;
  evidence: string[];
  isFinalSubmission: boolean;
  isNavigation: boolean;
}

export interface ValidationIssue {
  id: string;
  fieldKey?: string;
  questionLabel?: string;
  message: string;
  source: 'native' | 'aria' | 'dom-alert' | 'nearby-text';
}

export interface SubmissionOutcome {
  status: 'verified' | 'unconfirmed' | 'failed' | 'none';
  evidence: string[];
  referenceNumber?: string;
  message?: string;
  formReplaced?: boolean;
  validationBlocked?: boolean;
}

export interface ApplicationHistoryEntry {
  id: string;
  title: string;
  company: string;
  origin: string;
  submittedAt: string;
  referenceNumber?: string;
  status: 'verified' | 'unconfirmed';
}

export interface QuestionValidation {
  pattern?: string;
  min?: string;
  max?: string;
  step?: string;
  accept?: string;
  inputMode?: string;
}

export interface QuestionLimits {
  maxLength?: number;
  minLength?: number;
  minWords?: number;
  wordLimit?: number;
  charLimit?: number;
  minSelect?: number;
  maxSelect?: number;
  exactSelect?: number;
  selectAll?: boolean;
}

export interface QuestionSubField {
  label: string;
  questionType: QuestionType;
  controlKey?: string;
  options?: string[];
  required: RequiredStatus;
  currentValue?: string;
}

/**
 * Serializable, website-independent representation of a discovered question.
 * DOM Element references never appear here; they stay in a separate in-memory locator map.
 */
export interface UniversalQuestion {
  id: string;
  order: number;
  originalText: string;
  normalizedText: string;
  questionType: QuestionType;
  options: string[];
  required: RequiredStatus;
  multiple?: boolean;
  isConsent?: boolean;
  instructions: string;
  sectionContext: string;
  validation: QuestionValidation;
  limits: QuestionLimits;
  hasControl: boolean;
  controlTag?: string;
  controlType?: string;
  controlRole?: string;
  controlKey?: string;
  widgetAdapter?: WidgetAdapter;
  frameId: number;
  frameUrl: string;
  documentId: string;
  strategies: ExtractionStrategy[];
  evidence: string[];
  certainty: ExtractionCertainty;
  uploadStage?: import('../answers/answer-resolver').UploadStage;
  answerState: 'empty' | 'has-value' | 'unknown';
  currentValue?: string;
  autofillStatus: AutofillCompatibility;
  subFields?: QuestionSubField[];
  isRepeatedGroup?: boolean;
  repeatIndex?: number;
  canonical?: CanonicalField;
  uncertainCandidates?: string[];
}

export interface ExtractionDiagnostics {
  frameId: number;
  frameOrigin: string;
  documentTitle: string;
  durationMs: number;
  nativeControlsDiscovered: number;
  customControlsDiscovered: number;
  shadowRootsTraversed: number;
  sensitiveControlsExcluded: number;
  candidatesIdentified: number;
  strategiesUsed: ExtractionStrategy[];
  duplicatesMerged: number;
  unresolvedControls: number;
  textFallbackCandidates: number;
  inaccessibleComponents: string[];
  limitations: string[];
  incrementalRescans: number;
  lastScanMode: 'full' | 'incremental';
}

export interface UniversalExtractionResult {
  sessionId: string;
  application?: ApplicationContext;
  url: string;
  title: string;
  extractedAt: string;
  questions: UniversalQuestion[];
  /** Strategy E candidates without detected controls, kept strictly separate from confident questions. */
  textCandidates: UniversalQuestion[];
  /** Safe metadata for sensitive controls (values are never read). */
  sensitiveMeta?: Array<{ label: string; kind: 'password' | 'verification' }>;
  /** Optional interpreted fields compatible with existing matching & autofill pipeline. */
  detectedFields: DetectedField[];
  /** Active application region detected via general frontend evidence. */
  activeRegion?: ApplicationRegionInfo;
  /** All competing interactive application regions when multiple exist. */
  regions?: ApplicationRegionInfo[];
  /** Semantically classified application navigation/submission actions. */
  actions?: ApplicationAction[];
  /** Visible validation errors mapped to questions where possible. */
  validationIssues?: ValidationIssue[];
  /** Conservative evidence-based submission verification result. */
  submissionOutcome?: SubmissionOutcome;
  diagnostics: ExtractionDiagnostics;
  optionalContext?: {
    prohibitsAi?: boolean;
    portalLabel: string;
    jobTitle: string;
    company: string;
    descriptionPreview: string;
    pageKind: 'listing' | 'application' | 'unknown';
    applyCtaText: string;
  };
}
