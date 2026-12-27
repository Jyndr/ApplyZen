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
    '[itemprop="description"], .job-description, [data-job-description], #jobDescription, .cw-job-description, .jobs-description__content, [data-automation-id="jobPostingDescription"], .posting-page .section-wrapper'
  );
  if (explicit && !explicit.querySelector('form,input,textarea,select')) return cleanText(explicit.textContent, 1200);

  for (const h of Array.from(doc.querySelectorAll('h2, h3'))) {
    const heading = cleanText(h.textContent, 80);
    if (/^(?:job description|about (?:the |this )?role|(?:job |key )?requirements|responsibilities|what you.ll do|qualifications):?$/i.test(heading)) {
      const parts: string[] = [];
      for (let n = h.nextElementSibling; n && parts.length < 10; n = n.nextElementSibling) {
        if (n.matches('form,dialog,label,button,input,textarea,select,aside,footer,script,style,[hidden]') ||
            n.querySelector('form,input,textarea,select,[contenteditable],[role=textbox]')) break;
        const visible = cleanText((n as HTMLElement).innerText, 1200);
        if (visible) parts.push(visible);
      }
      if (parts.length) return cleanText(parts.join(' '), 1200);
    }
  }
  return '';
}

export function extractJobContext(doc: Document, hasApplicationForm: boolean, rawUrl?: string): JobContext {
  const urlStr = rawUrl || doc.location?.href || '';
  const title = cleanText(doc.title, 200);
  const ogSite = cleanText(doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content'), 100);

  let jobTitle = '';
  let company = cleanText(doc.querySelector('[itemprop=hiringOrganization] [itemprop=name], [itemprop=hiringOrganization], [data-company-name]')?.textContent, 100) || ogSite;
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
  jobTitle = cleanText(doc.querySelector('[itemtype*="JobPosting"] [itemprop=title], [data-job-title]')?.textContent, 140) || preferredH1 || cleanText(title.split(/\s+[|\-·]\s+/)[0], 140);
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
