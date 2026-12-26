export { generalQuestion } from './question-policy';
const reading = /\b(?:paper|article|book|resource)s?\b/i;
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
