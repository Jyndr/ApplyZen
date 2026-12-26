import { evidenceScope } from '../../ai/answer-context';
import { applicationFact } from '../../core/questions/application-facts';

export type ContextFact = 'positionApplied' | 'workPreference' | 'availability';
export type WebsiteFacts = Partial<Record<ContextFact, string>>;

export function suppliedFact(question: string): ContextFact | undefined {
  const kind = applicationFact(question);
  if (kind === 'positionApplied' || kind === 'workPreference' || kind === 'availability') return kind;
}

export function requiredFacts(question: string): ContextFact[] {
  if (suppliedFact(question)) return [];
  const facts: ContextFact[] = [];
  if (evidenceScope(question) === 'fit' || /\b(?:this|selected|chosen) (?:role|position)\b/i.test(question))
    facts.push('positionApplied');
  if (/\b(?:(?:preferred|chosen|selected|that|this) work (?:mode|arrangement)|work (?:mode|arrangement) you (?:chose|selected|prefer))\b/i.test(question)) facts.push('workPreference');
  if (/\b(?:(?:that|your|selected|this) start date|your (?:joining timeline|availability))\b/i.test(question)) facts.push('availability');
  return facts;
}
