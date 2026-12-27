import { whatsAppIntent } from './whatsapp';
import { localizedContact, localizedContactToken } from './localized-contact';
import { applicationFact, isAcademicIdentifier } from './application-facts';
import type { WidgetAdapter } from '../questions/widget-model';

export type FieldStatus = 'recognized' | 'ambiguous' | 'unsupported' | 'ignored';
export type FieldConfidence = 'high' | 'medium' | 'low';

export type CanonicalField =
  | 'fullName'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'salutation'
  | 'email'
  | 'phone'
  | 'whatsapp'
  | 'phoneCountryCode'
  | 'phoneExtension'
  | 'consent'
  | 'location'
  | 'city'
  | 'state'
  | 'country'
  | 'postalCode'
  | 'street'
  | 'linkedin'
  | 'github'
  | 'portfolio'
  | 'codingProfile'
  | 'resume'
  | 'coverLetter'
  | 'photo'
  | 'relocation'
  | 'workAuthorization'
  | 'availability'
  | 'noticePeriod'
  | 'expectedCompensation'
  | 'specialization'
  | 'experience'
  | 'experienceSummary'
  | 'institution'
  | 'degree'
  | 'graduationYear'
  | 'gpa'
  | 'company'
  | 'role'
  | 'workPreference'
  | 'priorExperience'
  | 'currentEmployment'
  | 'positionApplied'
  | 'skills'
  | 'openQuestion';

export const canonicalFieldLabels: Record<CanonicalField, string> = {
  fullName: 'Full name',
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  salutation: 'Salutation',
  email: 'Email',
  phone: 'Phone',
  whatsapp: 'WhatsApp number',
  phoneCountryCode: 'Country calling code',
  phoneExtension: 'Phone extension',
  consent: 'Declaration / Consent',
  location: 'Location',
  city: 'City',
  state: 'State / Province',
  country: 'Country',
  postalCode: 'Postal code',
  street: 'Street address',
  linkedin: 'LinkedIn URL',
  github: 'GitHub URL',
  portfolio: 'Portfolio / Website',
  codingProfile: 'Coding profile',
  resume: 'Resume / CV upload',
  coverLetter: 'Cover letter',
  photo: 'Photo upload',
  relocation: 'Willing to relocate',
  workAuthorization: 'Work authorization',
  availability: 'Availability / Start date',
  noticePeriod: 'Notice period',
  expectedCompensation: 'Expected compensation',
  specialization: 'Field of study',
  experience: 'Work experience',
  experienceSummary: 'Experience summary',
  institution: 'Institution',
  degree: 'Degree',
  graduationYear: 'Graduation year',
  gpa: 'CGPA / GPA',
  company: 'Company',
  role: 'Role / Title',
  workPreference: 'Work preference',
  priorExperience: 'Prior experience',
  currentEmployment: 'Current employment',
  positionApplied: 'Position applied for',
  skills: 'Skills',
  openQuestion: 'Open-ended question'
};

export interface RawFieldDescriptor {
  key: string;
  tag: string;
  type: string;
  role?: string;
  label: string;
  labelSource:
    | 'aria-labelledby'
    | 'aria-label'
    | 'label-for'
    | 'wrapping-label'
    | 'legend'
    | 'placeholder'
    | 'attribute'
    | 'none';
  name: string;
  id: string;
  autocomplete: string;
  placeholder: string;
  required: boolean;
  multiple?: boolean;
  accept?: string;
  maxFileBytes?: number;
  maxLength?: number;
  options?: string[];
  instructions?: string;
  sectionContext?: string;
  pattern?: string;
  limits?: {
    minSelect?: number;
    maxSelect?: number;
    exactSelect?: number;
    selectAll?: boolean;
    maxLength?: number;
    wordLimit?: number;
    charLimit?: number;
  };
  currentValue?: string;
  existingValue: boolean;
  isCustomWidget: boolean;
  widgetAdapter?: WidgetAdapter;
  formIndex: number;
}

export interface DetectedField extends RawFieldDescriptor {
  status: FieldStatus;
  canonical?: CanonicalField;
  confidence: FieldConfidence;
  reason: string;
}

export interface ScanSummary {
  total: number;
  active: number;
  recognized: number;
  ambiguous: number;
  unsupported: number;
  ignored: number;
  withExistingValue: number;
  isApplicationForm: boolean;
}

const AUTOCOMPLETE_MAP: Record<string, CanonicalField> = {
  name: 'fullName',
  'given-name': 'firstName',
  'additional-name': 'middleName',
  'family-name': 'lastName',
  email: 'email',
  tel: 'phone',
  'tel-national': 'phone',
  'tel-country-code': 'phoneCountryCode',
  'tel-extension': 'phoneExtension',
  country: 'country',
  'country-name': 'country',
  'address-level1': 'state',
  'address-level2': 'city',
  'postal-code': 'postalCode',
  'street-address': 'street',
  'address-line1': 'street',
  organization: 'company',
  'organization-title': 'role'
};

