import type { AiRequest, AiEvidence } from './answer-assistance';
import { isCoverLetter, evidenceValues, linksIn } from './answer-context';
import { questionKind } from './question-policy';
import { sourceFacts, technicalTopics } from './technical-evidence';

type Question = AiRequest['question'];
const promptFor = (q: Question) => [q.text, q.description].filter(Boolean).join(' ');
const terms = (text: string) => (text.toLowerCase().match(/[a-z][a-z0-9+#-]{2,}/g) || [])
  .filter(word => !/^(?:the|you|your|this|that|and|for|how|what|why|who|which|when|where|would|should|could|have|has|had|did|does|can|are|was|were|with|from|about|into|please|also|then|describe|explain|outline|provide|discuss|share|give|include|example|tell|briefly|answer|using|each|only|words?|characters?|maximum|limit|our|their|them|application|yourself|there|any|one|two|three|sentence|sentences|strongest|max|technologies|know|role|position|team|job|opportunity|project|work|skills?|experience|relevant|used|need|use|letter|cover|company|personal|own|such|some|more|than)$/.test(word))
  .map(word => word.replace(/(?:ing|ed|es|s)$/, '').slice(0, 7));
const overlap = (a: string, b: string) => {
  const words = new Set(terms(b));
  const topics = technicalTopics(b, true);
  return terms(a).some(w => words.has(w)) || technicalTopics(a).some(topic => topics.includes(topic));
};

// Extract obligations independently of the provider's interpretation. A description
// often contains the actual question. Keep these checks on the final repaired text.
const facets: [string, RegExp, RegExp][] = [
  ['technical challenge', /\b(?:challeng\w*|obstacles?|difficult\w*|problem faced)\b/i, /\b(?:challeng\w*|difficult\w*|issue|problem|risk|failure\w*|failed|unreliable|slow|bottleneck|trade.off|constraint|struggled|prevent|avoid|lost|loss|limited|needed|hard|inconsistent|timeout\w*)\b/i],
  ['personal contribution', /\b(?:personally|your (?:own |personal )?(?:role|part|contribution\w*|responsibilit\w*)|did you (?:build|implement|contribute))\b/i, /\bI (?:personally |also |have )?(?:\w+ed|built|wrote|led|made|ran|took|set up|was responsible)\b|\bmy (?:role|contribution|responsibilit\w*)\b/i],
  ['programming skills', /\b(?:coding|programming|technical) (?:ability|languages?|skills?|proficiency)\b/i, /\b(?:programming|coding|[a-z]+script|python|java|ruby|rust|scala|kotlin|swift|golang|php|sql|html|css|react|go|node\.js)\b|C\+\+|C#/i],
  ['API integration', /\b(?:third.party|external|integrat\w*)\b.{0,55}\bapis?\b|\bapi integration\b/i, /\b(?:apis?|webhooks?|endpoints?|graphql|REST)\b/i],
  ['AI project', /\b(?:AI|ML|machine learning|artificial intelligence|LLM)\b/i, /\b(?:AI|ML|machine learning|artificial intelligence|LLMs?|NLP|transformers?|neural|classifier|embeddings?|inference|language model|tensorflow|pytorch)\b/i],
  ['testing', /\b(?:tests?|testing|tested|verify|validation strategy)\b/i, /\b(?:tests?|testing|tested|verif\w*|validat\w*|checks?|assert\w*|coverage|benchmark\w*)\b/i],
  ['tradeoffs', /\btrade.offs?\b/i, /\b(?:trade.offs?|but|costs?|instead|versus|sacrific\w*|however|rather|while|overhead|expense)\b/i],
  ['result', /\b(?:outcome|results?|impact)\b/i, /\b(?:result\w*|impact|outcome|led to|enabled|allow\w*|improv\w*|reduc\w*|prevent\w*|increas\w*|saved|cut|eliminat\w*|so that|faster|fewer|now|recover|restor\w*)\b/i],
  ['requested link', /\b(?:include|provide|share|give|paste)\b.{0,45}\b(?:link|url)\b/i, /https?:\/\//i]
];

function components(prompt: string) {
  return [...new Set(prompt.split(/(?:[•▪●;]|(?:^|\s)\d+[.)]\s+|(?<=[.?!])\s+|\band\s+(?=(?:explain|describe|outline|include|how|what|why|discuss|provide|share)\b))/i)
    .map(s => s.trim()).filter(s => s && !/^(?:max(?:imum)?|up to|limit|at most|\d+\s*(?:words?|characters?))\b/i.test(s)))];
}

export function deliverable(q: Question) {
  if (q.options.length) return;
  const text = promptFor(q);
  const parts = components(text);
  const kind = questionKind(text);
  const requirements = facets.filter(([, cue]) => cue.test(text));
  const compound = parts.length > 1 || requirements.length > 1;
  const letter = isCoverLetter(text);
  if (!compound && !letter && kind !== 'hypothetical') return;
  return {
    format: letter ? 'role-specific letter' : kind === 'hypothetical' ? 'proposed approach and rationale' : 'one complete response',
    ...(compound ? { check: requirements.map(([name]) => name), parts: parts.length } : {})
  };
}

export function answerBudget(q: Question) {
  const plan = deliverable(q);
  return isCoverLetter(promptFor(q)) ? 1500 : plan?.parts ? Math.min(2200, 750 + plan.parts * 180) : 700;
}

export function validateDeliverable(value: string, request: AiRequest, references: AiEvidence[]) {
  const q = request.question;
  if (!value || q.options.length) return;
  const text = promptFor(q);
  const plan = deliverable(q);
  if (!plan && /\b(?:describe|explain|outline|discuss|share|tell us)\b/i.test(text)) {
    const missed = facets.find(([, cue, mentions]) => cue.test(text) && !mentions.test(value));
    if (missed) throw Error('Address the requested ' + missed[0] + ' explicitly or request clarification.');
  }
  const letter = isCoverLetter(text);
  const words = value.split(/\s+/).length;
  const capacity = Math.min(q.limits.wordLimit ?? Infinity,
    Math.floor(Math.min(q.limits.characterLimit ?? Infinity, q.limits.maxLength ?? Infinity) / 6));
  if (/(?:\.\.\.|…|[,;:]|\b(?:and|because|including|such as|which|with|to|the|for|by|that|in order to))\s*$/i.test(value) ||
      /\[(?:your|insert|company|role|name|position|hiring)\b/i.test(value) ||
      (plan && words > 15 && !/[.!?]["')]*$/.test(value) && !linksIn(value).length))
    throw Error('The answer appears truncated. Return complete sentences without placeholders.');
  const motivation = /\b(?:why (?:us|here|(?:this|our) (?:team|company|organi[sz]ation)|do you want to (?:work|join))|what (?:interests|motivates) you)\b/i.test(text);
  if (motivation && !q.general) {
    if (!/\b(?:drawn|interested|excited|appeals?|opportunity|motivated|want|would|could|contribute|join|because|align\w*|eager|keen)\b/i.test(value))
      throw Error('Explain the motivation for this opportunity using verified background.');
    if (request.jobRequirements && terms(request.jobRequirements).length && !overlap(request.jobRequirements, value))
      throw Error('Connect the motivation to the supplied role or responsibilities.');
  }
  if (letter) {
    const paragraphs = value.split(/\n\s*\n/).filter(p => p.trim());
    const sentences = value.split(/(?<=[.!?])\s+/);
    if (words < Math.min(65, Math.max(8, Math.floor(capacity * 0.62))) ||
        (capacity >= 65 && (paragraphs.length < 2 || sentences.length < 4)) ||
        !/\b(?:I|my)\b/i.test(value) || !/\b(?:would|could|contribute|bring|look forward|opportunity|apply|applying|interested|eager|excited|drawn|welcome)\b/i.test(value))
      throw Error('Write a complete first-person letter with an opening, concrete example and closing in separate paragraphs within the limit.');
    if (!references.some(r => overlap(evidenceValues(r.text), value)))
      throw Error('Include a specific example from the cited background in the letter.');
    const role = request.jobRequirements?.split(' · ')[0] || '';
    if (terms(role).length && !overlap(role, value))
      throw Error('Connect the letter to the supplied role.');
  }
  if (plan?.parts) {
    const missing = facets.filter(([, cue, mentions]) => cue.test(text) && !mentions.test(value)).map(([name]) => name);
    if (!q.general && /\b(?:personally|your (?:own |personal )?contributions?)\b/i.test(text) &&
        !references.some(r => sourceFacts(r).personal.length)) missing.push('verified personal contribution evidence');
    if (!q.general && /\b(?:your|personally|built|implemented|integrated|contributed|experience)\b/i.test(text)) {
      for (const [name, cue, mentions] of facets) {
        if ((name === 'AI project' || name === 'API integration') && cue.test(text) &&
            !references.some(r => mentions.test(evidenceValues(r.text))))
          missing.push('cited evidence for ' + name);
      }
    }
    const parts = components(text);
    for (const [i, part] of parts.entries()) {
      if (facets.some(([, cue]) => cue.test(part)) || terms(part).length === 0 ||
          !/^(?:how|what|why|describe|explain|discuss|outline|include|provide)\b/i.test(part)) continue;
      if (!overlap(part, value) && (parts.length >= 3 || (parts.length === 2 && terms(part).length >= 2))) missing.push('part ' + (i + 1));
    }
    if (missing.length || (parts.length >= 3 && words < Math.min(capacity, parts.length * 4)))
      throw Error('Incomplete compound answer. Address ' + (missing.join(', ') || 'each part explicitly') + ' or request clarification.');
  }
  if (questionKind(text) === 'hypothetical' && capacity >= 25 &&
      (words < 14 || !/\b(?:to|so|because|if|when|prevent|avoid|ensure|trade.off|limit|reduce|instead)\b/i.test(value)))
    throw Error('Give a practical proposed approach and explain the reasoning.');
}
