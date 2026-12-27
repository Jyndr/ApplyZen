import { knownPaperLink } from './general-knowledge';
import { questionKind } from './question-policy';
import { profileSupport } from './profile-claims';
import { sourceFacts, technicalSupport, type SourceFacts } from './technical-evidence';
import { isCoverLetter, isFitQuestion, linksIn, requestsLink, withoutLinks } from './answer-context';
import type { AiEvidence, AiRequest } from './answer-assistance';

const rawFields =
  /(?:^|[\n|·;,{}]|[.!?]\s+)\s*["'*`]*(?:name|education|degree|institution|skills?|technologies|projects?|description|experience|achievements?|responsibilities|repository|liveDemo|personalContributions|graduationYear|evidence|proposedAnswer|supportingEvidenceIds|sourceExcerpt)["'*`]*\s*[:=]/i;
const inlineReference =
  /\b(?:resume-intel:|resume-excerpt:|approved-answer:|skills:summary|(?:projects|experience|skills|education|achievements|links)\s*(?:\.\d+|\[\d+\]))/i;
const firstPerson = /\b(?:I|my|me|mine)\b/i;
const metric =
  /\b\d{4}-\d{1,2}(?:-\d{1,2})?\b|\b\d+(?:[.,]\d+)*(?:\s*(?:%|percent\b|years?\b|months?\b|weeks?\b|days?\b|ms\b|seconds?\b|users?\b|(?:simulated )?zones?\b|regions?\b|engineers?\b|developers?\b|x\b|[km]\b))?/gi;
const numberWords = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
const quantities = (text: string) => {
  const normalized = text
    .toLowerCase()
    .replace(
      /\b[a-z]+(?=\s+(?:years?|months?|weeks?|days?|percent|(?:simulated )?zones?|regions?|users?|engineers?|people|developers?)\b)/g,
      (word) => (numberWords.includes(word) ? String(numberWords.indexOf(word)) : word)
    );
  const scales =
    normalized.match(
      /\b(?:hundreds|thousands|millions|billions) of \w+|\b(?:hundred|thousand|million|billion)\b/g
    ) || [];
  return [
    ...scales,
    ...(normalized.match(metric) || []).map((n) => n.replace(/\s+/g, '').replace(/percent$/, '%'))
  ];
};
const measure =
  /\b(?:latency|response time|throughput|revenue|sales|conversion|retention|accuracy|uptime|costs?|memory|traffic|upload speed|downloads|bandwidth)\b/gi;
const measures = (text: string) =>
  (text.toLowerCase().match(measure) || []).map((m) =>
    m === 'response time' ? 'latency' : m === 'costs' ? 'cost' : m
  );
export function validateAnswerFormat(
  value: string,
  question: AiRequest['question'],
  references: AiEvidence[]
) {
  const prompt = [question.text, question.description].join(' ');
  const urls = linksIn(value);
  const explicitLink = requestsLink(prompt);
  const allowsPaperLink =
    !!question.general &&
    questionKind(prompt) === 'reference' &&
    /\b(?:paper|publication)s?\b/i.test(prompt);
  if (urls.length && !explicitLink && !allowsPaperLink)
    throw Error('AI included a link that the question did not request.');
  const allowed = new Set(references.flatMap((e) => linksIn(e.text)));
  if (urls.some((url) => !allowed.has(url) && !(question.general && knownPaperLink(prompt, url, value))))
    throw Error('AI response includes an unverified link.');
  if (question.general && explicitLink && /\bpapers?\b/i.test(prompt) && urls.length !== 1)
    throw Error('Include one verified paper link.');
  if (question.options.length) return;
  if (
    /^(?:[\[{]|```)/.test(value) ||
    rawFields.test(value) ||
    inlineReference.test(value) ||
    references.some(({ id }) => id.length >= 4 && value.includes(id))
  )
    throw Error('AI returned evidence or record fields instead of an application answer.');
  if (isFitQuestion(question.text)) {
    if (!firstPerson.test(value) || /(?:^|\n)\s*[-*•]\s|(?:\s[|·]\s.*){2}/.test(value))
      throw Error('AI did not provide a first-person explanation of fit.');
    const passages = references.map((e) => e.text.trim()).filter((s) => s.length > 35);
    if (passages.filter((s) => value.includes(s)).length >= 2)
      throw Error('AI copied multiple source records instead of explaining fit.');
    if (value.split(/\s+/).length > (question.limits.wordLimit ?? (isCoverLetter(question.text) ? 300 : 100)))
      throw Error('AI returned an overly long explanation of fit.');
  }
}

const inference =
  /\b(?:would|could|i['’]d|can (?:bring|contribute|help|apply)|help me|prepared me|makes me|i hope|look forward|i believe|excited|eager|confident|drawn to|enthusiastic|well suited|good fit|strong fit|aligns? with|ready to contribute)\b/i;

// A possible future benefit adds no factual support. Still check for specific
// technology, role, past outcome and quantity claims in the same sentence.
const prospective =
  /^(?:I (?:would|could|can|hope to|look forward to)|I['’]d|I['’]m (?:eager|excited) to|I am (?:eager|excited) to)\b/i;
const outcomes = [
  /\b(?:reduced|decreased|lowered|lower|cut|saved|halved)\b/i,
  /\b(?:increased|raised|grew|boosted|higher)\b/i,
  /\b(?:improved|accelerated|optimized|faster)\b/i,
  /\b(?:achieved|drove|generated)\b/i,
  /\bdoubled\b/i,
  /\btripled\b/i
];
function claimSupport(claim: string, sources: SourceFacts[]): { error?: string; grounded?: boolean } {
  // A named project scopes its actions and outcomes even if other projects
  // are cited elsewhere in the paragraph.
  const named = sources.filter(
    (e) => e.project && e.fields.name && claim.toLowerCase().includes(e.fields.name.toLowerCase())
  );
  if (named.length) sources = sources.filter((e) => !e.project || named.includes(e));
  const numbers = quantities(claim);
  if (numbers.some((n) => !sources.some((e) => quantities(e.text).includes(n))))
    return { error: 'AI response contains a number or date absent from its evidence.' };
  const labels = measures(claim);
  const changes = outcomes.filter((pattern) => pattern.test(claim));
  if (
    (changes.length || (labels.length && (numbers.length || !prospective.test(claim)))) &&
    !sources.some((e) =>
      e.passages.some(
        (p) =>
          labels.every((label) => measures(p).includes(label)) &&
          changes.every((pattern) => pattern.test(p)) &&
          numbers.every((n) => quantities(p).includes(n))
      )
    )
  )
    return { error: 'AI attributed an unsupported result or metric to the candidate.' };
  const profile = profileSupport(claim, sources);
  if (profile.error) return profile;
  const technical = technicalSupport(claim, profile.jobsForClaim || sources);
  if (technical.error) return technical;
  if (prospective.test(claim) && !profile.grounded && !numbers.length && !changes.length) {
    const background = claim.match(
      /\bmy (?:background|experience) (?:in|with) ([^,.]+?)(?: to | through |[.,]|$)/i
    );
    if (background && technicalSupport(background[1], sources).grounded) return { grounded: true };
    return { grounded: false };
  }
  if (profile.grounded || technical.grounded || (labels.length && numbers.length)) return { grounded: true };
  if (inference.test(claim)) return { grounded: false };
  return { error: 'AI response includes a factual claim without supporting evidence.' };
}

// Keep the original wording and punctuation unless one independent claim fails.
// Never repair an ID, a structured answer or a claim flagged outside the draft.
export function validateNarrative(
  value: string,
  references: AiEvidence[],
  unsupported: string[] = [],
  uncertain: string[] = [],
  allowRepair = true
): string {
  const sources = references.map(sourceFacts);
  const text = withoutLinks(value);
  const flags = [...unsupported, ...uncertain];
  const flagError = unsupported.length
    ? 'AI response includes unsupported claims.'
    : 'AI response includes uncertain claims.';
  const parts = text.split(
    /((?<=[.!?])\s+|\n+|;\s+|,?\s+and\s+(?=I\b|(?:built|designed|implemented|led|managed|integrated|developed|deployed|reduced|boosted|improved|increased|cut|won|earned|mentored|worked|interned|scaled)\b))/i
  );
  const claims = parts.filter((_, i) => i % 2 === 0);
  const flagged =
    flags.length === 1 && flags[0].trim()
      ? claims.filter((c) => c.toLowerCase().includes(flags[0].trim().toLowerCase()))
      : [];
  if (flags.length && flagged.length !== 1) throw Error(flagError);
  if (!text && linksIn(value).length) return value;
  const checks = claims.map((c, i) => {
    if (flagged.includes(c)) return { error: flagError };
    // An elided subject in "I built ... and implemented ..." is still a
    // personal claim. It must not pass as a copied repository description.
    const implicit = i > 0 && /and/i.test(parts[i * 2 - 1]) && !/^I\b/i.test(c);
    return claimSupport(implicit ? 'I ' + c : c, sources);
  });
  const failures = checks.filter((c) => c.error);
  if (failures.length) {
    const error = failures[0].error!;
    if (!allowRepair || failures.length !== 1 || !checks.some((c) => c.grounded) || linksIn(value).length)
      throw Error(error);
    const index = checks.indexOf(failures[0]) * 2;
    const next = parts[index + 2];
    if (
      next &&
      (/^(?:this|that|these|those|it|as a result|therefore)\b/i.test(next) ||
        (/and/i.test(parts[index + 1]) && !/^I\b/i.test(next)))
    )
      throw Error(error);
    const join = index && !/[.!?]$/.test(parts[index - 2]) ? '.' : '';
    const repaired = (
      parts.slice(0, Math.max(0, index - 1)).join('') +
      join +
      (next ? (index ? ' ' : '') + parts.slice(index + 2).join('') : '')
    ).trim();
    return validateNarrative(repaired, references, [], [], false);
  }
  if (!checks.some((c) => c.grounded)) throw Error('AI response lacks a supported candidate fact.');
  return value;
}