const IGNORED_INPUT_TYPES = new Set(['password', 'hidden', 'submit', 'button', 'reset', 'image']);
const IGNORED_AUTOCOMPLETE_RE =
  /\b(?:current-password|new-password|one-time-code|cc-[a-z-]+|transaction-[a-z-]+)\b/i;
const CAPTCHA_RE =
  /\b(?:payment|credit card|debit card|card number|cvv|cvc|bank account|routing number|social security|ssn|passport|authentication|access token|api key|secret|password)\b|\b(?:captcha|recaptcha|hcaptcha|turnstile|cf-turnstile|verify you are human|security code|type below image text|anti-?bot|otp|one[- ]time password)\b/i;
const AMBIGUOUS_LABEL_RE =
  /^(?:code|other|misc|id|ref|reference|value|field|input|answer|question|dynamic question|select|choose|option|text|info|details?)$/i;

const GRADUATION_YEAR_RE = /\b(?:graduation\s+year|passing\s+year|year\s+of\s+graduation|expected\s+graduation|grad\s+yr)\b/i;

const ALIAS_RULES: Array<{ field: CanonicalField; pattern: RegExp; confidence: FieldConfidence; label: string }> =
  [
    {
      field: 'consent',
      pattern:
        /\b(?:i\s+(?:agree|consent|acknowledge|certify|attest|confirm|declare|understand|have\s+read)|privacy\s+(?:policy|notice|statement)|terms\s+(?:and\s+conditions|of\s+(?:use|service))|data\s+protection|gdpr|legal\s+declaration|acknowledg(?:e|ment)|candidate\s+declaration|background\s+check\s+consent|sms\s+consent|consent\s+to\s+(?:receive|process|the))\b/i,
      confidence: 'high',
      label: 'consent/legal declaration'
    },
    { field: 'linkedin', pattern: /\blinked\s*-?\s*in\b/i, confidence: 'high', label: 'LinkedIn alias' },
    { field: 'github', pattern: /\bgit\s*-?\s*hub\b/i, confidence: 'high', label: 'GitHub alias' },
    {
      field: 'codingProfile',
      pattern:
        /\b(?:dsa\s+(?:coding\s+)?profile|leetcode|codeforces|codechef|hackerrank|atcoder|codolio|coding(?:\s+challenge)?\s+profile|competitive programming profile)\b/i,
      confidence: 'high',
      label: 'coding profile alias'
    },
    {
      field: 'portfolio',
      pattern: /\b(?:portfolio|personal website|personal site|website url|homepage|blog url)\b/i,
      confidence: 'high',
      label: 'portfolio/website alias'
    },
    {
      field: 'photo',
      pattern: /\b(?:photo|headshot|profile\s+picture|photograph|avatar)\b/i,
      confidence: 'high',
      label: 'photo alias'
    },
    { field: 'coverLetter', pattern: /\bcover\s*letter\b/i, confidence: 'high', label: 'cover letter alias' },
    {
      field: 'resume',
      pattern: /\b(?:resume|cv|curriculum vitae|easy apply)\b/i,
      confidence: 'high',
      label: 'resume upload alias'
    },
    {
      field: 'email',
      pattern: /\be\s*-?\s*mail(?:\s+address)?\b/i,
      confidence: 'high',
      label: 'email alias'
    },
    {
      field: 'phoneCountryCode',
      pattern:
        /\b(?:country\s*(?:phone|calling|dial(?:l?ing)?)\s*code|phone\s*country\s*code|dial(?:l?ing)?\s*code|calling\s*code|isd\s*code|phone\s*code|country\s*code|area\s*code\s*\/?\s*country\s*code)\b/i,
      confidence: 'high',
      label: 'country calling code alias'
    },
    {
      field: 'phoneExtension',
      pattern: /\b(?:phone\s*ext(?:ension)?|ext(?:ension)?)\b/i,
      confidence: 'high',
      label: 'phone extension alias'
    },
    {
      field: 'phone',
      pattern:
        /\b(?:phone(?:\s+number|\s+no\.?)?|mobile(?:\s+number)?|cell(?:\s+phone)?|contact\s+number|telephone)\b/i,
      confidence: 'high',
      label: 'phone alias'
    },
    { field: 'salutation', pattern: /\bsalutation\b/i, confidence: 'high', label: 'salutation alias' },
    {
      field: 'firstName',
      pattern: /^(?!.*\bpreferred\b).*\b(?:first\s+name|given\s+name|forename)\b/i,
      confidence: 'high',
      label: 'first name alias'
    },
    {
      field: 'middleName',
      pattern: /\b(?:middle|additional)\s+names?\b(?!\s+initial)/i,
      confidence: 'high',
      label: 'middle name alias'
    },
    {
      field: 'lastName',
      pattern: /\b(?:last\s+name|family\s+name|surname)\b/i,
      confidence: 'high',
      label: 'last name alias'
    },
    {
      field: 'fullName',
      pattern:
        /^(?!.*\bpreferred\b).*\b(?:full\s+name|your\s+name|candidate\s+name|applicant\s+name|legal\s+name|^name$)\b/i,
      confidence: 'high',
      label: 'full name alias'
    },
    {
      field: 'relocation',
      pattern: /\b(?:willing\s+to\s+relocate|relocation|open\s+to\s+relocat)\b/i,
      confidence: 'high',
      label: 'relocation alias'
    },
    {
      field: 'workAuthorization',
      pattern:
        /\b(?:work\s+authori[sz]ation|visa\s+sponsorship|require\s+sponsorship|authorized\s+to\s+work|eligible\s+to\s+work)\b/i,
      confidence: 'high',
      label: 'work authorization alias'
    },
    { field: 'noticePeriod', pattern: /\bnotice\s+period\b/i, confidence: 'high', label: 'notice period alias' },
    {
      field: 'availability',
      pattern:
        /\b(?:availability|available\s+to\s+start|earliest\s+start|start\s+date|when\s+can\s+you\s+start|joining\s+date)\b/i,
      confidence: 'high',
      label: 'availability alias'
    },
    {
      field: 'expectedCompensation',
      pattern:
        /\b(?:expected\s+(?:salary|ctc|compensation|pay)|salary\s+expectation|desired\s+salary|compensation|expected\s+lpa)\b/i,
      confidence: 'high',
      label: 'compensation alias'
    },
    {
      field: 'postalCode',
      pattern: /\b(?:post(?:al\s+code|code)|zip\s*\/?\s*postal\s*code|zip\s*code|pin\s*code|pincode)\b/i,
      confidence: 'high',
      label: 'postal code alias'
    },
    {
      field: 'city',
      pattern: /\b(?:current\s+)?city\b|\bwohnort\b|\bcurrent\s+loc\.?(?:\b|$)/i,
      confidence: 'medium',
      label: 'city alias'
    },
    { field: 'country', pattern: /\bcountry\b/i, confidence: 'medium', label: 'country alias' },
    {
      field: 'state',
      pattern: /\b(?:state|state\s*\/\s*province|province|region)\b/i,
      confidence: 'medium',
      label: 'state/province alias'
    },
    {
      field: 'location',
      pattern: /\b(?:location|where\s+are\s+you\s+based|work\s+mode|remote|on[\s-]?site|hybrid)\b/i,
      confidence: 'medium',
      label: 'location alias'
    },
    {
      field: 'street',
      pattern:
        /\b(?:street(?:\s+address)?|address(?:\s+line)?|residential\s+address|mailing\s+address|current\s+address|^address$)\b/i,
      confidence: 'medium',
      label: 'street address alias'
    },
    {
      field: 'specialization',
      pattern: /\b(?:field of study|major(?=$|\s*(?:[.?*:/,(]|of study\b|field\b|subject\b|or\b))|department|speciali[sz]ation|branch|stream)\b/i,
      confidence: 'high',
      label: 'field of study'
    },
    {
      field: 'experienceSummary',
      pattern: /\bexperience\s+summary\b/i,
      confidence: 'high',
      label: 'experience summary'
    },
    {
      field: 'experience',
      pattern: /\b(?:work experience|employment history|professional experience)\b/i,
      confidence: 'medium',
      label: 'work history'
    },
    {
      field: 'graduationYear',
      pattern: GRADUATION_YEAR_RE,
      confidence: 'high',
      label: 'graduation year alias'
    },
    {
      field: 'institution',
      pattern: /\b(?:university|college|clg\.?|school|institute(?:\s*\/\s*school)?|institution|alma\s+mater)\b/i,
      confidence: 'medium',
      label: 'institution alias'
    },
    {
      field: 'degree',
      pattern: /\b(?:degree|qualification|program\s+of\s+study)\b/i,
      confidence: 'medium',
      label: 'degree alias'
    },
    { field: 'gpa', pattern: /\b(?:cgpa|gpa|grade\s+point)\b/i, confidence: 'high', label: 'GPA/CGPA alias' },
    {
      field: 'positionApplied',
      pattern: /\b(?:position\s+applied(?:\s+for)?|applying\s+for|role\s+applied(?:\s+for)?)\b/i,
      confidence: 'high',
      label: 'position applied alias'
    },
    {
      field: 'company',
      pattern: /\b(?:current\s+company|current\s+employer|employer|organization|company(?:\s+name)?)\b/i,
      confidence: 'medium',
      label: 'company alias'
    },
    {
      field: 'role',
      pattern:
        /\b(?:current\s+job\s+title|job\s+title|current\s+role|occupation(?:\s*\/\s*title)?|position\s+title|designation)\b/i,
      confidence: 'medium',
      label: 'role alias'
    },
    {
      field: 'skills',
      pattern:
        /\b(?:skill\s*set|skills|key\s+skills|technical\s+skills|technologies|tech\s+stack|programming\s+languages)\b/i,
      confidence: 'medium',
      label: 'skills alias'
    },
    {
      field: 'openQuestion',
      pattern:
        /\b(?:tell\s+us\s+more|about\s+yourself|why\s+do\s+you\s+want|why\s+this\s+company|additional\s+information|anything\s+else|summary|bio)\b/i,
      confidence: 'medium',
      label: 'open-ended prompt'
    }
  ];

export function normalizeText(value: string): string {
  // NFKC converts fullwidth punctuation/spaces (e.g., "E－mail address") to ASCII equivalents.
  const nfkc = value
    .normalize('NFKC')
    .replace(/[*:\s]+$/g, '')
    .trim();
  // Collapse visual letter-spacing runs like "F i r s t  n a m e" -> "First name".
  const collapsed = nfkc
    .split(/\s{2,}/)
    .map((seg) => (/^(?:[A-Za-z]\s){2,}[A-Za-z]$/.test(seg) ? seg.replace(/\s+/g, '') : seg))
    .join(' ');
  return collapsed.replace(/\s+/g, ' ').trim();
}

export function classifyField(raw: RawFieldDescriptor): DetectedField {
  const inputType = raw.type.toLowerCase();
  const label = normalizeText(raw.label);
  const autoTokens = raw.autocomplete.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const combinedHint = [label, raw.name, raw.id, raw.placeholder].filter(Boolean).join(' ');

  if (IGNORED_INPUT_TYPES.has(inputType)) {
    return {
      ...raw,
      status: 'ignored',
      confidence: 'high',
      reason:
        inputType === 'password'
          ? 'excluded password field (never collected)'
          : `excluded non-entry input type "${inputType}"`
    };
  }

  if (IGNORED_AUTOCOMPLETE_RE.test(raw.autocomplete)) {
    return {
      ...raw,
      status: 'ignored',
      confidence: 'high',
      reason: `excluded sensitive autocomplete "${raw.autocomplete}"`
    };
  }

  if (CAPTCHA_RE.test(combinedHint)) {
    return {
      ...raw,
      status: 'ignored',
      confidence: 'high',
      reason: 'excluded verification / anti-bot field'
    };
  }

  if (raw.isCustomWidget && !raw.widgetAdapter) {
    const classified = classifyField({ ...raw, isCustomWidget: false });
    return {
      ...classified,
      isCustomWidget: true,
      status: 'unsupported',
      reason: `Custom ${raw.role || 'control'} — select manually; saved answers remain copyable`
    };
  }

  // Resolve question intent before factual aliases or browser autocomplete.
  // Combine label and associated description/instructions so constraints like "Select top 3" are never missed.
  const question = [label || raw.placeholder, raw.instructions ? normalizeText(raw.instructions) : '']
    .filter(Boolean)
    .join(' ');
  const defer = (reason: string): DetectedField => ({ ...raw, status: 'ambiguous', confidence: 'low', reason });
  // The profile stores primary contact and current residence only. A qualifier
  // requesting a different fact must not inherit those values through an alias.
  if (/\b(?:emergency contact|references?|referee|guardian|parent|supervisor)\b/i.test(raw.sectionContext || '') &&
      /\b(?:name|address|contact|phone|mobile|email|telephone)\b/i.test(question))
    return defer('The surrounding section requests another person’s information');
  if (/\b(?:employer|company|school|college|university|office|campus)\s+(?:address|city|state|phone|country|email)\b/i.test(question) ||
      /\b(?:may we contact|(?:academic|co[- ]?op|course|college) credits?|accreditation|(?:education|employment|career) gaps?|(?:job|employment) end|disciplinary|convicted|minimum gpa|gpa (?:scale|greater|at least|on)|failed (?:any )?(?:courses?|classes)|months until|semesters completed|(?:board|school|exam(?:ination)?) (?:scores?|grades?|percentage|marks)|school board)\b/i.test(question))
    return defer('A different record or explicit confirmation is required');
  if (/\b(?:months?|years?)\b.*\b(?:experience|employment)\b|\bexperience\b.*\b(?:years?|months?)\b/i.test(question))
    return defer('A duration cannot be answered by a list of jobs');
  if (/^(?:(?:applicant|your|legal) )?(?:name (?:in )?)?(?:last,\s*first(?: format)?|first and middle names?|initials only|middle initial)\??$/i.test(label))
    return { ...raw, canonical: 'fullName', status: 'recognized', confidence: 'high', reason: 'Explicit name format' };
  if (/^(?:city,? state,? (?:and )?country|city\s*\/\s*state\s*\/\s*country)(?: in one line)?$/i.test(label))
    return { ...raw, status: 'recognized', canonical: 'location', confidence: 'high', reason: 'Combined residence' };
  if (/^(?:what|which) city (?:do you live in|are you (?:currently )?(?:based|living) in)\??$/i.test(label))
    return { ...raw, status: 'recognized', canonical: 'city', confidence: 'high', reason: 'Residence city' };
  if (/^(?:work mode|work arrangement)$/i.test(label) && raw.options?.length)
    return { ...raw, status: 'recognized', canonical: 'workPreference', confidence: 'high', reason: 'Work arrangement options' };
  if (!raw.instructions && raw.multiple && raw.options?.length && !raw.limits?.maxSelect && !raw.limits?.exactSelect &&
      /^(?:(?:select|which|choose|pick) )?(?:databases|frontend frameworks|developer tools|tools)(?: do you (?:use|know))?\??$/i.test(label))
    return { ...raw, status: 'recognized', canonical: 'skills', confidence: 'high', reason: 'Listed technology options' };
  if (/\b(?:not skills|strongest technology|availability (?:on|for)|current employer and|currently outside|located in|other than listed|if .*relocat|only if|or work onsite|degree completed|highest completed|last completed|before current|unavailable between|(?:if|whether) currently enrolled)\b/i.test(question))
    return defer('Conditional question or distinct record requires review');
  if (inputType !== 'file' && (/\b(?:outline|discuss|walk us through|what makes|how would|how could|what would|tell us|why|explain|describe)\b/i.test(question) ||
      /[?].+[?]|[•▪●]/.test(question)) && !/how did you hear/i.test(question) && !applicationFact(question) &&
      !/\b(?:phone|e-?mail|sponsorship|consent|certify|agree)\b/i.test(question))
    return { ...raw, status: 'recognized', canonical: 'openQuestion', confidence: 'medium', reason: 'Narrative screening prompt' };
  const whatsApp = whatsAppIntent(raw);
  if (whatsApp === 'number')
    return { ...raw, status: 'recognized', canonical: 'whatsapp', confidence: 'high', reason: 'WhatsApp contact number' };
  if (whatsApp === 'manual') return defer('Review this WhatsApp question on the website');
  if (
    /\b(?:work|corporate|business|academic|university|alternate|alternative|secondary|backup)\b.*\b(?:e[- ]?mail|phone|telephone|mobile)\b|\b(?:mailing|permanent)\s+address\b|\bbackground\s+(?:screening|check)\b|\bcountry\s+of\s+birth\b/i.test(
      question
    )
  )
    return defer('Requested contact or address variant is not represented by the primary profile fact');
  if (
    /\b(?:phone|mobile|telephone)(?:\s+no\.?)?\b.*\b(?:including|with|incl\.?)\s+(?:the\s+)?(?:country\s+code|isd)\b/i.test(
      question
    )
  )
    return {
      ...raw,
      status: 'recognized',
      canonical: 'phone',
      confidence: 'high',
      reason: 'Complete international phone number requested'
    };

  // File upload requirements vs plain URL/link text fields (never misclassify Drive/URL inputs as resume file uploads).
  if (
    inputType !== 'file' &&
    /\b(?:resume|cv|curriculum\s+vitae|transcript|certificate)\b/i.test(question) &&
    /\b(?:link|url|drive|dropbox|onedrive|hosted|shareable|paste)\b/i.test(question)
  )
    return defer('Requests a document link/URL rather than a file upload or personal website');
  if (
    inputType !== 'file' &&
    /\bportfolio\b/i.test(question) &&
    /\b(?:drive|dropbox|onedrive|pdf|shareable)\b/i.test(question)
  )
    return defer('Requests a hosted document link rather than a personal portfolio website');

  // Personal profile URLs vs project-specific repository / demo URLs.
  if (
    /\b(?:project|repo(?:sitory)?|app|solution|submission|assignment|case\s+study|deployed|live\s+demo|best\s+work)\b/i.test(
      question
    ) &&
    /\b(?:git\s*-?\s*hub|url|link|repo(?:sitory)?|demo|website|site|code\s+sample)\b/i.test(question)
  )
    return defer('Requests a specific project repository or demo URL, not a personal profile URL');

  if (isAcademicIdentifier(question)) return defer('Enter your academic identifier on the website');

  // University information vs academic / cohort / entrance rankings, percentiles, or tiers.
  if (
    /\b(?:rank(?:ing|ed)?|tier|percentile|top\s+\d+%|cohort|standing|position\s+in\s+(?:class|cohort|batch)|merit\s+list)\b/i.test(
      question
    )
  )
    return defer('Requests an academic, institution, or cohort ranking rather than institution identity or GPA');

  // An education record's name and graduation year cannot answer other attendance or date questions.
  const prompt = label || raw.placeholder || '';
  if (
    /\b(?:universit(?:y|ies)|college|school|institute|institution|education|degree|graduation|enrol(?:l)?ment|admission)\b/i.test(prompt) &&
    (/\b(?:dates?|months?|when|mm|dd)\b/i.test(prompt) ||
      (/\byears?\b/i.test(prompt) && !GRADUATION_YEAR_RE.test(prompt)) ||
      ['date', 'month', 'datetime-local'].includes(inputType))
  )
    return defer('Education date or duration needs a more specific answer');

  const fact = applicationFact(question);
  if (fact && (fact === 'availability' || (raw.options?.length && !raw.multiple)))
    return {
      ...raw,
      status: 'recognized',
      canonical: fact,
      confidence: 'high',
      reason: 'Explicit application question'
    };

  // Research / subjective / opinion / candidate-specific prompts.
  if (
    /\b(?:research\s+(?:area|interest|topic|paper|focus|experience)|published\s+paper|publication|thesis|dissertation|greatest\s+(?:strength|weakness)|biggest\s+(?:challenge|mistake|failure|achievement|struggle)|proud\s+of|good\s+fit|strong\s+candidate|stand\s+out|value\s+will\s+you\s+bring|career\s+goals?|long[- ]term\s+goals?|where\s+do\s+you\s+see\s+yourself|passion|opinion|thoughts\s+on)\b/i.test(
      question
    )
  )
    return {
      ...raw,
      status: 'recognized',
      canonical: 'openQuestion',
      confidence: 'medium',
      reason: 'Subjective, research, or candidate-specific question — review manually'
    };

  // Skills vs skill proficiency, years with a specific skill, or constrained skill selection.
  if (
    /\b(?:proficienc|rate\s+your|level\s+(?:of|in)|self[- ]?assess|expertise\s+in|comfort(?:able)?\s+with|strength\s+in|familiar(?:ity)?\s+with|want\s+to\s+(?:learn|improve))\b/i.test(
      question
    ) &&
    /\b(?:skills?|tech(?:nolog)?|languages?|python|javascript|typescript|java|c\+\+|react|node|sql|aws|docker|git|redis|mongodb|linux)\b/i.test(
      question
    )
  )
    return defer('Requests skill proficiency or self-rating rather than the full skills list');
  if (/\b(?:years?|months?)\s+(?:of\s+)?(?:experience\s+)?(?:in|with|using)\b/i.test(question))
    return defer('Requests duration for a specific skill or domain rather than total profile facts');
  if (
    raw.multiple &&
    (raw.limits?.maxSelect !== undefined ||
      raw.limits?.exactSelect !== undefined ||
      raw.limits?.minSelect !== undefined)
  )
    return defer('Constrained multi-selection requires user choice rather than dumping a flat list');
  if (
    /\b(?:choose|select|pick)\s+(?:your\s+)?(?:top|up\s+to|at\s+most|exactly|only)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(
      question
    ) &&
    !/\b(?:choose|select|pick)\s+one\b/i.test(question)
  )
    return defer('Constrained selection requires user choice rather than dumping a flat list');

  // Graduation year vs availability / experience wording.
  if (
    /\b(?:after|since|before)\s+(?:graduation|graduating|degree)\b/i.test(question) &&
    /\b(?:experience|years?|months?|start|available|join)\b/i.test(question)
  )
    return defer('Combines graduation with availability or experience — needs explicit clarification');

  if (/\b(?:reference|referee|emergency contact|managers?|supervisors?)(?:['’]s)?\b/i.test(question))
    return defer('Question concerns another person — needs clarification');
  if (
    /\b(?:current|present|previous|currently)\b.*\b(?:salary|compensation|pay|ctc)\b|\bcompensation\b.*\bcurrently\b|\b(?:already|not|never|if|unless|only)\b.*\brelocat|\brelocat\w*\b.*\b(?:if|unless|only)\b|\bgithub\b.*\bexperience\b/i.test(
      question
    )
  )
    return defer('Question needs a distinct fact or conditional interpretation');
  if (
    /\b(?:former|previous|maiden)\b.*\bname\b|\bname\s+(?:pronunciation|suffix|prefix|in\s+(?:local|native)\s+script|on\s+(?:passport|academic\s+records?))\b|\b(?:native|local)\s+script\b|\bpronunciation\b/i.test(
      question
    )
  )
    return defer('Alternate or non-primary name variant is not represented by the legal name');
  if (
    /\b(?:authorization\s+to\s+work|work\s+permit|sponsorship\s+need|visa\s+status|immigration\s+status)\b|\bif\s+(?:remote\s+work|the\s+position|the\s+role)\b/i.test(
      question
    )
  )
    return defer('Legal authorization or conditional requirement needs explicit user review');
  if (
    /\b(?:database\s+technologies|frontend\s+frameworks?|backend\s+frameworks?|cloud\s+services?|devops\s+tools?|testing\s+frameworks?)\b/i.test(
      question
    )
  )
    return defer('Filtered technology subset is not represented safely by the full skills list');
  if (
    /\b(?:previous\s+employer|issuing\s+organization|previous\s+employment|motivation\s+for\s+this\s+company|whether\s+professional\s+experience|excludes?\s+internships?)\b|\bemployer\s+and\s+(?:job\s+)?title\b/i.test(
      question
    )
  )
    return defer('Question requests a distinct, historical, or compound fact');
  if (
    inputType === 'checkbox' &&
    /\b(?:i\s+(?:agree|consent|acknowledge|certify|attest|confirm|declare|understand|have\s+read)|privacy\s+(?:policy|notice|statement)|terms\s+(?:and\s+conditions|of\s+(?:use|service))|gdpr|declaration|consent\s+to)\b/i.test(
      question
    )
  ) {
    return {
      ...raw,
      status: 'recognized',
      canonical: 'consent',
      confidence: 'high',
      reason: 'Legal declaration or consent requires direct user action'
    };
  }
  if (
    /\b(describe|explain|discuss|tell us about|experience with|example of|why|how)\b/i.test(question) &&
    !/\bhow\s+did\s+you\s+hear\b/i.test(question)
  )
    return {
      ...raw,
      status: 'recognized',
      canonical: 'openQuestion',
      confidence: 'medium',
      reason: 'Narrative question — retrieve supporting knowledge'
    };
  if (/\b(preferred|desired)\b.*\b(location|city|country|work|mode)\b|\bwork mode\b/i.test(question))
    return defer('Job preference — needs clarification');
  const contactLabel = label || normalizeText(raw.placeholder);
  if (localizedContactToken.test(contactLabel)) {
    const canonical = localizedContact(contactLabel);
    if (!canonical || inputType === 'file') return defer('Check whose contact information is requested');
    return { ...raw, status: 'recognized', canonical, confidence: 'high', reason: 'Localized contact label' };
  }
  for (const token of autoTokens) {
    const mapped = AUTOCOMPLETE_MAP[token];
    if (mapped) {
      return {
        ...raw,
        status: 'recognized',
        canonical: mapped,
        confidence: 'high',
        reason: `autocomplete="${token}"`
      };
    }
  }

  // Prefer explicit accessible labels first; avoid blindly guessing from vague tokens.
  const primaryText = label || normalizeText(raw.placeholder);
  if (primaryText && !AMBIGUOUS_LABEL_RE.test(primaryText) && !/^ambiguous\b/i.test(primaryText)) {
    for (const rule of ALIAS_RULES) {
      if (rule.pattern.test(primaryText)) {
        if (inputType === 'file' && !['resume', 'coverLetter', 'photo'].includes(rule.field)) continue;
        return {
          ...raw,
          status: 'recognized',
          canonical: rule.field,
          confidence: raw.labelSource === 'attribute' ? 'medium' : rule.confidence,
          reason: `matched ${rule.label} ("${primaryText}")`
        };
      }
    }
  }

  // Fallback to semantic native input types when label is absent or too generic.
  if (inputType === 'email') {
    return { ...raw, status: 'recognized', canonical: 'email', confidence: 'high', reason: 'input type="email"' };
  }
  if (inputType === 'tel' && (!primaryText || /phone|mobile|tel|contact/i.test(primaryText))) {
    return { ...raw, status: 'recognized', canonical: 'phone', confidence: 'medium', reason: 'input type="tel"' };
  }

  // Check name/id attribute only when label wasn't explicitly marked ambiguous.
  const attrText = normalizeText(
    `${raw.name} ${raw.id}`.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
  );
  if (attrText && !/^ambiguous\b/i.test(label) && !AMBIGUOUS_LABEL_RE.test(label)) {
    for (const rule of ALIAS_RULES) {
      if (rule.pattern.test(attrText)) {
        if (inputType === 'file' && !['resume', 'coverLetter', 'photo'].includes(rule.field)) continue;
        return {
          ...raw,
          status: 'recognized',
          canonical: rule.field,
          confidence: 'medium',
          reason: `matched ${rule.label} from attribute ("${attrText}")`
        };
      }
    }
  }

  if (raw.tag === 'textarea' && primaryText.length > 0 && !AMBIGUOUS_LABEL_RE.test(primaryText)) {
    return {
      ...raw,
      status: 'recognized',
      canonical: 'openQuestion',
      confidence: 'low',
      reason: 'free-text textarea prompt'
    };
  }

  return {
    ...raw,
    status: 'ambiguous',
    confidence: 'low',
    reason: !primaryText
      ? 'missing accessible label'
      : `label "${primaryText}" is ambiguous for deterministic matching`
  };
}

export interface ScanContext {
  formHint?: string;
}

const STRONG_APP_SIGNALS = new Set<string>([
  'resume',
  'coverLetter',
  'workAuthorization',
  'relocation',
  'noticePeriod',
  'expectedCompensation',
  'availability',
  'graduationYear'
]);

const CAREER_APP_SIGNALS = new Set<string>([
  'linkedin',
  'github',
  'portfolio',
  'codingProfile',
  'skills',
  'institution',
  'degree',
  'specialization',
  'gpa',
  'positionApplied',
  'experience'
]);

const CONTACT_FIELDS = new Set<string>([
  'fullName',
  'firstName',
  'middleName',
  'lastName',
  'email',
  'phone',
  'street',
  'city',
  'state',
  'country',
  'postalCode',
  'location'
]);

const JOB_CONTEXT_HINT_RE =
  /\b(?:job\s*application|career|apply\s+(?:now|here|for)|application\s+form|position\s+applied|join\s+us|hiring|candidate|recruit|intern(?:ship)?|complete\s+submission|attach\s+your\s+resume|submit\s+application|applicant)\b|\b(?:developer|engineer|designer|analyst|fellowship|associate|trainee)\b[\w\s/-]{0,25}\bapplication\b/i;

export function summarizeScan(fields: DetectedField[], _formCount: number, context?: ScanContext): ScanSummary {
  const recognized = fields.filter((f) => f.status === 'recognized').length;
  const ambiguous = fields.filter((f) => f.status === 'ambiguous').length;
  const unsupported = fields.filter((f) => f.status === 'unsupported').length;
  const ignored = fields.filter((f) => f.status === 'ignored').length;
  const active = recognized + ambiguous + unsupported;
  const withExistingValue = fields.filter((f) => f.status !== 'ignored' && f.existingValue).length;

  const jobHint = !!context?.formHint && JOB_CONTEXT_HINT_RE.test(context.formHint);

  const groups = new Map<number, DetectedField[]>();
  for (const field of fields) groups.set(field.formIndex, [...(groups.get(field.formIndex) || []), field]);
  const isApplicationForm = [...groups.values()].some((group) => {
    if (group.some((f) => f.type === 'password' || /cc-|transaction-/.test(f.autocomplete))) return false;
    const nonIgnored = group.filter((f) => f.status !== 'ignored');
    const strong = nonIgnored.filter((f) => STRONG_APP_SIGNALS.has(f.canonical || ''));
    const career = nonIgnored.filter((f) => CAREER_APP_SIGNALS.has(f.canonical || ''));
    const contacts = new Set(nonIgnored.map((f) => f.canonical || '').filter((c) => CONTACT_FIELDS.has(c)));

    if (nonIgnored.length === 1) {
      const only = nonIgnored[0];
      const hasKnownIntent = strong.length === 1 || career.length === 1 || only.canonical === 'openQuestion';
      return hasKnownIntent && jobHint;
    }
    if (strong.length > 0) return true;

    if (nonIgnored.length >= 3 && career.length >= 1 && (contacts.size >= 1 || career.length >= 2)) {
      return true;
    }
    if (jobHint && nonIgnored.length >= 3 && contacts.size >= 2) return true;
    if (nonIgnored.length >= 2 && (jobHint || (contacts.size >= 2 && career.length >= 1))) {
      return true;
    }
    return false;
  });

  return {
    total: fields.length,
    active,
    recognized,
    ambiguous,
    unsupported,
    ignored,
    withExistingValue,
    isApplicationForm
  };
}
