import { resolveNameParts, splitInternationalPhone } from './candidate-identity';
export { resolveNameParts, splitInternationalPhone } from './candidate-identity';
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
  otherText?: string;
  widgetAdapter?: WidgetAdapter;
  isFile?: boolean;
  fileName?: string;
  fileDocId?: string;
  selected: boolean;
  /** True only when the answer is verified, unambiguous, non-consent, non-password and supported. */
  autoFillEligible?: boolean;
  /** Evidence-backed 3-tier decision outcome (no arbitrary numeric scores). */
  decision?: 'autofill' | 'suggest' | 'abstain';
  decisionReason?: string;
  evidence?: string[];
  note?: string;
}

export interface FillPayloadItem {
  key: string;
  type: string;
  value: string;
  matchedOption?: string;
  otherText?: string;
  /** True ONLY for direct user edits in the side panel; automatic autofill never sets this. */
  allowOverwrite?: boolean;
  widgetAdapter?: WidgetAdapter;
  file?: { name: string; mimeType: string; base64: string };
}

export interface PostFillVerification {
  targetMatched: boolean;
  valueApplied: boolean;
  constraintsSatisfied: boolean;
  acceptedByPage: boolean;
  unrelatedUnchanged: boolean;
}

export interface FillResultItem {
  key: string;
  ok: boolean;
  reason?: string;
  verification?: PostFillVerification;
}

