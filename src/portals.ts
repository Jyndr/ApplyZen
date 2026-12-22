export type PortalId =
  | 'zoho-recruit'
  | 'google-forms'
  | 'microsoft-forms'
  | 'webflow-custom'
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'workday'
  | 'workable'
  | 'smartrecruiters'
  | 'icims'
  | 'taleo'
  | 'jobvite'
  | 'bamboohr'
  | 'oracle'
  | 'linkedin'
  | 'wellfound'
  | 'yc'
  | 'internshala'
  | 'cutshort'
  | 'instahyre'
  | 'generic';

export interface PortalInfo {
  id: PortalId;
  label: string;
}

export interface JobContext {
  portal: PortalId;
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

export function detectPortal(doc: Document, rawUrl?: string): PortalInfo {
  const urlStr = rawUrl || doc.location?.href || '';
  let host = '';
  let pathname = '';
  try {
    const u = new URL(urlStr);
    host = u.hostname.toLowerCase();
    pathname = u.pathname.toLowerCase();
  } catch {
    // Fallback to DOM-only signals for synthetic about:blank/srcdoc documents.
  }

  if (
    host.includes('zohorecruit.') ||
    host.includes('recruit.zoho.') ||
    doc.querySelector('rec-form-component, career-website-detail, lyte-fileupload, crux-text-component')
  ) {
    return { id: 'zoho-recruit', label: 'Zoho Recruit' };
  }
  if (
    (host === 'docs.google.com' && pathname.includes('/forms')) ||
    doc.querySelector('form[action*="formResponse"]')
  ) {
    return { id: 'google-forms', label: 'Google Forms' };
  }
  if (host === 'forms.office.com' || host === 'forms.microsoft.com') {
    return { id: 'microsoft-forms', label: 'Microsoft Forms' };
  }
  if (
    host.includes('greenhouse.io') ||
    doc.querySelector('#application_form[action*="greenhouse"], form[action*="boards.greenhouse"]')
  ) {
    return { id: 'greenhouse', label: 'Greenhouse' };
  }
  if (host.includes('lever.co')) return { id: 'lever', label: 'Lever' };
  if (host.includes('ashbyhq.com')) return { id: 'ashby', label: 'Ashby' };
  if (host.includes('myworkdayjobs.com') || host.includes('myworkdaysite.com')) {
    return { id: 'workday', label: 'Workday' };
  }
  if (host.includes('workable.com')) return { id: 'workable', label: 'Workable' };
  if (host.includes('smartrecruiters.com')) return { id: 'smartrecruiters', label: 'SmartRecruiters' };
  if (host.includes('icims.com')) return { id: 'icims', label: 'iCIMS' };
  if (host.includes('taleo.net')) return { id: 'taleo', label: 'Taleo' };
  if (host.includes('jobvite.com')) return { id: 'jobvite', label: 'Jobvite' };
  if (host.includes('bamboohr.com')) return { id: 'bamboohr', label: 'BambooHR' };
  if (host.includes('oraclecloud.com') && pathname.includes('candidateexperience')) {
    return { id: 'oracle', label: 'Oracle Recruiting' };
  }
  if (host.includes('linkedin.com')) return { id: 'linkedin', label: 'LinkedIn' };
  if (host.includes('wellfound.com')) return { id: 'wellfound', label: 'Wellfound' };
  if (host.includes('workatastartup.com')) return { id: 'yc', label: 'YC Work at a Startup' };
  if (host.includes('internshala.com')) return { id: 'internshala', label: 'Internshala' };
  if (host.includes('cutshort.io')) return { id: 'cutshort', label: 'Cutshort' };
  if (host.includes('instahyre.com')) return { id: 'instahyre', label: 'Instahyre' };

  if (doc.querySelector('form.w-form, form[id^="wf-form-"], [data-wf-site]')) {
    return { id: 'webflow-custom', label: 'Web application form' };
  }

  return { id: 'generic', label: 'Web page' };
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

export function extractJobContext(
  doc: Document,
  hasApplicationForm: boolean,
  rawUrl?: string
): JobContext {
  const portal = detectPortal(doc, rawUrl);
  const urlStr = rawUrl || doc.location?.href || '';
  const title = cleanText(doc.title, 200);
  const ogSite = cleanText(
    doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content'),
    100
  );

  let jobTitle = '';
  let company = ogSite;
  let location = '';
  let employmentType = '';
  let jobId = '';
  const applyCtaText = findApplyCta(doc);
  const descriptionPreview = extractDescriptionPreview(doc);

  const zohoIdMatch = urlStr.match(/\/Careers\/(\d+)/i);
  if (zohoIdMatch) jobId = zohoIdMatch[1];
  if (!jobId) {
    const jobAttr = doc.querySelector('[data-job-id], [data-posting-id]');
    jobId = cleanText(
      jobAttr?.getAttribute('data-job-id') || jobAttr?.getAttribute('data-posting-id'),
      80
    );
  }

  if (portal.id === 'zoho-recruit') {
    jobTitle = cleanText(doc.querySelector('h1.job_detil, h1')?.textContent, 140);
    const titleParts = title.split(/\s+[-|]\s+/).map(p => p.trim()).filter(Boolean);
    if (!company && titleParts.length >= 2 && titleParts[0].toLowerCase() !== jobTitle.toLowerCase()) {
      company = cleanText(titleParts[0], 100);
    }
    const infoNodes = Array.from(
      doc.querySelectorAll('.cw-summary-list li, .cw-job-info li, .cw-header, .crc-job-info > div')
    );
    for (const node of infoNodes) {
      const txt = cleanText(node.textContent, 120);
      if (!employmentType && /\b(full[- ]?time|part[- ]?time|internship|contract)\b/i.test(txt)) {
        const m = txt.match(/\b(full[- ]?time|part[- ]?time|internship|contract)\b/i);
        if (m) employmentType = m[1];
      }
      if (!location && /\b(remote|hybrid|on[- ]?site)\b/i.test(txt)) {
        const m = txt.match(/\b(remote job|remote|hybrid|on[- ]?site)\b/i);
        if (m) location = m[1];
      }
    }
  } else if (portal.id === 'google-forms') {
    const formHeading = cleanText(
      doc.querySelector('[role="heading"][aria-level="1"], .F9yp7e, h1')?.textContent,
      140
    );
    jobTitle = formHeading || cleanText(title.replace(/\s*-\s*Google Forms$/i, ''), 140);
  } else {
    const h1s = Array.from(doc.querySelectorAll('h1')).map(h => cleanText(h.textContent, 140)).filter(Boolean);
    const preferredH1 = h1s.find(h => !/^(join us|attach your resume.*|application form|apply now)$/i.test(h)) || h1s[0] || '';
    jobTitle = preferredH1 || cleanText(title.split(/\s+[|\-·]\s+/)[0], 140);
    const titleParts = title.split(/\s+[-|·]\s+/).map(p => p.trim()).filter(Boolean);
    if (!company && titleParts.length >= 2) {
      company = cleanText(titleParts.find(p => p.toLowerCase() !== jobTitle.toLowerCase()) || '', 100);
    }
  }

  if (!company && urlStr) {
    try {
      const host = new URL(urlStr).hostname.replace(/^www\./, '');
      const isIpOrLocal = host === 'localhost' || /^\d+(?:\.\d+){3}$/.test(host) || host.includes(':');
      const parts = host.split('.');
      if (
        !isIpOrLocal &&
        parts.length >= 2 &&
        !/^(docs|forms|boards|jobs|apply|careers|zohorecruit|myworkdayjobs|jobsearch|job-boards)$/i.test(parts[0])
      ) {
        company = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
      }
    } catch {
      // Ignore invalid URL.
    }
  }

  const hasZohoForm =
    portal.id === 'zoho-recruit' &&
    !!doc.querySelector('rec-form-component, portal-easy-apply, portal-manual-apply');
  const pageKind: JobContext['pageKind'] =
    hasApplicationForm || hasZohoForm
      ? 'application'
      : applyCtaText && (!!jobTitle || !!descriptionPreview)
        ? 'listing'
        : 'unknown';

  return {
    portal: portal.id,
    portalLabel: portal.label,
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
