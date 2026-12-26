import { choiceKey } from '../core/answers/option-matcher';
import type { SourceFacts } from './technical-evidence';

const employment =
  /\b(?:my (?:job|internship|employment|professional experience)|(?:i |i've |i have )(?:worked (?:at|for|as)|interned|joined)|(?:as an?|employed as an?) (?:\w+ ){0,2}(?:intern|engineer|developer|manager)|full[- ]time (?:job|role)|years? of (?:professional |industry |work )?experience)\b/i;
const current =
  /\b(?:currently (?:work(?:ing)? (?:at|for|as)|employed)|i (?:am )?(?:employed|unemployed)|i work (?:at|for|as))\b/i;
const availability =
  /\b(?:i(?:['’]m| am) available|i can (?:start|join|begin)|my notice period|available immediately)\b/i;
const credentials = (text: string) =>
  text
    .toLowerCase()
    .replace(/\bb\.?\s?tech\b/g, 'bachelor of technology')
    .replace(/\bm\.?\s?tech\b/g, 'master of technology')
    .replace(/\bph\.?d\b/g, 'doctorate')
    .replace(/\b(bachelor|master)['’]?s\b/g, '$1')
    .replace(/\b(?:cse|computer science (?:and|&) engineering)\b/g, 'computer science')
    .replace(/\s+/g, ' ');

export function profileSupport(claim: string, sources: SourceFacts[]) {
  let grounded = false;
  let jobsForClaim: SourceFacts[] | undefined;
  const employer =
    claim
      .match(
        /\b(?:work(?:ing|ed)?|interned|internship|employed|my (?:job|role)|engineer|developer|manager) (?:at|for|by) ([\w.-]+)/i
      )?.[1]
      ?.replace(/\.$/, '')
      .toLowerCase() ||
    claim.match(/^At ([A-Z][\w.-]*),? I (?:worked|built|led|managed|developed|implemented)\b/)?.[1].toLowerCase();
  const title = claim
    .match(
      /\b(?:as |i(?: am|['’]m) (?:currently )?)(?:an? )?((?:[a-z-]+ ){0,3}(?:engineer|developer|manager|designer|consultant|intern))\b/i
    )?.[1]
    ?.toLowerCase();
  const jobs = sources.filter(
    (e) =>
      e.job &&
      (!employer || (e.fields.company || e.text).toLowerCase().split(/\s+/).includes(employer)) &&
      (!/\bintern(?:ship|ed)?\b/i.test(claim) || /\bintern(?:ship|ed)?\b/i.test(e.text))
  );
  if (/\b(?:not employed|unemployed|not working)\b/i.test(claim))
    return { error: 'AI claimed an unverified current employment status.' };
  if (
    employment.test(claim) ||
    employer ||
    title ||
    current.test(claim) ||
    /\b(?:internship|interned|employed|professional experience|industry experience|my (?:employer|previous role|last job)|in my (?:current|previous) (?:job|role))\b/i.test(
      claim
    )
  ) {
    if (!jobs.length) return { error: 'AI claimed employment without a supporting employment record.' };
    const matching = jobs.filter((e) => !title || (e.fields.role || e.text).toLowerCase().includes(title));
    if (!matching.length) return { error: 'AI claimed a job title absent from the cited employment records.' };
    if (
      (current.test(claim) || /\bcurrently\b/i.test(claim)) &&
      !matching.some((e) => /^(present|current|ongoing|now)$/i.test(e.fields.endDate))
    )
      return { error: 'AI claimed an unverified current employment status.' };
    grounded = true;
    jobsForClaim = matching;
  }
  if (availability.test(claim)) {
    const when = claim.match(
      /\b(?:immediate(?:ly)?|asap|right away|\d+ (?:days?|weeks?|months?)|\d{4}-\d{2}-\d{2})\b/i
    )?.[0];
    if (
      !when ||
      !sources.some(
        (e) =>
          /^(?:preferences\.(?:noticePeriod|startDate)|application:availability)$/.test(e.id) &&
          choiceKey(e.text.replace(/^[^:]+:\s*/, '')) === choiceKey(when)
      )
    )
      return { error: 'AI claimed availability without a matching saved start date or notice period.' };
    grounded = true;
  }
  const education = credentials(claim);
  const degrees: string[] =
    education.match(
      /\b(?:doctorate|mba|(?:master|bachelor)(?: of (?:technology|science|arts|engineering))?|graduated|diploma|degree|computer science|(?:electrical|mechanical|civil|chemical|electronics|software) engineering)\b/g
    ) || [];
  const subject = education.match(
    /\b(?:technology|degree|bachelor|master|doctorate|studies|diploma) in ([a-z]+(?: [a-z]+)?)(?=\s*(?:[.,]|$| at | from | and ))/
  )?.[1];
  if (subject) degrees.push(subject);
  const institution = claim.match(/\b(?:at|from) ([A-Z][\w ]*?(?:College|University|Institute)\b)/)?.[1];
  if (institution) degrees.push(credentials(institution));
  if (degrees.length || /\b(?:education|academic background|studies|studied)\b/i.test(claim)) {
    const completed = /\b(?:graduated|completed|earned|hold|obtained|received)\b/i.test(claim);
    if (
      !sources.some(
        (e) =>
          /^education\.\d+$/.test(e.id) &&
          (!completed || /\b(?:graduated|completed|earned|obtained|received)\b/i.test(e.text)) &&
          degrees.every((d) => (d === 'degree' ? !!e.fields.degree : credentials(e.text).includes(d)))
      )
    )
      return { error: 'AI claimed a qualification absent from verified education.' };
    grounded = true;
  }
  const achievement = claim.match(
    /\b(?:won|winner|awarded|award|finalist|certified|certification|patent(?:ed)?|ranked|scholarship|first place|honou?rs)\b/i
  );
  if (achievement) {
    const award = claim
      .slice(achievement.index! + achievement[0].length)
      .toLowerCase()
      .replace(/^(?:\s+(?:a|an|the))?\s*/, '')
      .split(/(?:[.,!]| with | for | in )/)[0];
    if (
      !sources.some(
        (e) =>
          /^achievements\.\d+$/.test(e.id) &&
          e.text.toLowerCase().includes(achievement[0].toLowerCase()) &&
          (!award || e.text.toLowerCase().includes(award))
      )
    )
      return { error: 'AI claimed an unsupported achievement.' };
    grounded = true;
  }
  return { grounded, jobsForClaim };
}