export interface MatchOptions {
  resumeDocId?: string;
  resumeName?: string;
  jobTitle?: string;
  hasCountryCodeField?: boolean;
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

function normalizeOption(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const SEMANTIC_EQUIVALENTS: string[][] = [
  ['yes', 'true', 'y'],
  ['no', 'false', 'n'],
  ['bs', 'b s', 'bsc', 'b sc', 'bachelor of science'],
  ['ms', 'm s', 'msc', 'm sc', 'master of science'],
  ['btech', 'b tech', 'be', 'b e', 'bachelor of technology', 'bachelor of engineering'],
  ['mtech', 'm tech', 'me', 'm e', 'master of technology', 'master of engineering'],
  ['ba', 'b a', 'bachelor of arts'],
  ['ma', 'm a', 'master of arts'],
  ['phd', 'ph d', 'doctorate', 'doctor of philosophy'],
  ['remote', 'work from home', 'wfh', 'fully remote'],
  ['onsite', 'on site', 'in office', 'in person'],
  ['immediate', 'immediately', 'asap', 'right away']
];

const OTHER_OPTION_RE = /^other(?:\s*[:(\-].*|\s+please\s+specify)?$/i;

function equivalentGroup(norm: string): string[] | undefined {
  return SEMANTIC_EQUIVALENTS.find(g => g.includes(norm));
}

function stripTechSuffix(norm: string): string {
  return norm.replace(/\s+(?:js|ts)$/, '').trim();
}

/**
 * 5-level deterministic option matcher:
 * 1. Exact string match
 * 2. Normalized exact match
 * 3. Unambiguous semantic / equivalent-format match
 * (Levels 4 "Other" and 5 unresolved are handled by matchOptionWithOther / undefined return.)
 */
export function matchOption(options: string[] | undefined, candidates: string[]): string | undefined {
  if (!options?.length) return undefined;
  const cleaned = candidates.map(c => c.trim()).filter(Boolean);
  const nonOther = options.filter(o => !OTHER_OPTION_RE.test(o.trim()));

  // Level 1: Exact match
  for (const candidate of cleaned) {
    const exact = nonOther.find(o => o.trim() === candidate);
    if (exact) return exact;
  }

  // Level 2: Normalized exact match
  for (const candidate of cleaned) {
    const norm = normalizeOption(candidate);
    if (!norm) continue;
    const matches = nonOther.filter(o => normalizeOption(o) === norm);
    if (matches.length === 1) return matches[0];
  }

  // Level 3: Unambiguous semantic / equivalent-format match
  for (const candidate of cleaned) {
    const norm = normalizeOption(candidate);
    if (!norm) continue;
    const group = equivalentGroup(norm);
    if (group) {
      const semMatches = nonOther.filter(o => group.includes(normalizeOption(o)));
      if (semMatches.length === 1) return semMatches[0];
    }
    const base = stripTechSuffix(norm);
    if (base) {
      const baseMatches = nonOther.filter(o => {
        const oNorm = normalizeOption(o);
        const oBase = stripTechSuffix(oNorm);
        return oBase === base && (base !== norm || oBase !== oNorm);
      });
      if (baseMatches.length === 1) return baseMatches[0];
    }
    const sorted = norm.split(' ').sort().join(' ');
    if (sorted.includes(' ')) {
      const wsMatches = nonOther.filter(o => normalizeOption(o).split(' ').sort().join(' ') === sorted);
      if (wsMatches.length === 1) return wsMatches[0];
    }
  }

  return undefined;
}

/** Match using priority 1-3, falling back to an unambiguous "Other" option ONLY when no valid option exists. */
export function matchOptionWithOther(
  options: string[] | undefined,
  candidates: string[]
): { option: string; otherText?: string } | undefined {
  if (!options?.length) return undefined;
  const direct = matchOption(options, candidates);
  if (direct) return { option: direct };
  const primary = candidates.map(c => c.trim()).find(Boolean);
  if (!primary) return undefined;
  const others = options.filter(o => OTHER_OPTION_RE.test(o.trim()));
  if (others.length === 1) {
    return { option: others[0], otherText: primary };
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
      if (/\b(?:ten[- ]digit|10[- ]digit|digits?\s+only)\b/i.test(field.label) && phoneParts.national) {
        const digits = phoneParts.national.replace(/\D/g, '');
        if (digits) return { value: digits, displayValue: digits };
      }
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
      // Never leak city/country into an explicit street/line field; only generic composite "Address" may fall back.
      const streetOnly =
        /\b(?:street|line\s*[12]|apt|apartment|suite|house|flat|building|door)\b/i.test(field.label) ||
        /\b(?:street-address|address-line[12])\b/i.test(field.autocomplete);
      return !streetOnly && fullLocation ? { value: fullLocation, displayValue: fullLocation } : null;
    }
    case 'location': {
      const workModes = prefList(knowledge, 'workMode');
      if (field.options?.length) {
        const opt = matchOption(field.options, [...workModes, knowledge.location.city, knowledge.location.state, knowledge.location.country, fullLocation]);
        return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
      }
      if (/\b(?:work\s+mode|preferred|desired|arrangement)\b/i.test(field.label)) return null;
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
      if (field.options?.length && field.multiple) {
        const matched: string[] = [];
        for (const skill of knowledge.skills) {
          const hit = matchOption(field.options, [skill]);
          if (hit && !matched.includes(hit)) matched.push(hit);
        }
        if (!matched.length) return null;
        const v = matched.join(', ');
        return { value: v, displayValue: v };
      }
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
      if (field.multiple && !field.limits?.maxSelect && !field.limits?.exactSelect && field.type!=='checkbox' && field.canonical === 'skills' && knowledge.skills.length) {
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
        decision: 'abstain',
        decisionReason: 'Field already has a value on the website — preserved',
        evidence: [field.reason, 'dom:existing-value'].filter(Boolean),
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
        decision: 'abstain',
        decisionReason: 'Consent/declaration requires explicit candidate action on the website',
        evidence: [field.reason, 'policy:never-auto-consent'].filter(Boolean),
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
        decision: 'abstain',
        decisionReason: 'Candidate name split is ambiguous — verify first/last name in Profile',
        evidence: [field.reason, 'profile:name-uncertain'].filter(Boolean),
        note: 'Check your name in Profile before filling'
      });
      continue;
    }

    const paths:Record<string,string>={fullName:'name',firstName:'name',lastName:'name',email:'email',phone:'phone',phoneCountryCode:'phone',city:'location',state:'location',country:'location',location:'location',postalCode:'location',street:'location',institution:'education',degree:'education',specialization:'education',graduationYear:'education',gpa:'education',company:'experience',role:'experience',experience:'experience',experienceSummary:'experience',skills:'skills',github:'links',linkedin:'links',portfolio:'links',codingProfile:'links',availability:'preferences',noticePeriod:'preferences',relocation:'preferences',workAuthorization:'preferences',expectedCompensation:'preferences'};
    const resolvedPreview = resolveCandidateValue(field, knowledge, effOpts);
    let path=paths[field.canonical||''];if(path==='links'){const index=knowledge.links.findIndex(l=>l.url===resolvedPreview?.value);path=index>=0?'links.'+index:path;}
    const part=field.canonical==='gpa'?'grade':field.canonical;
    if(path==='education')path+='.0.'+part;
    if(path==='location'&&part!=='location'&&part!=='street')path+='.'+part;
    if((part==='firstName'||part==='lastName')&&knowledge[part])path=part;
    const unreviewed=path&&Object.entries(knowledge.provenance).some(([p,e])=>(p===path||path.startsWith(p+'.')||p.startsWith(path+'.'))&&['resume-extracted','ai-generated'].includes(e?.origin));
    const multiple=([ 'institution','degree','specialization','graduationYear','gpa'].includes(field.canonical||'')&&knowledge.education.length>1)||(['company','role','experienceSummary'].includes(field.canonical||'')&&knowledge.experience.length>1);
    if(unreviewed||multiple){items.push({key:field.key,label,type:field.type,status:'manual',value:multiple?'':resolvedPreview?.value||'',displayValue:multiple?'':resolvedPreview?.displayValue||'',widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,decision:multiple?'abstain':'suggest',decisionReason:unreviewed?'Candidate value is unreviewed (resume/AI origin) — confirm before filling':'Multiple saved entries match — choose which applies',evidence:[field.reason,path?`profile:${path}`:''].filter(Boolean),note:unreviewed?(resolvedPreview?.value?'From your resume — review and confirm to fill':'Saved information needs review in Profile'):'Choose which saved entry applies'});continue;}
    if(field.status==='ambiguous'){items.push({key:field.key,label,type:field.type,status:'manual',value:'',displayValue:'',widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,decision:'abstain',decisionReason:field.reason||'Question intent is ambiguous — answer manually',evidence:[field.reason].filter(Boolean),note:'Question is ambiguous — answer manually'});continue;}
    if(field.canonical==='photo'){items.push({key:field.key,label,type:field.type,status:'manual',value:'',displayValue:'',widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,decision:'abstain',decisionReason:'Photo uploads require direct manual selection',evidence:[field.reason].filter(Boolean),note:'Upload photo manually if requested'});continue;}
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
        decision: match?.value ? 'suggest' : 'abstain',
        decisionReason: match?.isFile
          ? 'File input requires user-triggered attachment or manual upload'
          : match?.value
            ? 'Control cannot be autofilled directly — copy prepared answer'
            : field.reason || 'Unsupported control type',
        evidence: [field.reason, path ? `profile:${path}` : ''].filter(Boolean),
        note: match?.isFile ? 'Upload via page file picker (download copy here)' : 'Select directly on page'
      });
      continue;
    }

    const match = resolveCandidateValue(field, knowledge, effOpts);
    if(match&&field.options?.length&&!match.matchedOption&&!field.multiple)match.matchedOption=matchOption(field.options,[match.value]);
    if(match&&(field.widgetAdapter==='zoho-dropdown'||field.widgetAdapter==='select2')&&!field.options?.length){
      items.push({key:field.key,label,type:field.type,status:'manual',value:match.value,displayValue:match.displayValue,widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,decision:'suggest',decisionReason:'Custom dropdown options not loaded yet — choose matching option on page',evidence:[field.reason,path?`profile:${path}`:''].filter(Boolean),note:'Saved answer available — choose matching option on page'});continue;
    }
    if(match&&field.options?.length&&!field.multiple&&!match.matchedOption){items.push({key:field.key,label,type:field.type,status:'manual',value:match.value,displayValue:match.displayValue,widgetAdapter:field.widgetAdapter,selected:false,autoFillEligible:false,decision:'suggest',decisionReason:'Saved value does not exactly match any available option',evidence:[field.reason,path?`profile:${path}`:''].filter(Boolean),note:'Saved answer available — select the matching option manually'});continue;}
    if (match && (!field.options?.length || field.multiple || match.matchedOption)) {
      // Enforce selection constraints (e.g., "choose your top 3" / "at most two") — never auto-dump oversized lists.
      if (field.multiple && field.limits) {
        const count = match.value.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).length;
        const maxAllowed = field.limits.exactSelect ?? field.limits.maxSelect;
        if (maxAllowed !== undefined && count > maxAllowed) {
          items.push({
            key: field.key,
            label,
            type: field.role || field.type,
            status: 'manual',
            value: '',
            displayValue: match.displayValue,
            widgetAdapter: field.widgetAdapter,
            selected: false,
            autoFillEligible: false,
            decision: 'suggest',
            decisionReason: `Selection limit (${maxAllowed}) is smaller than ${count} saved items — choose manually`,
            evidence: [field.reason],
            note: `Choose up to ${maxAllowed} from your saved list`
          });
          continue;
        }
        if (field.limits.minSelect !== undefined && count < field.limits.minSelect) {
          items.push({
            key: field.key,
            label,
            type: field.role || field.type,
            status: 'manual',
            value: '',
            displayValue: match.displayValue,
            widgetAdapter: field.widgetAdapter,
            selected: false,
            autoFillEligible: false,
            decision: 'abstain',
            decisionReason: `Requires at least ${field.limits.minSelect} selections; only ${count} verified`,
            evidence: [field.reason],
            note: `Select at least ${field.limits.minSelect} options manually`
          });
          continue;
        }
      }
      const autoFillEligible =
        field.canonical !== 'openQuestion' &&
        field.canonical !== 'positionApplied' &&
        field.confidence !== 'low';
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
        autoFillEligible,
        decision: autoFillEligible ? 'autofill' : 'suggest',
        decisionReason: autoFillEligible
          ? `Verified semantic match (${field.canonical})`
          : `Requires candidate review (${field.reason})`,
        evidence: [field.reason, path ? `profile:${path}` : 'profile'].filter(Boolean)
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
      decision: 'abstain',
      decisionReason: field.canonical ? `No verified candidate value for ${field.canonical}` : field.reason || 'Unknown question intent',
      evidence: [field.reason].filter(Boolean),
      note: 'No saved answer yet'
    });
  }
  return items;
}
