// Keep impersonal technical explanations separate from claims about the applicant.
const personal =
  /\b(?:you(?:r|rs)?|yourself|i|me|my|we|our|candidate|applicant|personal(?:ly)?|experience|preferences?|salary|availability|employment|resume|cv|projects?|company|role)\b/i;
const reading = /\b(?:paper|article|book|resource)s?\b/i;
export function generalQuestion(prompt: string) {
  const text = prompt.replace(/\bAttention Is All You Need\b/gi, 'Transformer paper').trim();
  if (personal.test(text)) return false;
  if (reading.test(text) && /\b(?:recommend\w*|suggest\w*|share|link|url|should read)\b/i.test(text))
    return true;
  if (
    !/^(?:please )?(?:what (?:is|are|does)|how (?:does|do|is|are)|why (?:is|are|does|do)|compare|explain|define|distinguish|difference between)\b/i.test(
      text
    )
  )
    return false;
  return (
    /\b(?:[A-Z][a-z]+[A-Z]\w*|[A-Z]{2,}s?|[\w-]+\.js)\b/.test(text.replace(/^\w+ /, '')) ||
    /\b(?:transformers?|attention|neural networks?|machine learning|apis?|scaling|streaming|docker|containers?|kafka|redis|mongodb|databases?|erasure coding|caching|queues?|algorithms?|data structures?|recursion|protocols?|load balancing|microservices?)\b/i.test(
      text
    )
  );
}

// Reviewed bibliographic metadata, never an arbitrary model or page supplied URL.
export const papers = new Map([
  ['https://arxiv.org/abs/1706.03762', 'Attention Is All You Need'],
  ['https://arxiv.org/abs/1810.04805', 'BERT']
]);
export function knownPaperLink(prompt: string, url: string, answer: string) {
  const title = papers.get(url);
  return (
    !!title &&
    reading.test(prompt) &&
    (answer.trim() === url || answer.toLowerCase().includes(title.toLowerCase()))
  );
}

export function checkGeneralAnswer(text: string) {
  if (/\b\d+(?:[.,]\d+)*%?\b/.test(text))
    throw Error('General recommendations cannot include unsupported dates or numbers.');
  if (
    /\b(?:i|me|my|mine|ours?|we|the candidate|the applicant|doi|arxiv|isbn|et al|published|citation)\b|\[\d+\]|(?:\w+\.)+(?:org|com|edu|net|io)\b/i.test(
      text
    )
  )
    throw Error('General recommendations cannot include personal claims or unverified citations.');
}
