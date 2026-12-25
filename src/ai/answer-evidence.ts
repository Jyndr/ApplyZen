import { choiceKey, matchChoice } from '../core/answers/option-matcher';
import { applicationFact, confirmsEmployment } from '../core/questions/application-facts';
import type { AiEvidence, AiRequest } from './answer-assistance';

function referenceKey(id: string) {
  return id
    .trim()
    .toLowerCase()
    .replace(/^\[([^\[\]]+)\]$/, '$1')
    .replace(/\[\s*(\d+)\s*\]/g, '.$1')
    .replace(/\s*([.:])\s*/g, '$1');
}

// Preserve namespaces and indexes. Never infer an ID from answer similarity,
// the order of the batch or evidence assigned to another question.
export function resolveCitations(ids: string[], evidence: AiEvidence[], aliases = new Map<string, string>()) {
  const byId = new Map<string, AiEvidence>();
  for (const item of evidence) {
    if (byId.has(item.id) && byId.get(item.id)!.text !== item.text)
      throw Error('AI response has ambiguous evidence.');
    byId.set(item.id, item);
  }
  const cited = new Set<AiEvidence>();
  for (const id of ids) {
    const exact = byId.get(id);
    if (exact) {
      cited.add(exact);
      continue;
    }
    const key = referenceKey(id);
    const matches = [...byId.values()].filter((e) => referenceKey(e.id) === key || aliases.get(key) === e.id);
    if (matches.length !== 1) throw Error('AI response cites unknown evidence.');
    cited.add(matches[0]);
  }
  return [...cited];
}

export function selectedOptions(value: string, question: AiRequest['question']) {
  const { options, limits } = question;
  const single = matchChoice(options, value);
  const parts = single
    ? [single]
    : value
        .split(/[,;\n]+/)
        .map((part) => part.trim())
        .filter(Boolean);
  const selected = parts.map((part) => {
    const option = matchChoice(options, part);
    if (!option) throw Error('AI response includes an unavailable option.');
    return option;
  });
  if (
    !selected.length ||
    new Set(selected).size !== selected.length ||
    (limits.exactSelect !== undefined && selected.length !== limits.exactSelect) ||
    (limits.minSelect !== undefined && selected.length < limits.minSelect) ||
    (limits.maxSelect !== undefined && selected.length > limits.maxSelect)
  )
    throw Error('AI response violates the selection limit.');
  return selected;
}

function employmentSupport(e: AiEvidence, current: boolean) {
  if (!/^experience\.\d+$/.test(e.id)) return false;
  try {
    return confirmsEmployment(JSON.parse(e.text), current);
  } catch {
    return false;
  }
}

export function supportedChoice(option: string, question: string, cited: AiEvidence[]) {
  const fact = applicationFact(question);
  const key = choiceKey(option);
  if (fact === 'priorExperience' || fact === 'currentEmployment')
    return (
      (key === 'yes' || (fact === 'currentEmployment' && key === 'employed')) &&
      cited.some((e) => employmentSupport(e, fact === 'currentEmployment'))
    );
  if (fact === 'positionApplied') return false;
  const skill = question
    .trim()
    .match(
      /^(?:do you know|are you familiar with|do you have (?:the )?skill(?:s)? (?:in|with)) ([\w.+#-]+)\??$/i
    )?.[1];
  if (skill && key === 'yes')
    return cited.some((e) => /^skills\.\d+$/.test(e.id) && choiceKey(e.text) === choiceKey(skill));
  return cited.some(({ id, text }) => {
    if (fact === 'workPreference' && !/^preferences\.(?:workMode|employment)$/.test(id)) return false;
    if (fact === 'availability' && !/^preferences\.(?:noticePeriod|startDate)$/.test(id)) return false;
    if (id.startsWith('preferences.'))
      return text
        .replace(/^[^:]+:\s*/, '')
        .split(',')
        .some((v) => choiceKey(v) === key);
    if (/^(?:resume-intel:)?skills\.\d+$/.test(id)) return choiceKey(text) === key;
    if (key === 'yes' || key === 'no') return choiceKey(text) === key;
    // Retain literal options in narrative evidence, with token boundaries (Java != JavaScript).
    const literal = option
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\s+/g, '\\s+');
    return new RegExp('(?:^|[^\\p{L}\\p{N}+#])' + literal + '(?![\\p{L}\\p{N}+#])', 'iu').test(text);
  });
}
