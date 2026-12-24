import { inferDefaultScope, questionMeaning, type ApplicationContext } from '../../core/answers/answer-memory';
import type { ReuseScope } from '../../core/answers/retrieval';
import type { UniversalQuestion } from '../../core/questions/question-model';

export type LearnedAnswer = {
  key: string;
  question: string;
  controlType: string;
  options: string[];
  value: string;
  context: ApplicationContext;
  scope: ReuseScope;
  source: 'website' | 'extension' | 'correction';
  canonical?: string;
};
const PRIVATE_RE =
  /\b(?:password|passcode|otp|one.time|verification|security code|captcha|credit card|debit card|cvv|bank account|routing number|social security|ssn|national id|tax id|passport|date of birth|birth date|disability|ethnicity|sexual orientation|veteran status|api key|access token|secret)\b/i;
const norm = (v: string) => v.trim().replace(/\s+/g, ' ');

/** Lives only for an explicitly activated scan. Baselines exclude pre-existing page values. */
export class LearningSession {
  private seen = new Map<string, string>();
  private learned = new Map<string, LearnedAnswer>();
  observe(
    questions: UniversalQuestion[],
    context: ApplicationContext,
    source: 'website' | 'extension' = 'website'
  ) {
    for (const q of questions) {
      if (
        !q.controlKey ||
        q.isConsent ||
        q.questionType === 'file' ||
        q.questionType === 'unknown' ||
        PRIVATE_RE.test(q.originalText + ' ' + q.controlType + ' ' + q.normalizedText)
      )
        continue;
      const key =
        questionMeaning(q.originalText) + '|' + q.questionType + '|' + (context.company || '').toLowerCase();
      const value = norm(q.currentValue || '');
      const previous = this.seen.get(key);
      this.seen.set(key, value);
      if (previous === undefined || previous === value) continue;
      if (!value || value === 'false') {
        this.learned.delete(key);
        continue;
      }
      const old = this.learned.get(key);
      this.learned.set(key, {
        key,
        question: q.originalText,
        controlType: q.questionType,
        options: q.options,
        value,
        context,
        scope: old?.scope || inferDefaultScope(q.originalText, q.canonical),
        source: old?.source === 'extension' && source === 'website' ? 'correction' : source,
        canonical: q.canonical
      });
    }
  }
  values() {
    return [...this.learned.values()];
  }
  clear() {
    this.seen.clear();
    this.learned.clear();
  }
}
