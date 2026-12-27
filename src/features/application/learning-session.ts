import { HARD_SENSITIVE_RE } from '../../ai/security';
import { isAcademicIdentifier } from '../../core/questions/application-facts';
import { contactMeaning, inferDefaultScope, questionMeaning, type ApplicationContext } from '../../core/answers/answer-memory';
import type { ReuseScope } from '../../core/answers/retrieval';
import type { UniversalQuestion } from '../../core/questions/question-model';

export type LearnedAnswer = {
  key: string;
  question: string;
  controlType: string;
  options: string[];
  value: string;
  /** Original AI-generated answer (if this field was drafted by AI). */
  generatedAnswer?: string;
  /** True when the final submitted/approved answer differs from the AI draft. */
  userEdited?: boolean;
  /** Evidence IDs cited by the AI draft, if any. */
  evidenceIds?: string[];
  /** Provenance distinguishing manual entries, approved AI drafts, and edited AI drafts. */
  provenance?: 'user-provided' | 'ai-generated-and-user-approved' | 'user-edited-ai-answer';
  context: ApplicationContext;
  scope: ReuseScope;
  source: 'website' | 'extension' | 'correction';
  canonical?: string;
  /** Timestamp when observed on the form. */
  observedAt?: string;
};
const PRIVATE_RE =
  /\b(?:password|passcode|otp|one.time|verification|security code|captcha|credit card|debit card|cvv|bank account|routing number|social security|ssn|national id|tax id|passport|date of birth|birth date|disability|ethnicity|sexual orientation|veteran status|api key|access token|secret)\b/i;
const norm = (v: string) => v.trim().replace(/\s+/g, ' ');

export type ObservedAiMeta = {
  generatedAnswer?: string;
  evidenceIds?: string[];
};

/** Lives only for an explicitly activated scan. Baselines exclude pre-existing page values. */
export class LearningSession {
  private seen = new Map<string, string>();
  private learned = new Map<string, LearnedAnswer>();
  private aiMeta = new Map<string, ObservedAiMeta>();

  recordGeneratedAnswer(questionText: string, generatedAnswer: string, evidenceIds: string[] = [], targetKey?: string) {
    const clean = norm(generatedAnswer);
    if (!clean) return;
    this.aiMeta.set(targetKey || questionMeaning(questionText), {
      generatedAnswer: clean,
      evidenceIds: [...evidenceIds]
    });
  }

  observe(
    questions: UniversalQuestion[],
    context: ApplicationContext,
    source: 'website' | 'extension' = 'website',
    edited?: ReadonlySet<string>
  ) {
    for (const q of questions) {
      if (
        !q.controlKey ||
        q.isConsent ||
        (q.canonical !== 'whatsapp' && /\bwhats\s*app\b/i.test(q.originalText + ' ' + q.instructions)) ||
        HARD_SENSITIVE_RE.test(q.originalText) ||
        isAcademicIdentifier(q.originalText) ||
        q.questionType === 'file' ||
        q.questionType === 'unknown' ||
        PRIVATE_RE.test(q.originalText + ' ' + q.controlType + ' ' + q.normalizedText)
      )
        continue;
      const meaning = questionMeaning(q.originalText);
      const key = JSON.stringify([context.identity, q.frameId, q.sectionContext, q.controlKey, meaning]);
      const value = norm(q.currentValue || '');
      const previous = this.seen.get(key);
      this.seen.set(key, value);
      // A concurrent fill readback may already have seen this value while
      // the trusted input event was still debouncing in the content script.
      if (!edited?.has(q.controlKey) && (previous === undefined || previous === value)) continue;
      // Keep a baseline for scripted defaults, never offer them for learning.
      if (!value || value === 'false' || (edited && !edited.has(q.controlKey))) {
        this.learned.delete(key);
        continue;
      }
      const old = this.learned.get(key);
      const ai = this.aiMeta.get(q.controlKey) || this.aiMeta.get(meaning);
      const generatedAnswer = old?.generatedAnswer ?? ai?.generatedAnswer;
      const evidenceIds = old?.evidenceIds ?? ai?.evidenceIds;
      const userEdited = generatedAnswer !== undefined ? norm(generatedAnswer) !== value : false;
      const provenance: LearnedAnswer['provenance'] =
        generatedAnswer !== undefined
          ? userEdited
            ? 'user-edited-ai-answer'
            : 'ai-generated-and-user-approved'
          : 'user-provided';
      this.learned.set(key, {
        key,
        question: q.canonical === 'whatsapp' && contactMeaning(q.originalText) !== 'whatsapp-number'
          ? 'WhatsApp number' : q.originalText,
        controlType: q.questionType,
        options: q.options,
        value,
        ...(generatedAnswer !== undefined ? { generatedAnswer } : {}),
        ...(generatedAnswer !== undefined ? { userEdited } : {}),
        ...(evidenceIds?.length ? { evidenceIds } : {}),
        provenance,
        context,
        scope: old?.scope || inferDefaultScope(q.originalText, q.canonical),
        source: old?.source === 'extension' && source === 'website' ? 'correction' : source,
        canonical: q.canonical,
        observedAt: new Date().toISOString()
      });
    }
  }
  websiteAnswer(q: UniversalQuestion, context: ApplicationContext) {
    const key = JSON.stringify([context.identity, q.frameId, q.sectionContext, q.controlKey, questionMeaning(q.originalText)]);
    const answer = this.learned.get(key);
    return answer && answer.source !== 'extension' ? answer.value : undefined;
  }
  values() {
    return [...this.learned.values()];
  }
  clear() {
    this.seen.clear();
    this.learned.clear();
    this.aiMeta.clear();
  }
}
