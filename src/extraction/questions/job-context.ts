export interface JobContext {
  portalLabel: string;
  pageKind: 'listing' | 'application' | 'unknown';
  jobTitle: string;
  company: string;
  location: string;
  employmentType: string;
  jobId: string;
  applyCtaText: string;
  descriptionPreview: string;
}

function cleanText(text: string | null | undefined, max = 300): string {
  return (text || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function findApplyCta(doc: Document): string {
  const candidates = Array.from(
    doc.querySelectorAll('button, a, lyte-button, input[type="button"], [role="button"]')
  );
  for (const el of candidates) {
    const text = cleanText(el.textContent || el.getAttribute('value'), 60);
    if (/^(i['’]?m interested|apply now|apply for this job|apply today|start application)$/i.test(text)) {
      return text;
    }
  }
  return '';
}

function extractDescriptionPreview(doc: Document): string {
  const explicit = doc.querySelector(
    '#jobDescription, .cw-job-description, .jobs-description__content, [data-automation-id="jobPostingDescription"], .posting-page .section-wrapper'
  );
  if (explicit) return cleanText(explicit.textContent, 1200);

  for (const h of Array.from(doc.querySelectorAll('h2, h3'))) {
    const heading = cleanText(h.textContent, 80);
    if (/^job description$/i.test(heading)) {
      const siblingText = cleanText(h.nextElementSibling?.textContent, 1200);
      if (siblingText.length >= 40) return siblingText;
      const parentText = cleanText(h.parentElement?.textContent, 1200);
      if (parentText.length >= 40) return parentText;
    }
  }
  return '';
}

export function extractJobContext(doc: Document, hasApplicationForm: boolean, rawUrl?: string): JobContext {
  const urlStr = rawUrl || doc.location?.href || '';
  const title = cleanText(doc.title, 200);
  const ogSite = cleanText(doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content'), 100);

  let jobTitle = '';
  let company = ogSite;
  const details = Array.from(
    doc.querySelectorAll(
      '[itemprop="employmentType"], [itemprop="jobLocation"], [data-job-location], header, main li'
    )
  )
    .slice(0, 16)
    .map((el) => cleanText(el.textContent, 120))
    .join(' ');
  const location = details.match(/\b(remote job|remote|hybrid|on[- ]?site)\b/i)?.[0] || '';
  const employmentType = details.match(/\b(full[- ]?time|part[- ]?time|internship|contract)\b/i)?.[0] || '';
  let jobId = '';
  const applyCtaText = findApplyCta(doc);
  const descriptionPreview = extractDescriptionPreview(doc);

  const pathId = urlStr.match(/\/(?:careers|jobs|postings)\/(\d+)\b/i);
  if (pathId) jobId = pathId[1];
  if (!jobId) {
    const jobAttr = doc.querySelector('[data-job-id], [data-posting-id]');
    jobId = cleanText(jobAttr?.getAttribute('data-job-id') || jobAttr?.getAttribute('data-posting-id'), 80);
  }

  const h1s = Array.from(doc.querySelectorAll('h1, [role=heading][aria-level="1"]'))
    .map((h) => cleanText(h.textContent, 140))
    .filter(Boolean);
  const preferredH1 =
    h1s.find((h) => !/^(join us|attach your resume.*|application form|apply now)$/i.test(h)) || h1s[0] || '';
  jobTitle = preferredH1 || cleanText(title.split(/\s+[|\-·]\s+/)[0], 140);
  const titleParts = title
    .split(/\s+[-|·]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!company && titleParts.length >= 2) {
    company = cleanText(titleParts.find((p) => p.toLowerCase() !== jobTitle.toLowerCase()) || '', 100);
  }
  const pageKind: JobContext['pageKind'] = hasApplicationForm
    ? 'application'
    : applyCtaText && (!!jobTitle || !!descriptionPreview)
      ? 'listing'
      : 'unknown';

  return {
    portalLabel: 'Web page',
    pageKind,
    jobTitle,
    company,
    location,
    employmentType,
    jobId,
    applyCtaText,
    descriptionPreview
  };
}
