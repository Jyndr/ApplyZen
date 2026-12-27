import { applicationFact, confirmsEmployment } from '../core/questions/application-facts';
import type { AiEvidence, AiRequest } from './answer-assistance';

export const isCoverLetter = (text: string) =>
  /\b(?:cover(?:ing)?\s*letter|letter of (?:interest|motivation|application)|motivation(?:al)? letter)\b/i.test(text);

export const isFitQuestion = (text: string) =>
  isCoverLetter(text) ||
  /\b(?:(?:good|great|strong|right|ideal|best|suitable|perfect) (?:fit|candidate|match)|hire (?:you|u)|what motivates you to join|what interests you about (?:this|our) company|why this organi[sz]ation|why do you want to work (?:here|with us|for us)|stand out|value (?:will|can|would) you bring|bring to (?:this|the) (?:role|team|company)|why (?:you|us|here|(?:this|our) (?:role|company|position|team|organi[sz]ation)|should we|do you want to join)|why are you (?:interested|qualified|suitable)|what makes you (?:qualified|suitable)|technical suitability)\b/i.test(
    text
  );

export function evidenceScope(text: string) {
  const fact = applicationFact(text);
  if (isFitQuestion(text)) return 'fit';
  if (
    fact === 'currentEmployment' ||
    /\b(?:currently (?:employed|working)|current employment|presently employed)\b/i.test(text)
  )
    return 'current';
  if (
    fact === 'workPreference' ||
    fact === 'availability' ||
    /\b(?:notice period|joining (?:date|timeline)|start date|availability|available to (?:start|join))\b/i.test(
      text
    )
  )
    return 'preferences';
  if (
    fact === 'priorExperience' ||
    /\b(?:(?:professional|work|prior|previous|employment) (?:experience|history)|employment|internships?|employers?|worked (?:at|for))\b/i.test(
      text
    )
  )
    return 'experience';
  if (
    /\b(?:education|educational|academic background|university|college|degree|coursework|graduation|gpa|cgpa)\b/i.test(
      text
    )
  )
    return 'education';
  if (
    /\b(?:linkedin|github|portfolio|professional (?:links?|profiles?))\b/i.test(text) &&
    !/\b(?:projects?|repositories|repository|repo|code sample|contributions?|github actions)\b/i.test(text)
  )
    return 'links';
  if (
    /\b(?:projects?|repository|repo|demo|technical (?:accomplishment|achievement|challenge|obstacle)|complex problem|scalable systems|what have you built)\b/i.test(
      text
    ) &&
    !/\b(?:about yourself|tell us about your background)\b/i.test(text)
  )
    return 'projects';
  return 'other';
}

export function requestsLink(text: string) {
  if (
    /\b(?:without|no|omit|exclude|do not (?:add|include)) (?:any )?(?:repository |project )?(?:links?|urls?)\b/i.test(
      text
    )
  )
    return false;
  return (
    /\b(?:links?|urls?|repository url|profile url)\b/i.test(text) ||
    /\b(?:share|provide|paste|include|submit|give)\b.*\b(?:github|linkedin|portfolio|repository|repo|demo)\b/i.test(
      text
    ) ||
    evidenceScope(text) === 'links'
  );
}

const urlPattern =
  /(?:https?:\/\/|www\.|\b(?:github\.com|gitlab\.com|bitbucket\.org|linkedin\.com)\/)[^\s"'<>\]}]+/gi;
export const linksIn = (text: string) =>
  (text.match(urlPattern) || []).map((s) => s.replace(/[.,;:!?)]+$/, ''));
export const withoutLinks = (text: string) => text.replace(urlPattern, '').trim();

// Schema labels such as "role" are neither candidate facts nor relevance signals.
export function evidenceValues(text: string) {
  if (!text.startsWith('{') && !text.startsWith('[')) return text;
  try {
    return Object.values(JSON.parse(text))
      .filter((v) => typeof v === 'string' && v)
      .join(' · ');
  } catch {
    return '';
  }
}

// Only expose fields relevant to the question. Keep the original immutable
// profile and evidence IDs so the same references can be reviewed later.
export function focusedText(entry: AiEvidence, text: string) {
  const scope = evidenceScope(text);
  const includeLinks = requestsLink(text);
  const clean = (s: string) => (includeLinks ? s : withoutLinks(s));
  if (!entry.text.startsWith('{'))
    return scope === 'fit' ? clean(entry.text).slice(0, 450) : clean(entry.text);
  try {
    const row: Record<string, string> = JSON.parse(entry.text);
    if (scope === 'links') {
      const url = row.url;
      if (!/^https?:\/\//i.test(url)) return '';
      const site = text.match(/\b(?:linkedin|github|portfolio)\b/i)?.[0].toLowerCase();
      const host = new URL(url).hostname;
      if (site && site !== 'portfolio' && host !== site + '.com' && !host.endsWith('.' + site + '.com'))
        return '';
      if (site === 'portfolio' && !/portfolio/i.test(row.type)) return '';
      return url;
    }
    if (scope === 'current' && !confirmsEmployment(row, true)) return '';
    const fields =
      scope === 'fit'
        ? [
            'name',
            'description',
            'technologies',
            'personalContributions',
            'company',
            'role',
            'responsibilities',
            'title',
            'degree',
            'specialization',
            ...(includeLinks ? ['repository', 'liveDemo'] : [])
          ]
        : scope === 'current'
          ? ['company', 'role', 'employmentType', 'endDate']
          : Object.keys(row);
    // Reuse space left by short project names and descriptions for the
    // candidate's own contributions. Keep the four-field fit budget.
    let remaining = 4 * 320;
    const values = fields.flatMap((k) => {
      if (!includeLinks && ['repository', 'liveDemo', 'supportingLink', 'url'].includes(k)) return [];
      const v = typeof row[k] === 'string' ? clean(row[k]) : '';
      if (!v) return [];
      if (scope !== 'fit') return [[k, v.slice(0, 1000)]];
      // A project with no contribution field can reuse its full description
      // across fit and project prompts without duplicating two clipped versions.
      const limit =
        k === 'description' && !row.personalContributions && !row.technologies
          ? 1000
          : k === 'personalContributions'
            ? 640
            : 320;
      const excerpt = v.slice(0, Math.min(limit, remaining));
      remaining -= excerpt.length;
      return [[k, excerpt]];
    });
    return values.length ? JSON.stringify(Object.fromEntries(values)) : '';
  } catch {
    return '';
  }
}

export function needsResumeContext(request: AiRequest) {
  if (request.question.general || request.evidence.length) return false;
  const scope = evidenceScope(request.question.text);
  return (
    scope === 'fit' ||
    scope === 'projects' ||
    (scope === 'other' && /\b(?:skills?|about yourself|technical background)\b/i.test(request.question.text))
  );
}
