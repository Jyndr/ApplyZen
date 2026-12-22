import type { ApplicationContext } from './answer-memory';
import type { CanonicalField, DetectedField } from './fields';
import type { WidgetAdapter } from './widgets';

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
  wordLimit?: number;
  charLimit?: number;
}

export interface QuestionSubField {
  label: string;
  questionType: QuestionType;
  controlKey?: string;
  options?: string[];
  required: RequiredStatus;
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
  /** Optional interpreted fields compatible with existing matching & autofill pipeline. */
  detectedFields: DetectedField[];
  diagnostics: ExtractionDiagnostics;
  optionalContext?: {
    portalLabel: string;
    jobTitle: string;
    company: string;
    descriptionPreview: string;
    pageKind: 'listing' | 'application' | 'unknown';
    applyCtaText: string;
  };
}
