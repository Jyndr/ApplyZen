import { callingCodeForCountry } from '../../core/answers/candidate-identity';
import {
  blankKnowledge,
  type Entry,
  type ExtractorResult,
  type Section
} from '../../features/profile/candidate-knowledge';
import { cleanUrl, dedupeUrls } from '../../features/profile/candidate-model';
import { explicitSkills, extractSkills, unique } from '../../features/profile/skill-catalog';
type HeadingTarget = Section | 'skills' | 'links' | 'ignore';
const BULLET_RE = /^\s*[•*▪◦●‣–—-]\s+/;
const headings: Record<string, HeadingTarget> = {
  education: 'education',
  academicbackground: 'education',
  academicqualifications: 'education',
  educationalqualifications: 'education',
  academics: 'education',
  qualifications: 'education',
  workexperience: 'experience',
  professionalexperience: 'experience',
  employment: 'experience',
  employmenthistory: 'experience',
  workhistory: 'experience',
  careerhistory: 'experience',
  experience: 'experience',
  internships: 'experience',
  internshipexperience: 'experience',
  industrialtraining: 'experience',
  projects: 'projects',
  personalprojects: 'projects',
  academicprojects: 'projects',
  selectedprojects: 'projects',
  keyprojects: 'projects',
  majorprojects: 'projects',
  minorprojects: 'projects',
  sideprojects: 'projects',
  opensource: 'projects',
  technicalskills: 'skills',
  skills: 'skills',
  technologies: 'skills',
  skillsandtechnologies: 'skills',
  skillsandtools: 'skills',
  technologiesandtools: 'skills',
  technicalexpertise: 'skills',
  corecompetencies: 'skills',
  techstack: 'skills',
  programminglanguages: 'skills',
  achievements: 'achievements',
  honorsandawards: 'achievements',
  awardsandachievements: 'achievements',
  awardsandhonors: 'achievements',
  achievementsandcertifications: 'achievements',
  honorsandaccomplishments: 'achievements',
  keyachievements: 'achievements',
  notableachievements: 'achievements',
  problemsolvingandachievements: 'achievements',
  problemsolvingachievements: 'achievements',
  competitionsandachievements: 'achievements',
  codingachievements: 'achievements',
  competitiveprogramming: 'achievements',
  leadershipandachievements: 'achievements',
  accomplishments: 'achievements',
  positionsofresponsibility: 'achievements',
  awards: 'achievements',
  honors: 'achievements',
  certifications: 'achievements',
  certificates: 'achievements',
  hackathons: 'achievements',
  profiles: 'links',
  links: 'links',
  codingprofiles: 'links',
  onlineprofiles: 'links',
  socialprofiles: 'links',
  summary: 'ignore',
  profilesummary: 'ignore',
  professionalsummary: 'ignore',
  aboutme: 'ignore',
  objective: 'ignore',
  careerobjective: 'ignore',
  relevantcoursework: 'ignore',
  coursework: 'ignore',
  extracurricularactivities: 'ignore',
  extracurricular: 'ignore',
  cocurricularactivities: 'ignore',
  publications: 'ignore',
  research: 'ignore',
  volunteer: 'ignore',
  volunteering: 'ignore',
  volunteerexperience: 'ignore',
  interests: 'ignore',
  hobbies: 'ignore',
  languages: 'ignore',
  references: 'ignore',
  declaration: 'ignore',
  additionalinformation: 'ignore'
};
const prettyHeadings: Record<string, string> = {
  technicalskills: 'Technical Skills',
  workexperience: 'Work Experience'
};
export function matchHeading(rawLine: string): HeadingTarget | null {
  const trimmed = rawLine.trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.length > 60 || /https?:|@/.test(trimmed)) return null;
  const withoutColon = trimmed.replace(/:\s*$/, '');
  const key = withoutColon.toLowerCase().replace(/[^a-z]/g, '');
  if (headings[key]) return headings[key];
  const words = withoutColon.split(/\s+/);
  const isHeadingShape =
    (trimmed.endsWith(':') || (withoutColon === withoutColon.toUpperCase() && /[A-Z]{3}/.test(withoutColon))) &&
    words.length <= 7 &&
    !/\d|\.$/.test(withoutColon) &&
    !/[,;]/.test(withoutColon);
  if (!isHeadingShape) return null;
  if (
    /achievement|award|honor|honour|certif|hackathon|problemsolving|competitiveprogram|accomplish|recognition|competition/.test(
      key
    )
  )
    return 'achievements';
  if (/project/.test(key)) return 'projects';
  if (/experience|internship|employment/.test(key)) return 'experience';
  if (/education|academic|qualification/.test(key)) return 'education';
  if (/skill|techstack|competenc/.test(key)) return 'skills';
  if (/codingprofile|onlineprofile|socialprofile|sociallink/.test(key)) return 'links';
  if (
    /extracurricular|cocurricular|volunteer|publication|summary|objective|coursework|interest|hobbi|declaration|reference/.test(
      key
    )
  )
    return 'ignore';
  return null;
}
export function normalize(text: string) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\t]/g, ' ')
    .split('\n')
    .map((line) => {
      const trimmed = line.replace(/ {2,}/g, ' ').trimEnd();
      const key = trimmed.toLowerCase().replace(/[^a-z]/g, '');
      if (prettyHeadings[key] && headings[key]) return prettyHeadings[key];
      return trimmed;
    })
    .join('\n');
}
export function classifyLink(url: string) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    const path = u.pathname.toLowerCase();
    if (host === 'github.com') return path.split('/').filter(Boolean).length > 1 ? 'Repository' : 'GitHub';
    if (host === 'linkedin.com') return 'LinkedIn';
    if (
      /^(leetcode\.com|codeforces\.com|codechef\.com|hackerrank\.com|atcoder\.jp|codolio\.com|geeksforgeeks\.org|kaggle\.com)$/.test(
        host
      )
    )
      return 'Coding profile';
    if (
      /^certificate\./.test(host) ||
      /(?:^|\/)(?:certificate|cert|verify)\b/.test(path) ||
      /^(credly\.com|accredible\.com)$/.test(host)
    )
      return 'Certificate';
    if (/\.(?:vercel|netlify)\.app$|\.pages\.dev$|\.onrender\.com$|\.railway\.app$|\.github\.io$/.test(host))
      return 'Live demo';
    return 'Portfolio / other';
  } catch {
    return 'Other';
  }
}
function bodyContainsUrl(body: string, url: string) {
  return body.includes(url) || body.includes(url.replace(/\/+$/, ''));
}
function isGluedDuplicate(candidate: string, baseUrls: string[]) {
  const lower = candidate.toLowerCase();
  return baseUrls.some((base) => {
    const b = base.toLowerCase();
    return (
      lower !== b &&
      b.endsWith('/') &&
      lower.startsWith(b) &&
      /^[A-Za-z]{3,9}(?:20\d{2})?$/.test(candidate.slice(base.length))
    );
  });
}
const CP_RE =
  /\b(?:leetcode|codeforces|codechef|hackerrank|atcoder|icpc|knight|pupil|specialist|expert|grandmaster|candidate master|competitive programming|code jam|kick start|rating\s*:?\s*\d{3,4})\b/i;
