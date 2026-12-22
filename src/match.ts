import type { DetectedField } from './fields';
import type { Knowledge } from './knowledge';
import type { WidgetAdapter } from './widgets';

export type FillStatus = 'ready' | 'existing' | 'missing' | 'manual' | 'filled' | 'failed';

export interface FillPlanItem {
  key: string;
  label: string;
  type: string;
  status: FillStatus;
  value: string;
  displayValue: string;
  matchedOption?: string;
  widgetAdapter?: WidgetAdapter;
  isFile?: boolean;
  fileName?: string;
  fileDocId?: string;
  selected: boolean;
  /** True only when the answer is verified, unambiguous, non-consent, non-password and supported. */
  autoFillEligible?: boolean;
  note?: string;
}

export interface FillPayloadItem {
  key: string;
  type: string;
  value: string;
  matchedOption?: string;
  widgetAdapter?: WidgetAdapter;
  file?: { name: string; mimeType: string; base64: string };
}

export interface FillResultItem {
  key: string;
  ok: boolean;
  reason?: string;
}

export interface MatchOptions {
  resumeDocId?: string;
  resumeName?: string;
  jobTitle?: string;
  hasCountryCodeField?: boolean;
}

const TWO_DIGIT_CC = new Set([
  '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49',
  '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84',
  '86', '90', '91', '92', '93', '94', '95', '98'
]);

/** Splits an explicit international phone number (`+<cc>...`) without guessing country codes. */
export function splitInternationalPhone(raw: string): { callingCode: string; national: string } {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('+')) {
    return { callingCode: '', national: trimmed };
  }
  const sepMatch = trimmed.match(/^\+(\d{1,3})[\s\-()]+(.+)$/);
  if (sepMatch) {
    return { callingCode: `+${sepMatch[1]}`, national: sepMatch[2].trim() };
  }
  const digits = trimmed.slice(1).replace(/\D/g, '');
  if (digits.startsWith('1') || digits.startsWith('7')) {
    return { callingCode: `+${digits.slice(0, 1)}`, national: digits.slice(1) };
  }
  if (digits.length >= 11 && TWO_DIGIT_CC.has(digits.slice(0, 2))) {
    return { callingCode: `+${digits.slice(0, 2)}`, national: digits.slice(2) };
  }
  return { callingCode: '', national: trimmed };
}

function matchCallingCodeOption(options: string[] | undefined, callingCode: string, country: string): string | undefined {
  if (!options?.length || !callingCode) return undefined;
  const digits = callingCode.slice(1);
  const re = new RegExp(`(?:^|[^0-9])\\+${digits}(?![0-9])`);
  const matches = options.filter(o => re.test(o));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1 && country.trim()) {
    const cNorm = normalizeOption(country);
    const narrowed = matches.filter(o => normalizeOption(o).includes(cNorm));
    if (narrowed.length === 1) return narrowed[0];
  }
  return undefined;
}

/** Splits a full name conservatively, refusing to auto-fill a likely broken 1-letter initial split like "J" + "Ayendra". */
export function resolveNameParts(knowledge: Knowledge): { firstName: string; lastName: string; uncertain: boolean } {
  const explicitFirst = (knowledge.firstName || '').trim();
  const explicitLast = (knowledge.lastName || '').trim();
  if (explicitFirst && explicitLast) {
    return { firstName: explicitFirst, lastName: explicitLast, uncertain: false };
  }
  const parts = knowledge.name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    return { firstName: '', lastName: '', uncertain: false };
  }
  const looksSplitInitial = parts[0].length === 1 && !parts[0].endsWith('.') && /^[A-Za-z]$/.test(parts[0]);
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
    uncertain: looksSplitInitial
  };
}

