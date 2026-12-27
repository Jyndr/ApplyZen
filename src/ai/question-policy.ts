import { isCoverLetter } from './answer-context';

const personal =
  /\b(?:you(?:r|rs)?|yourself|i|me|my|we|our|candidate|applicant|personal(?:ly)?|preferences?|salary|availability|employment|resume|cv|experience|projects?|company|role(?!\s+(?:of|in)\b)|accomplishments?|achievements?|obstacles?|background|career|worked|previously|built|implemented|contributed)\b/i;
const personalChallenge = /\b(?:challenges?|solved)\b/i;
const technical =
  /\b(?:programming|engineering|technical|code|systems?|services?|architecture|models?|technolog(?:y|ies)|transformers?|attention|neural|learning|apis?|scal\w*|streaming|hls|rest|graphql|grpc|websocket\w*|oauth|jwt|pipelines?|web apps?|applications?|frontend|backend|dashboards?|rate limit\w*|sharding|partition\w*|consensus|quorum|webhook\w*|cdn|proxy|tls|databases?|kafka|redis|mongodb|postgres\w*|mysql|docker\w*|kubernetes|erasure coding|reed.solomon|load balanc\w*|microservices?|cach\w*|queues?|algorithms?|structures?|recursion|protocols?|containers?|concurrency|replication|latency|complexity|storage|requests?|networks?|software|functions?|threads?|indexes|indexing|iteration)\b/i;
const reasoning = /\b(?:compare|contrast|difference|trade.offs?|distinguish|solve|design|implement|recommend|approach|optimi[sz]e)\b/i;
const explain =
  /^(?:please )?(?:what (?:is|are|does)|how (?:does|do|is|are)|why (?:is|are|does|do)|compare|contrast|explain|define|distinguish|difference between)\b/i;
const reference = /\b(?:papers?|articles?|books?|publications?|resources?)\b/i;
export function questionKind(prompt: string) {
  if (isCoverLetter(prompt)) return 'candidate-description';
  const text = prompt.replace(/Attention Is All You Need/gi, 'Transformer paper').trim();
  const hypothetical = /\b(?:how (?:would|might|could) you|what would you|you (?:need|have) to|suppose you|imagine you|how would one|you are (?:asked|tasked) to|you would|would you (?:design|implement|scale))\b/gi;
  const isHypothesis = technical.test(text) && (new RegExp(hypothetical.source, 'i').test(text) ||
    /^(?:please )?(?:design|propose|architect|outline|implement)\b/i.test(text));
  const scrubbed = isHypothesis ? text.replace(hypothetical, 'design').replace(/\byour (?:approach|design|solution|reasoning|strategy|plan)\b/gi, 'approach') : text;
  const hasPersonal = personal.test(scrubbed) || (!isHypothesis && personalChallenge.test(scrubbed));
  const external =
    reference.test(text) &&
    /\b(?:recommend\w*|suggest\w*|share|link|url|should read)\b/i.test(text);
  const subject =
    technical.test(text) ||
    /\b(?:[A-Z]{2,}s?|[A-Z][a-z]+[A-Z]\w*|[\w-]+\.js)\b/.test(text.replace(/^\w+ /, ''));
  if (!hasPersonal) {
    if (external) return 'reference';
    if (isHypothesis) return 'hypothetical';
    if (subject && explain.test(text) && reasoning.test(text)) return 'technical';
    if (subject && explain.test(text)) return 'general';
  }
  if (/\b(?:prefer\w*|favorite|want|willing|interested in|availability)\b/i.test(text)) return 'preference';
  if (
    hasPersonal &&
    subject &&
    /\b(?:and|then|also)\b/i.test(text) &&
    (reasoning.test(text) ||
      /\b(?:and|also|then)\s+(?:explain|define|how (?:does|do|is|are)|why (?:is|are|does)|what (?:is|are|does))\b/i.test(
        text
      ))
  )
    return 'mixed';
  if (/\b(?:experience|worked|previously|built|used|implemented|contributed|accomplishments?|achievements?|challenges?|obstacles?|solved)\b/i.test(text)) return 'experience';
  if (/\b(?:describe|tell us|explain|why|summari[sz]e)\b/i.test(text)) return 'candidate-description';
  return 'personal-fact';
}
export const generalQuestion = (text: string) =>
  ['reference', 'technical', 'general', 'hypothetical'].includes(questionKind(text));

const aiNonUsageNoun = '(?!\\s+(?:experience|background|knowledge|skills?|degree|expertise|research|products?|features?|roles?|projects?|models?|systems?|work)\\b)';
export const prohibitsAi = (text: string) =>
  new RegExp(
    `\\b(?:do not|don't|must not|may not|cannot|never|without)\\s+(?:(?:use|using|the use of|submit|rely on|generate|write|any|generative|external|answers? (?:from|by))\\s+)*(?:AI(?:[- ](?:generated|assisted|written))?|artificial intelligence|ChatGPT)${aiNonUsageNoun}\\b|\\bno\\s+(?:(?:use of|generative|external|answers? (?:from|by))\\s+)*(?:AI(?:[- ](?:generated|assisted|written))?|artificial intelligence|ChatGPT)${aiNonUsageNoun}\\b|\\b(?:AI(?:[- ](?:generated|assisted|written))?|ChatGPT|artificial intelligence)(?:\\s+(?:tools?|answers?|responses?|assistance|use|is|are|strictly|not)){0,5}\\s+(?:prohibited|forbidden|banned|not (?:permitted|allowed))\\b`,
    'i'
  ).test(text);