const CERT_RE =
  /\b(?:certified|certification|certificate|coursera|udemy|credential|verified certificate|badge)\b/i;
function classifyAchievement(entryBody: string, sectionHeading: string) {
  // Check competitive programming before certification so CP titles/ratings are never misclassified.
  if (CP_RE.test(entryBody)) return 'Competitive Programming';
  if (/\bhackathon\b/i.test(entryBody)) return 'Hackathon';
  if (CERT_RE.test(entryBody)) return 'Certification';
  if (
    /\b(?:award(?:ed)?|winner|finalist|prize|medal|scholarship|honou?r|regionalist|rank(?:ed)?)\b/i.test(entryBody)
  )
    return 'Award';
  if (/^certifi(?:cations?|cates?)$/.test(sectionHeading.toLowerCase().replace(/[^a-z]/g, '')))
    return 'Certification';
  return 'Other';
}
function isCompatibleAchievementLink(achievementType: string, url: string) {
  const linkType = classifyLink(url);
  if (achievementType === 'Competitive Programming') return linkType === 'Coding profile';
  if (achievementType === 'Certification') return linkType === 'Certificate';
  if (achievementType === 'Hackathon' || achievementType === 'Award')
    return ['Certificate', 'Repository', 'Live demo'].includes(linkType);
  return false;
}
export function recognize(raw: string, links: string[] = [], sourceId = 'draft'): ExtractorResult {
  const start = performance.now(),
    text = normalize(raw),
    k = blankKnowledge(),
    warnings: string[] = [];
  let unassignedLinks = 0;
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\[Page \d+\]$/.test(l));
  const emails = [...new Set(text.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g) || [])];
  if (emails.length === 1) k.email = emails[0];
  else if (emails.length > 1) warnings.push('Multiple emails found; select the correct one.');
  const phone = text
    .match(/(?:\+\d{1,3}[ -]?)?(?:\(\d{2,4}\)[ -]?)?\d[\d ()-]{7,}\d/g)
    ?.find((p) => p.replace(/\D/g, '').length >= 10 && p.replace(/\D/g, '').length <= 15);
  if (phone) k.phone = phone.trim();
  const first = lines.find((l) => !/^(?:resume|curriculum vitae)$/i.test(l));
  if (first && /^[\p{L}][\p{L} .'-]{2,70}$/u.test(first) && first.split(/\s+/).length >= 2 && !matchHeading(first))
    k.name = first;
  const location = lines.slice(0, 8).find((l) => /^location\s*:/i.test(l));
  let locationExcerpt = '';
  if (location) {
    locationExcerpt = location;
    const pieces = location
      .replace(/^location\s*:\s*/i, '')
      .split(',')
      .map((v) => v.trim());
    k.location.city = pieces[0] || '';
    const cityCountry = pieces.length === 2 && !!callingCodeForCountry(pieces[1]);
    k.location.state = cityCountry ? '' : pieces[1] || '';
    k.location.country = cityCountry ? pieces[1] : pieces[2] || '';
  } else {
    // Also detect header locations like "Jabalpur, Madhya Pradesh, India" or "Bengaluru, India | +91 ...".
    for (const line of lines.slice(0, 8)) {
      if (matchHeading(line)) break;
      const segments = line.split(/\s*[|•·]\s*/).map((s) => s.trim());
      for (const seg of segments) {
        if (!seg || seg === k.name || seg.length > 80 || /@|https?:|\d/.test(seg)) continue;
        const pieces = seg
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean);
        if (pieces.length < 1 || pieces.length > 3) continue;
        const lastPiece = pieces[pieces.length - 1];
        if (!callingCodeForCountry(lastPiece)) continue;
        if (pieces.length === 3) {
          k.location.city = pieces[0];
          k.location.state = pieces[1];
          k.location.country = lastPiece;
        } else if (pieces.length === 2) {
          k.location.city = pieces[0];
          k.location.country = lastPiece;
        } else {
          k.location.country = lastPiece;
        }
        locationExcerpt = seg;
        break;
      }
      if (locationExcerpt) break;
    }
  }
  k.skills = extractSkills(text);
  const annotationUrls = dedupeUrls(links);
  const textUrls = dedupeUrls(
    (text.match(/https?:\/\/[^\s<>"')]+/g) || [])
      .map((u) => cleanUrl(u) || '')
      .filter((u) => u && !isGluedDuplicate(u, annotationUrls))
  );
  const urls = dedupeUrls([...annotationUrls, ...textUrls]);
  k.links = urls.map((url) => ({ type: classifyLink(url), url }));
  let section: HeadingTarget = 'ignore',
    block: string[] = [],
    sectionHeading = '';
  function flush() {
    if (section === 'skills') {
      k.skills = unique([...k.skills, ...explicitSkills(block.join('\n'))]);
      block = [];
      return;
    }
    if (!block.length || !['education', 'experience', 'projects', 'achievements'].includes(section)) {
      block = [];
      return;
    }
    const body = block.join('\n'),
      entry: Entry = {},
      years = body.match(/\b(?:19|20)\d{2}\b/g) || [];
    if (section === 'education') {
      const institutionLine = block.find((l) => /university|college|institute|school/i.test(l)) || '';
      const institutionParts = institutionLine.split(/\s+[|–—]\s+|,\s*/);
      entry.institution = institutionParts[0];
      entry.location = institutionParts.slice(1).join(', ');
      const degreeLine =
        block.find((l) => /bachelor|master|b\.?tech|m\.?tech|b\.?sc|m\.?sc|ph\.?d|diploma|b\.?e\.?\b/i.test(l)) ||
        '';
      const degreeMatch = degreeLine.match(
        /(?:Bachelor|Master)(?: of (?:Technology|Science|Engineering|Arts|Business Administration))?|B\.?\s?Tech\.?|M\.?\s?Tech\.?|B\.?Sc\.?|M\.?Sc\.?|Ph\.?D\.?|Diploma|B\.?E\.?/i
      );
      entry.degree = degreeMatch?.[0] || '';
      entry.specialization = degreeMatch
        ? degreeLine
            .slice((degreeMatch.index || 0) + degreeMatch[0].length)
            .replace(/^\s*(?:in\b|[-,:|])?\s*/i, '')
            .replace(/\s*(?:[|–—]|\b(?:19|20)\d{2}\b).*$/, '')
            .trim()
        : '';
      entry.startYear = years.length > 1 ? years[0] || '' : '';
      entry.graduationYear = years.at(-1) || '';
      entry.grade = body.match(/(?:cgpa|gpa|grade)\s*:?\s*([\d.]+(?:\s*\/\s*[\d.]+)?)/i)?.[1] || '';
      entry.notes = body;
    }
    if (section === 'experience') {
      const parts = block[0].split(/\s+[|–—]\s+|\s+at\s+/);
      entry.role = parts.length > 1 ? parts[0] : '';
      entry.company = parts.length > 1 ? parts[1] : block[0];
      entry.employmentType = body.match(/internship|intern|full-time|part-time|contract/i)?.[0] || '';
      const dates = body.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [];
      entry.startDate = dates[0] || '';
      entry.endDate = dates[1] || '';
      entry.responsibilities = body;
    }
    if (section === 'projects') {
      entry.name = block[0].split(/\s+[|–—]\s+/)[0];
      entry.description = block.slice(1).join('\n');
      const techLines = block
        .filter((l) => /^(?:technologies|tech stack|built with|tools)\s*:/i.test(l))
        .map((l) => l.replace(/^[^:]+:/, ''));
      const titleTech = block[0]
        .split(/\s+\|\s+/)
        .slice(1)
        .join(',');
      entry.technologies = unique([
        ...extractSkills(
          body.replace(/https?:\/\/[^\s]+/g, '').replace(/\b(?:GitHub|Live demo|Repository)\s*(?=https?:|$)/gm, '')
        ),
        ...explicitSkills([...techLines, titleTech].join('\n'))
      ]).join(', ');
      const localUrls = urls.filter((url) => bodyContainsUrl(body, url));
      const repos = localUrls.filter((u) => classifyLink(u) === 'Repository');
      const demos = localUrls.filter((u) => ['Live demo', 'Portfolio / other'].includes(classifyLink(u)));
      entry.repository = repos.length === 1 ? repos[0] : '';
      entry.liveDemo = demos.length === 1 ? demos[0] : '';
      if (repos.length > 1) unassignedLinks += repos.length;
      if (demos.length > 1) unassignedLinks += demos.length;
      entry.personalContributions = '';
    }
    if (section === 'achievements') {
      entry.type = classifyAchievement(body, sectionHeading);
      entry.title = block[0].replace(BULLET_RE, '').trim();
      entry.description = block.slice(1).join('\n');
      const localUrls = urls.filter((url) => bodyContainsUrl(body, url));
      const compatible = localUrls.filter((u) => isCompatibleAchievementLink(entry.type, u));
      const sameLineAsTitle = compatible.filter((u) => bodyContainsUrl(block[0], u));
      if (compatible.length === 1 && sameLineAsTitle.length === 1) entry.supportingLink = sameLineAsTitle[0];
      else if (block.length === 1 && compatible.length === 1) entry.supportingLink = compatible[0];
      else {
        entry.supportingLink = '';
        if (localUrls.length) unassignedLinks += localUrls.length;
      }
    }
    const rows = k[section as Section] as Entry[];
    const path = section + '.' + rows.length;
    const record = { origin: 'resume-extracted' as const, sourceId, method: 'parser' as const };
    k.provenance[path] = { ...record, excerpt: body.slice(0, 500) };
    for (const [key, value] of Object.entries(entry)) {
      if (!value || key === 'notes') continue;
      const line = block.find(line => line.includes(value));
      k.provenance[path + '.' + key] = {
        ...record, excerpt: (line || (body.includes(value) ? value : body)).slice(0, 500),
        explicit: body.includes(value), uncertain: !body.includes(value)
      };
    }
    rows.push(entry);
    block = [];
  }
  for (const line of text.split('\n')) {
    const matched = matchHeading(line);
    if (matched) {
      flush();
      section = matched;
      sectionHeading = line;
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^\[Page \d+\]$/.test(line.trim())) continue;
    if (
      section === 'education' &&
      block.some((l) => /university|college|institute|school/i.test(l)) &&
      /university|college|institute|school/i.test(line)
    ) {
      flush();
    }
    if (section === 'achievements' && block.length && BULLET_RE.test(line)) {
      flush();
    }
    if (section === 'experience' && block.length > 1 && !BULLET_RE.test(line) && /\s+(?:at|[|–—])\s+/.test(line)) {
      flush();
    }
    if (section === 'projects' && block.length > 1 && !BULLET_RE.test(line) && /\s+[|–—]\s+/.test(line)) {
      flush();
    }
    block.push(line.trim());
  }
  flush();
  for (const field of ['name', 'email', 'phone'] as const)
    if (k[field]) k.provenance[field] = { origin: 'resume-extracted', sourceId, excerpt: k[field] };
  k.skills.forEach((skill, i) => {
    const excerpt = lines.find(line => line.toLowerCase().includes(skill.toLowerCase()));
    k.provenance['skills.' + i] = {
      origin: 'resume-extracted', sourceId, excerpt: excerpt || skill, uncertain: !excerpt
    };
  });
  k.links.forEach((link, i) => {
    k.provenance['links.' + i] = { origin: 'resume-extracted', sourceId, excerpt: link.url };
  });
  if (k.location.city || k.location.state || k.location.country) {
    const locEv = { origin: 'resume-extracted' as const, sourceId, excerpt: locationExcerpt };
    k.provenance.location = locEv;
    for (const part of ['city', 'state', 'country'] as const) {
      if (k.location[part]) k.provenance[`location.${part}`] = locEv;
    }
  }
  if (unassignedLinks)
    warnings.push(
      `${unassignedLinks} ambiguous link association(s) were left unassigned in Professional profiles for manual selection.`
    );
  warnings.push(
    'Check entry boundaries, dates, reading order and link associations. Personal contributions are never inferred.'
  );
  return {
    knowledge: k,
    normalizedText: text,
    warnings,
    latencyMs: performance.now() - start,
    engine: 'deterministic'
  };
}