function normalizeOption(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function matchOption(options: string[] | undefined, candidates: string[]): string | undefined {
  if (!options?.length) return undefined;
  const cleaned = candidates.map(c => c.trim()).filter(Boolean);
  for (const candidate of cleaned) {
    const norm = normalizeOption(candidate);
    if (!norm) continue;
    const exact = options.find(o => normalizeOption(o) === norm);
    if (exact) return exact;
  }
  return undefined;
}

function findLink(knowledge: Knowledge, predicate: (type: string, url: string) => boolean): string {
  return knowledge.links.find(l => {try{const url=new URL(l.url);return ['http:','https:'].includes(url.protocol)&&predicate((l.type||'').toLowerCase(),url.href.toLowerCase());}catch{return false;}})?.url.trim() || '';
}

function prefList(knowledge: Knowledge, key: string): string[] {
  const val = knowledge.preferences[key];
  if (Array.isArray(val)) return val.map(v => v.trim()).filter(Boolean);
  if (typeof val === 'string' && val.trim()) return [val.trim()];
  return [];
}

function prefText(knowledge: Knowledge, key: string): string {
  const val = knowledge.preferences[key];
  return typeof val === 'string' ? val.trim() : Array.isArray(val) ? val[0]?.trim() || '' : '';
}

function resolveCandidateValue(field: DetectedField, knowledge: Knowledge, opts: MatchOptions): {
  value: string;
  displayValue: string;
  matchedOption?: string;
  isFile?: boolean;
  fileName?: string;
  fileDocId?: string;
} | null {
  const canonical = field.canonical;
  if (!canonical) return null;

  const nameInfo = resolveNameParts(knowledge);
  const phoneParts = splitInternationalPhone(knowledge.phone);
  const fullLocation = knowledge.legacy.location || [knowledge.location.city, knowledge.location.state, knowledge.location.country].filter(Boolean).join(', ');

  switch (canonical) {
    case 'fullName':
      return knowledge.name.trim() ? { value: knowledge.name.trim(), displayValue: knowledge.name.trim() } : null;
    case 'firstName':
      return nameInfo.firstName ? { value: nameInfo.firstName, displayValue: nameInfo.firstName } : null;
    case 'lastName':
      return nameInfo.lastName ? { value: nameInfo.lastName, displayValue: nameInfo.lastName } : null;
    case 'email':
      return knowledge.email.trim() ? { value: knowledge.email.trim(), displayValue: knowledge.email.trim() } : null;
    case 'phoneCountryCode': {
      if (!phoneParts.callingCode) return null;
      const opt = matchCallingCodeOption(field.options, phoneParts.callingCode, knowledge.location.country);
      return {
        value: opt || phoneParts.callingCode,
        displayValue: opt || phoneParts.callingCode,
        matchedOption: opt
      };
    }
    case 'phoneExtension':
      return null;
    case 'consent':
      return null;
    case 'phone': {
      const raw = knowledge.phone.trim();
      if (!raw) return null;
      const val = opts.hasCountryCodeField && phoneParts.callingCode && phoneParts.national ? phoneParts.national : raw;
      return { value: val, displayValue: val };
    }
    case 'city': {
      const v = knowledge.location.city.trim();
      return v ? { value: v, displayValue: v, matchedOption: matchOption(field.options, [v]) } : null;
    }
    case 'state': {
      const v = knowledge.location.state.trim();
      return v ? { value: v, displayValue: v, matchedOption: matchOption(field.options, [v]) } : null;
    }
    case 'country':
      if (!knowledge.location.country.trim()) return null;
      return {
        value: knowledge.location.country.trim(),
        displayValue: knowledge.location.country.trim(),
        matchedOption: matchOption(field.options, [knowledge.location.country])
      };
    case 'postalCode':
      return knowledge.location.postalCode.trim() ? { value: knowledge.location.postalCode.trim(), displayValue: knowledge.location.postalCode.trim() } : null;
    case 'street': {
      const street = knowledge.location.street.trim();
      if (street) return { value: street, displayValue: street };
      if (fullLocation && !/\bstreet|line\s*1\b/i.test(field.label)) {
        return { value: fullLocation, displayValue: fullLocation };
      }
      return null;
    }
    case 'location': {
      const workModes = prefList(knowledge, 'workMode');
      if (field.options?.length) {
        const opt = matchOption(field.options, [...workModes, knowledge.location.city, knowledge.location.state, knowledge.location.country, fullLocation]);
        return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
      }
      return fullLocation ? { value: fullLocation, displayValue: fullLocation } : null;
    }
    case 'linkedin': {
      const url = findLink(knowledge, (t, u) => t === 'linkedin' || u.includes('linkedin.com/'));
      return url ? { value: url, displayValue: url } : null;
    }
    case 'github': {
      const url = findLink(knowledge, (t, u) => t === 'github' || (u.includes('github.com/') && new URL(u).pathname.split('/').filter(Boolean).length === 1));
      return url ? { value: url, displayValue: url } : null;
    }
    case 'portfolio': {
      const url = findLink(knowledge, (t, u) => t.startsWith('portfolio') && !u.includes('certificate'));
      return url ? { value: url, displayValue: url } : null;
    }
    case 'codingProfile': {
      const url = findLink(knowledge, t => t === 'coding profile');
      return url ? { value: url, displayValue: url } : null;
    }
    case 'resume':
      if (field.type === 'file' && opts.resumeDocId && opts.resumeName) {
        return {
          value: opts.resumeName,
          displayValue: opts.resumeName,
          isFile: true,
          fileName: opts.resumeName,
          fileDocId: opts.resumeDocId
        };
      }
      return null;
    case 'relocation': {
      const raw = prefText(knowledge, 'relocation');
      if (!raw || raw === 'Not decided' || raw === 'Not applicable') return null;
      if (field.type === 'checkbox') {
        if (/^yes$/i.test(raw)) return { value: 'true', displayValue: 'Yes' };
        if (/^no$/i.test(raw)) return { value: 'false', displayValue: 'No' };
        return null;
      }
      if (field.options?.length) {
        const opt = matchOption(field.options, [raw]);
        return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
      }
      return { value: raw, displayValue: raw };
    }
    case 'workAuthorization': {
      const raw = prefText(knowledge, 'workAuthorization');
      if (!raw || raw === 'Not decided' || raw === 'Not applicable') return null;
      if (/sponsor/i.test(field.label)) return null;
      if (field.options?.length) {
        const opt = matchOption(field.options, [raw, raw === 'Authorized' ? 'Yes' : 'No']);
        return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
      }
      return { value: raw, displayValue: raw };
    }
    case 'noticePeriod': {
      const raw = prefText(knowledge, 'noticePeriod');
      if (!raw || raw === 'Not applicable') return null;
      if (field.options?.length) {
        const opt = matchOption(field.options, [raw]);
        return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
      }
      return { value: raw, displayValue: raw };
    }
    case 'availability': {
      const notice = prefText(knowledge, 'noticePeriod');
      const start = prefText(knowledge, 'startDate');
      if (field.options?.length) {
        const candidates = notice.toLowerCase() === 'immediate' ? ['Immediately', 'Immediate', 'ASAP'] : notice ? [notice, 'Later'] : [];
        const opt = matchOption(field.options, candidates);
        return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
      }
      if (field.type === 'date' && start) return { value: start, displayValue: start };
      const text = start || notice;
      return text && text !== 'Not applicable' ? { value: text, displayValue: text } : null;
    }
    case 'expectedCompensation': {
      const comp = prefText(knowledge, 'compensation');
      if (!comp || comp === 'Not decided' || comp === 'Not applicable') return null;
      const currency = prefText(knowledge, 'currency');
      const period = prefText(knowledge, 'paymentPeriod');
      const formatted = [currency, comp, period && period !== 'Negotiable' ? `/ ${period}` : ''].filter(Boolean).join(' ');
      return { value: formatted, displayValue: formatted };
    }
    case 'specialization': {
      const v=knowledge.education[0]?.specialization?.trim();return v?{value:v,displayValue:v}:null;
    }
    case 'experience': {
      const v=knowledge.experience.map(e=>[e.role,e.company,e.responsibilities].filter(Boolean).join(' — ')).join('\n');return v?{value:v,displayValue:v}:null;
    }
    case 'experienceSummary': {
      const v = knowledge.experience[0]?.responsibilities?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'institution': {
      const v = knowledge.education[0]?.institution?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'degree': {
      const v = knowledge.education[0]?.degree?.trim();
      return v ? { value: v, displayValue: v, matchedOption: matchOption(field.options, [v]) } : null;
    }
    case 'graduationYear': {
      const v = knowledge.education[0]?.graduationYear?.trim();
      return v ? { value: v, displayValue: v, matchedOption: matchOption(field.options, [v]) } : null;
    }
    case 'gpa': {
      const v = knowledge.education[0]?.grade?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'company': {
      const v = knowledge.experience[0]?.company?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'photo':
    case 'salutation':
      return null;
    case 'positionApplied': {
      if (opts.jobTitle?.trim() && field.options?.length) {
        const opt = matchOption(field.options, [opts.jobTitle]);
        if (opt) return { value: opt, displayValue: opt, matchedOption: opt };
      }
      return null;
    }
    case 'role': {
      const v = knowledge.experience[0]?.role?.trim();
      return v ? { value: v, displayValue: v, matchedOption: matchOption(field.options, [v]) } : null;
    }
    case 'skills': {
      if (!knowledge.skills.length) return null;
      // Never dump every skill as one comma-separated string into a single-choice select control.
      if (field.type === 'select' && !field.multiple && field.widgetAdapter !== 'zoho-skills') return null;
      const v = knowledge.skills.join(', ');
      return { value: v, displayValue: v };
    }
    default:
      return null;
  }
}

export function buildFillPlan(fields: DetectedField[], knowledge: Knowledge, opts: MatchOptions = {}): FillPlanItem[] {
  const items: FillPlanItem[] = [];
  const hasCountryCodeField =
    opts.hasCountryCodeField ?? fields.some(f => f.status !== 'ignored' && f.canonical === 'phoneCountryCode');
  const effOpts: MatchOptions = { ...opts, hasCountryCodeField };
  const nameCheck = resolveNameParts(knowledge);
  for (const field of fields) {
    // Never surface passwords, hidden inputs, buttons or CAPTCHAs in the user UI.
    if (field.status === 'ignored') continue;

    const label = field.label || 'Untitled question';

    if (field.existingValue) {
      // Multi-select skills fields preserve existing selections and only propose missing verified skills.
      if (field.multiple && field.canonical === 'skills' && knowledge.skills.length) {
        const skillsUnreviewed = Object.entries(knowledge.provenance).some(
          ([p, e]) => (p === 'skills' || p.startsWith('skills.')) && ['resume-extracted', 'ai-generated'].includes(e?.origin)
        );
        const existingSet = new Set(
          (field.currentValue || '').split(/[,;\n]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
        );
        const missingSkills = knowledge.skills.filter(s => s.trim() && !existingSet.has(s.trim().toLowerCase()));
        if (!skillsUnreviewed && missingSkills.length) {
          const val = missingSkills.join(', ');
          items.push({
            key: field.key,
            label,
            type: field.role || field.type,
            status: 'ready',
            value: val,
            displayValue: val,
            widgetAdapter: field.widgetAdapter,
            selected: true,
            autoFillEligible: true
          });
          continue;
        }
      }
      items.push({
        key: field.key,
        label,
        type: field.role || field.type,
        status: 'existing',
        value: '',
        displayValue: field.currentValue||'',
        widgetAdapter: field.widgetAdapter,
        selected: false,
        autoFillEligible: false,
        note: 'Completed on website'
      });
      continue;
    }

    if (field.canonical === 'consent') {
      items.push({
        key: field.key,
        label,
        type: field.type,
        status: 'manual',
        value: '',
        displayValue: '',
        widgetAdapter: field.widgetAdapter,
        selected: false,
        autoFillEligible: false,
        note: 'Review and accept directly on the website'
      });
      continue;
    }

    if ((field.canonical === 'firstName' || field.canonical === 'lastName') && nameCheck.uncertain) {
      items.push({
        key: field.key,
        label,
        type: field.type,
        status: 'manual',
        value: '',
        displayValue: '',
        widgetAdapter: field.widgetAdapter,
        selected: false,
        autoFillEligible: false,
        note: 'Check your name in Profile before filling'
      });
      continue;
    }

    const paths:Record<string,string>={fullName:'name',firstName:'name',lastName:'name',email:'email',phone:'phone',phoneCountryCode:'phone',city:'location',state:'location',country:'location',location:'location',postalCode:'location',street:'location',institution:'education',degree:'education',specialization:'education',graduationYear:'education',gpa:'education',company:'experience',role:'experience',experience:'experience',experienceSummary:'experience',skills:'skills',github:'links',linkedin:'links',portfolio:'links',codingProfile:'links',availability:'preferences',noticePeriod:'preferences',relocation:'preferences',workAuthorization:'preferences',expectedCompensation:'preferences'};
    const resolvedPreview = resolveCandidateValue(field, knowledge, effOpts);
    let path=paths[field.canonical||''];if(path==='links'){const index=knowledge.links.findIndex(l=>l.url===resolvedPreview?.value);path=index>=0?'links.'+index:path;}
    const unreviewed=path&&Object.entries(knowledge.provenance).some(([p,e])=>(p===path||p.startsWith(path+'.'))&&['resume-extracted','ai-generated'].includes(e?.origin));
    const multiple=([ 'institution','degree','specialization','graduationYear','gpa'].includes(field.canonical||'')&&knowledge.education.length>1)||(['company','role','experienceSummary'].includes(field.canonical||'')&&knowledge.experience.length>1);
    if(unreviewed||multiple){items.push({key:field.key,label,type:field.type,status:'manual',value:multiple?'':resolvedPreview?.value||'',displayValue:multiple?'':resolvedPreview?.displayValue||'',widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,note:unreviewed?(resolvedPreview?.value?'From your resume — review and confirm to fill':'Saved information needs review in Profile'):'Choose which saved entry applies'});continue;}
    if(field.status==='ambiguous'){items.push({key:field.key,label,type:field.type,status:'manual',value:'',displayValue:'',widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,note:'Question is ambiguous — answer manually'});continue;}
    if(field.canonical==='photo'){items.push({key:field.key,label,type:field.type,status:'manual',value:'',displayValue:'',widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,note:'Upload photo manually if requested'});continue;}
    if (field.status === 'unsupported') {
      const match = resolveCandidateValue(field, knowledge, effOpts);
      items.push({
        key: field.key,
        label,
        type: field.role || field.type,
        status: 'manual',
        value: match?.value || '',
        displayValue: match?.displayValue || '',
        isFile: match?.isFile,
        fileName: match?.fileName,
        fileDocId: match?.fileDocId,
        widgetAdapter: field.widgetAdapter,
        selected: false,
        autoFillEligible: false,
        note: match?.isFile ? 'Upload via page file picker (download copy here)' : 'Select directly on page'
      });
      continue;
    }

    const match = resolveCandidateValue(field, knowledge, effOpts);
    if(match&&field.options?.length&&!match.matchedOption&&!field.multiple)match.matchedOption=matchOption(field.options,[match.value]);
    if(match&&(field.widgetAdapter==='zoho-dropdown'||field.widgetAdapter==='select2')&&!field.options?.length){
      items.push({key:field.key,label,type:field.type,status:'manual',value:match.value,displayValue:match.displayValue,widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,note:'Saved answer available — choose matching option on page'});continue;
    }
    if(match&&field.options?.length&&!field.multiple&&!match.matchedOption){items.push({key:field.key,label,type:field.type,status:'manual',value:match.value,displayValue:match.displayValue,widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,note:'Saved answer available — select the matching option manually'});continue;}
    if (match && (!field.options?.length || field.multiple || match.matchedOption)) {
      const autoFillEligible =
        field.canonical !== 'openQuestion' &&
        field.canonical !== 'positionApplied';
      items.push({
        key: field.key,
        label,
        type: field.role || field.type,
        status: 'ready',
        value: match.value,
        displayValue: match.displayValue,
        matchedOption: match.matchedOption,
        widgetAdapter: field.widgetAdapter,
        isFile: match.isFile,
        fileName: match.fileName,
        fileDocId: match.fileDocId,
        selected: true,
        autoFillEligible
      });
      continue;
    }

    items.push({
      key: field.key,
      label,
      type: field.role || field.type,
      status: 'missing',
      value: '',
      displayValue: '',
      widgetAdapter: field.widgetAdapter,
      selected: false,
      autoFillEligible: false,
      note: 'No saved answer yet'
    });
  }
  return items;
}
