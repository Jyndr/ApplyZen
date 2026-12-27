import { canonicalSkill, skillGroups } from '../../features/profile/skill-catalog';

import { formatWhatsAppNumber } from '../questions/whatsapp';
import { pending } from '../../features/profile/claim-review';
import { applicationFact, confirmsEmployment } from '../questions/application-facts';
import type { Knowledge } from '../../features/profile/candidate-knowledge';
import type { DetectedField } from '../questions/field-classifier';
import { acceptsTokenList, requiresLoadedOptions, type WidgetAdapter } from '../questions/widget-model';
import { callingCodeForCountry, resolveNameParts, splitInternationalPhone } from './candidate-identity';
import { matchCallingCodeOption, matchChoice, matchCountryOption, matchOption } from './option-matcher';
function relevantSkills(label: string, skills: string[]) {
  const category = /\bdatabases\b/i.test(label) ? skillGroups.Databases
    : /\bfrontend frameworks\b/i.test(label) ? ['React', 'Angular', 'Vue', 'Next.js', 'Svelte', 'Preact']
    : /^(?:(?:select|choose|pick|which) )?(?:developer )?tools\b/i.test(label)
      ? [...skillGroups['Developer tools'], ...skillGroups['Cloud and DevOps']] : undefined;
  return category ? skills.filter(skill => category.includes(canonicalSkill(skill))) : skills;
}

export {
  answersEquivalent,
  callingCodeForCountry,
  resolveNameParts,
  splitInternationalPhone
} from './candidate-identity';
export { matchCountryOption, matchOption, matchOptionWithOther } from './option-matcher';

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
  openUploadControl?: boolean;
  file?: { name: string; mimeType: string; base64: string };
}

export interface PostFillVerification {
  targetMatched: boolean;
  valueApplied: boolean;
  constraintsSatisfied: boolean;
  acceptedByPage: boolean;
  unrelatedUnchanged: boolean;
}

export type UploadStage =
  | 'rejected'
  | 'selected-local'
  | 'attached-to-page'
  | 'accepted-by-website'
  | 'upload-completed'
  | 'uploading'
  | 'manual-required';

export interface FillResultItem {
  key: string;
  ok: boolean;
  reason?: string;
  uploadStage?: UploadStage;
  verification?: PostFillVerification;
}

export interface MatchOptions {
  resumeDocId?: string;
  resumeName?: string;
  jobTitle?: string;
  hasCountryCodeField?: boolean;
}

function findLink(knowledge: Knowledge, predicate: (type: string, url: string) => boolean): string {
  return (
    knowledge.links
      .find((l) => {
        try {
          const url = new URL(l.url);
          return (
            ['http:', 'https:'].includes(url.protocol) &&
            predicate((l.type || '').toLowerCase(), url.href.toLowerCase())
          );
        } catch {
          return false;
        }
      })
      ?.url.trim() || ''
  );
}

function prefList(knowledge: Knowledge, key: string): string[] {
  const val = knowledge.preferences[key];
  if (Array.isArray(val)) return val.map((v) => v.trim()).filter(Boolean);
  if (typeof val === 'string' && val.trim()) return [val.trim()];
  return [];
}

function prefText(knowledge: Knowledge, key: string): string {
  const val = knowledge.preferences[key];
  return typeof val === 'string' ? val.trim() : Array.isArray(val) ? val[0]?.trim() || '' : '';
}

// A current enrollment is usable only if every competing enrollment has
// an explicit, reviewed status. Never use array order or a guessed completion date.
function educationIndex(knowledge: Knowledge, field: DetectedField) {
  const rows = knowledge.education;
  if (rows.length <= 1) return 0;
  if (/\b(?:previous|prior|highest|completed|earned|past|postgraduate|undergraduate|secondary)\b/i.test(field.label))
    return -1;
  let active = -1;
  for (const [i, row] of rows.entries()) {
    const path = 'education.' + i;
    const status = row.status?.trim().toLowerCase().replace(/[-_]/g, ' ');
    const evidence = knowledge.provenance[path + '.status'] || knowledge.provenance[path] ||
      knowledge.provenance.education;
    if (evidence && ['ai-generated', 'resume-extracted'].includes(evidence.origin)) return -1;
    if (status === 'completed' || status === 'graduated') continue;
    if (active !== -1 || !['in progress', 'current', 'currently enrolled', 'enrolled', 'ongoing'].includes(status))
      return -1;
    active = i;
  }
  return active;
}

function resolveCandidateValue(
  field: DetectedField,
  knowledge: Knowledge,
  opts: MatchOptions,
  educationRow: number,
  jobRow: number
): {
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
  const fullLocation =
    knowledge.legacy.location ||
    [knowledge.location.city, knowledge.location.state, knowledge.location.country].filter(Boolean).join(', ');

  switch (canonical) {
    case 'fullName': {
      const first = knowledge.firstName?.trim(), middle = knowledge.middleName?.trim(), last = knowledge.lastName?.trim();
      const name = field.label;
      if (/\b(?:initials?\b|last,\s*first|first and middle)/i.test(name)) {
        const fields = /middle initial/i.test(name) ? ['middleName'] :
          /first and middle/i.test(name) ? ['firstName','middleName'] :
          /initials/i.test(name) ? ['firstName','middleName','lastName'] : ['firstName','lastName'];
        if (fields.some(p => pending(knowledge.provenance[p])) || nameInfo.uncertain) return null;
        const initial = (part: string) => Array.from(part)[0]?.toUpperCase();
        const value = /middle initial/i.test(name) ? middle && initial(middle) :
          /first and middle/i.test(name) ? first && middle && first + ' ' + middle :
          /initials/i.test(name) ? first && middle && last && [first,middle,last].map(initial).join('') :
          first && last && last + ', ' + first;
        return value ? { value, displayValue: value } : null;
      }
      return knowledge.name.trim() ? { value: knowledge.name.trim(), displayValue: knowledge.name.trim() } : null;
    }
    case 'firstName':
      return nameInfo.firstName ? { value: nameInfo.firstName, displayValue: nameInfo.firstName } : null;
    case 'middleName':
      return knowledge.middleName?.trim() ? { value: knowledge.middleName.trim(), displayValue: knowledge.middleName.trim() } : null;
    case 'lastName':
      return nameInfo.lastName ? { value: nameInfo.lastName, displayValue: nameInfo.lastName } : null;
    case 'email':
      return knowledge.email.trim()
        ? { value: knowledge.email.trim(), displayValue: knowledge.email.trim() }
        : null;
    case 'phoneCountryCode': {
      const countryOrigin =
        knowledge.provenance['location.country']?.origin ?? knowledge.provenance.location?.origin;
      const countryVerified =
        !!knowledge.location.country.trim() &&
        !['resume-extracted', 'ai-generated'].includes(countryOrigin || '');
      const callingCode =
        phoneParts.callingCode ||
        (knowledge.phone.trim() && countryVerified
          ? callingCodeForCountry(knowledge.location.country)
          : '');
      if (!callingCode) return null;
      const opt = matchCallingCodeOption(field.options, callingCode, knowledge.location.country);
      return {
        value: opt || callingCode,
        displayValue: opt || callingCode,
        matchedOption: opt
      };
    }
    case 'phoneExtension':
      return null;
    case 'consent':
      return null;
    case 'whatsapp': {
      const raw = knowledge.whatsapp?.trim() && !pending(knowledge.provenance.whatsapp)
        ? knowledge.whatsapp.trim() : knowledge.phone.trim();
      const value = formatWhatsAppNumber(raw, field, !!opts.hasCountryCodeField);
      return value ? { value, displayValue: value } : null;
    }
    case 'phone': {
      const raw = knowledge.phone.trim();
      if (!raw) return null;
      if (/\b(?:area code|local phone|7[- ]digits?)\b/i.test(field.label)) {
        const digits = phoneParts.national.replace(/\D/g, '');
        if (phoneParts.callingCode !== '+1' || digits.length !== 10) return null;
        const value = /area code/i.test(field.label) ? digits.slice(0,3) : digits.slice(3);
        return { value, displayValue: value };
      }
      if (/\b(?:ten[- ]digit|10[- ]digit|digits?\s+only)\b/i.test(field.label) && phoneParts.national) {
        const digits = phoneParts.national.replace(/\D/g, '');
        if (digits) return { value: digits, displayValue: digits };
      }
      const wantsFullIntl = /\b(?:including|with|incl\.?)\s+(?:the\s+)?(?:country\s+code|isd)\b/i.test(
        field.label
      );
      const val =
        (opts.hasCountryCodeField || field.autocomplete === 'tel-national') && !wantsFullIntl && phoneParts.callingCode && phoneParts.national
          ? phoneParts.national.replace(/\D/g, '')
          : field.type === 'number' ? raw.replace(/\D/g, '') : raw;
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
        matchedOption: matchCountryOption(field.options, knowledge.location.country)
      };
    case 'postalCode':
      return knowledge.location.postalCode.trim()
        ? { value: knowledge.location.postalCode.trim(), displayValue: knowledge.location.postalCode.trim() }
        : null;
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
        const opt = matchOption(field.options, [
          ...workModes,
          knowledge.location.city,
          knowledge.location.state,
          knowledge.location.country,
          fullLocation
        ]);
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
      const url = findLink(
        knowledge,
        (t, u) =>
          t === 'github' ||
          (u.includes('github.com/') && new URL(u).pathname.split('/').filter(Boolean).length === 1)
      );
      return url ? { value: url, displayValue: url } : null;
    }
    case 'portfolio': {
      const url = findLink(knowledge, (t, u) => t.startsWith('portfolio') && !u.includes('certificate'));
      return url ? { value: url, displayValue: url } : null;
    }
    case 'codingProfile': {
      const url = findLink(knowledge, (t) => t === 'coding profile');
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
    case 'priorExperience':
    case 'currentEmployment': {
      if (!knowledge.experience.some((row) => confirmsEmployment(row, canonical === 'currentEmployment')))
        return null;
      const opt =
        matchChoice(field.options || [], 'Yes') ||
        (canonical === 'currentEmployment' ? matchChoice(field.options || [], 'Employed') : undefined);
      return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
    }
    case 'workPreference': {
      const keys = /employment/i.test(field.label)
        ? ['employment']
        : /work type/i.test(field.label)
          ? ['workMode', 'employment']
          : ['workMode'];
      const choices = keys
        .flatMap((key) => prefList(knowledge, key))
        .filter((v) => !/^(?:not decided|not applicable|none|n\/a)$/i.test(v))
        .map((v) => matchChoice(field.options || [], v))
        .filter(Boolean);
      const opt = new Set(choices).size === 1 && choices[0];
      return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
    }
    case 'noticePeriod': {
      const raw = prefText(knowledge, 'noticePeriod');
      if (!raw || /^(?:Not applicable|Not decided)$/i.test(raw)) return null;
      const units = field.label.match(/\b(days?|weeks?)\b/i)?.[1];
      if (units && !field.options?.length) {
        const duration = raw.match(/^(\d+)\s*(days?|weeks?)$/i);
        if (!duration) return null;
        const amount = Number(duration[1]) * (/week/i.test(duration[2]) ? 7 : 1) / (/week/i.test(units) ? 7 : 1);
        if (!Number.isInteger(amount)) return null;
        return { value: String(amount), displayValue: String(amount) };
      }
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
        const choices = [start, notice]
          .filter((v) => v && !/^(?:not applicable|not decided)$/i.test(v))
          .map((v) => matchChoice(field.options!, v))
          .filter(Boolean);
        const opt = new Set(choices).size === 1 && choices[0];
        return opt ? { value: opt, displayValue: opt, matchedOption: opt } : null;
      }
      if (field.type === 'date') return start ? { value: start, displayValue: start } : null;
      const text = /how soon after/i.test(field.label) ? notice : /earliest|soonest|calendar date/i.test(field.label) ? start : start || notice;
      return text && text !== 'Not applicable' ? { value: text, displayValue: text } : null;
    }
    case 'expectedCompensation': {
      const comp = prefText(knowledge, 'compensation');
      if (!comp || comp === 'Not decided' || comp === 'Not applicable') return null;
      const currency = prefText(knowledge, 'currency');
      const period = prefText(knowledge, 'paymentPeriod');
      const formatted = [currency, comp, period && period !== 'Negotiable' ? `/ ${period}` : '']
        .filter(Boolean)
        .join(' ');
      return { value: formatted, displayValue: formatted };
    }
    case 'specialization': {
      const v = knowledge.education[educationRow]?.specialization?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'experience': {
      const v = knowledge.experience
        .map((e) => [e.role, e.company, e.responsibilities].filter(Boolean).join(' — '))
        .join('\n');
      return v ? { value: v, displayValue: v } : null;
    }
    case 'experienceSummary': {
      const v = knowledge.experience[jobRow]?.responsibilities?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'institution': {
      const v = knowledge.education[educationRow]?.institution?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'degree': {
      const v = knowledge.education[educationRow]?.degree?.trim();
      if (!v) return null;
      let matchedOption = matchOption(field.options, [v]);
      if (!matchedOption && field.options?.length) {
        const degree = v.replace(/[.\s]/g, '').toLowerCase();
        const level = /^(?:bachelor|btech$|bsc$|be$|ba$|bs$|bca$)/.test(degree) ? /^bachelor(?:['’]?s)?(?: degree)?$/i :
          /^(?:master|mtech$|msc$|me$|ma$|ms$|mca$|mba$)/.test(degree) ? /^master(?:['’]?s)?(?: degree)?$/i : undefined;
        const matches = level && field.options.filter(o => level.test(o.trim()));
        if (matches?.length === 1) matchedOption = matches[0];
      }
      return { value: v, displayValue: v, matchedOption };
    }
    case 'graduationYear': {
      const v = knowledge.education[educationRow]?.graduationYear?.trim();
      return v ? { value: v, displayValue: v, matchedOption: matchOption(field.options, [v]) } : null;
    }
    case 'gpa': {
      const v = knowledge.education[educationRow]?.grade?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'company': {
      const v = knowledge.experience[jobRow]?.company?.trim();
      return v ? { value: v, displayValue: v } : null;
    }
    case 'photo':
    case 'salutation':
      return null;
    case 'positionApplied': {
      if (opts.jobTitle?.trim() && field.options?.length) {
        const title = opts.jobTitle.trim().replace(/\s+at\s+[^@]+$/i, '');
        const opt = matchChoice(field.options, opts.jobTitle) || matchChoice(field.options, title);
        if (opt) return { value: opt, displayValue: opt, matchedOption: opt };
      }
      return null;
    }
    case 'role': {
      const v = knowledge.experience[jobRow]?.role?.trim();
      return v ? { value: v, displayValue: v, matchedOption: matchOption(field.options, [v]) } : null;
    }
    case 'skills': {
      if (!knowledge.skills.length) return null;
      // Never dump every skill as one comma-separated string into a single-choice select control.
      if (field.type === 'select' && !field.multiple && !acceptsTokenList(field.widgetAdapter)) return null;
      if (field.options?.length && field.multiple) {
        const matched: string[] = [];
        for (const skill of relevantSkills(field.label, knowledge.skills)) {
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

export function buildFillPlan(
  fields: DetectedField[],
  knowledge: Knowledge,
  opts: MatchOptions = {}
): FillPlanItem[] {
  const items: FillPlanItem[] = [];
  const hasCountryCodeField =
    opts.hasCountryCodeField ?? fields.some((f) => f.status !== 'ignored' && f.canonical === 'phoneCountryCode');
  const effOpts: MatchOptions = { ...opts, hasCountryCodeField };
  // Independently confirmed facts remain usable when another extraction is pending.
  if (pending(knowledge.provenance.firstName) || pending(knowledge.provenance.lastName)) {
    const independent = { ...knowledge };
    if (pending(knowledge.provenance.firstName)) delete independent.firstName;
    if (pending(knowledge.provenance.lastName)) delete independent.lastName;
    if (!resolveNameParts(independent).uncertain) knowledge = independent;
  }
  const verifiedSkills = knowledge.skills.filter((_, i) =>
    !pending(knowledge.provenance['skills.' + i] || knowledge.provenance.skills));
  if (verifiedSkills.length && verifiedSkills.length !== knowledge.skills.length) {
    knowledge = { ...knowledge, skills: verifiedSkills, provenance: Object.fromEntries(
      Object.entries(knowledge.provenance).filter(([p]) => p !== 'skills' && !p.startsWith('skills.'))
    ) };
  }
  const nameCheck = resolveNameParts(knowledge);
  for (const field of fields) {
    // Never surface passwords, hidden inputs, buttons or CAPTCHAs in the user UI.
    if (field.status === 'ignored') continue;

    const label = field.label || 'Untitled question';

    if (field.existingValue) {
      // Multi-select skills fields preserve existing selections and only propose missing verified skills.
      if (
        field.multiple &&
        !field.limits?.maxSelect &&
        !field.limits?.exactSelect &&
        field.type !== 'checkbox' &&
        field.canonical === 'skills' &&
        knowledge.skills.length
      ) {
        const skillsUnreviewed = Object.entries(knowledge.provenance).some(
          ([p, e]) =>
            (p === 'skills' || p.startsWith('skills.')) && ['resume-extracted', 'ai-generated'].includes(e?.origin)
        );
        const existingSet = new Set(
          (field.currentValue || '')
            .split(/[,;\n]+/)
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)
        );
        const missingSkills = relevantSkills(field.label, knowledge.skills)
          .map(s => field.options?.length ? matchOption(field.options, [s]) : s)
          .filter((s): s is string => !!s?.trim() && !existingSet.has(s.trim().toLowerCase()));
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
        displayValue: field.currentValue || '',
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

    const paths: Record<string, string> = {
      fullName: 'name',
      firstName: 'name',
      middleName: 'middleName',
      lastName: 'name',
      email: 'email',
      phone: 'phone',
      whatsapp: knowledge.whatsapp?.trim() && !pending(knowledge.provenance.whatsapp) ? 'whatsapp' : 'phone',
      phoneCountryCode: 'phone',
      city: 'location',
      state: 'location',
      country: 'location',
      location: 'location',
      postalCode: 'location',
      street: 'location',
      institution: 'education',
      degree: 'education',
      specialization: 'education',
      graduationYear: 'education',
      gpa: 'education',
      company: 'experience',
      role: 'experience',
      experience: 'experience',
      experienceSummary: 'experience',
      skills: 'skills',
      github: 'links',
      linkedin: 'links',
      portfolio: 'links',
      codingProfile: 'links',
      workPreference: 'preferences',
      priorExperience: 'experience',
      currentEmployment: 'experience',
      availability: 'preferences',
      noticePeriod: 'preferences',
      relocation: 'preferences',
      workAuthorization: 'preferences',
      expectedCompensation: 'preferences'
    };
    const educationRow = paths[field.canonical || ''] === 'education' ? educationIndex(knowledge, field) : 0;
    const record = knowledge.education[educationRow];
    const invalidDates = field.canonical === 'graduationYear' && record?.graduationYear && (
      !/^(?:19|20)\d{2}$/.test(record.graduationYear.trim()) ||
      Number(record.startYear) > Number(record.graduationYear)
    );
    const jobFact = ['company','role','experienceSummary'].includes(field.canonical || '');
    let jobRow = 0;
    if (jobFact && (knowledge.experience.length > 1 || /\b(?:current|present)\b/i.test(field.label))) {
      const rows = knowledge.experience;
      const current = rows.flatMap((row, i) => confirmsEmployment(row, true) ? [i] : []);
      const known = rows.every((row, i) => !pending(knowledge.provenance['experience.' + i + '.endDate'] ||
        knowledge.provenance['experience.' + i] || knowledge.provenance.experience) &&
        (confirmsEmployment(row, true) || /^\d{4}(?:-\d{2}){0,2}$/.test(row.endDate || '')));
      if (rows.length > 1) jobRow = known && current.length === 1 && /\b(?:current|present)\b/i.test(field.label) ? current[0] : -1;
      else if (rows[0]?.endDate && !confirmsEmployment(rows[0], true)) jobRow = -1;
    }
    const resolvedPreview = resolveCandidateValue(field, knowledge, effOpts, educationRow, jobRow);
    let path = paths[field.canonical || ''];
    if (path === 'links') {
      const index = knowledge.links.findIndex((l) => l.url === resolvedPreview?.value);
      path = index >= 0 ? 'links.' + index : path;
    }
    const part = field.canonical === 'gpa' ? 'grade' : field.canonical;
    if (path === 'education' && educationRow >= 0) path += '.' + educationRow + '.' + part;
    if (path === 'location' && part !== 'location' && part !== 'street') path += '.' + part;
    if ((part === 'firstName' || part === 'lastName') && knowledge[part]) path = part;
    if (part === 'street' && knowledge.location.street) path = 'location.street';
    if (jobFact && jobRow >= 0)
      path = 'experience.' + jobRow + '.' + (part === 'experienceSummary' ? 'responsibilities' : part);
    const directlyReviewed = ['user-reviewed', 'user-provided', 'ai-generated-and-user-approved'].includes(knowledge.provenance[path]?.origin);
    const unreviewed =
      path &&
      Object.entries(knowledge.provenance).some(
        ([p, e]) =>
          (p === path || (!directlyReviewed && path.startsWith(p + '.')) || p.startsWith(path + '.')) &&
          ['resume-extracted', 'ai-generated'].includes(e?.origin)
      );
    const multiple =
      educationRow < 0 || !!invalidDates ||
      (jobFact && jobRow < 0);
    if (unreviewed || multiple) {
      items.push({
        key: field.key,
        label,
        type: field.type,
        status: 'manual',
        value: multiple ? '' : resolvedPreview?.value || '',
        displayValue: multiple ? '' : resolvedPreview?.displayValue || '',
        widgetAdapter: field.widgetAdapter,
        selected: false,
        autoFillEligible: false,
        decision: multiple ? 'abstain' : 'suggest',
        decisionReason: unreviewed
          ? 'Candidate value is unreviewed (resume/AI origin) — confirm before filling'
          : 'Multiple saved entries match — choose which applies',
        evidence: [field.reason, path ? `profile:${path}` : ''].filter(Boolean),
        note: invalidDates ? 'Check the start and graduation years in Profile.' : unreviewed
          ? resolvedPreview?.value
            ? 'From your resume — review and confirm to fill'
            : 'Saved information needs review in Profile'
          : 'Choose which saved entry applies'
      });
      continue;
    }
    if (field.status === 'ambiguous') {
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
        decisionReason: field.reason || 'Question intent is ambiguous — answer manually',
        evidence: [field.reason].filter(Boolean),
        note: 'Question is ambiguous — answer manually'
      });
      continue;
    }
    if (field.canonical === 'photo') {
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
        decisionReason: 'Photo uploads require direct manual selection',
        evidence: [field.reason].filter(Boolean),
        note: 'Upload photo manually if requested'
      });
      continue;
    }
    if (field.status === 'unsupported') {
      const match = resolvedPreview;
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

    const match = resolvedPreview;
    if (match && field.options?.length && !match.matchedOption && !field.multiple)
      match.matchedOption = matchOption(field.options, [match.value]);
    if (match && requiresLoadedOptions(field.widgetAdapter) && !field.options?.length) {
      items.push({
        key: field.key,
        label,
        type: field.type,
        status: 'manual',
        value: match.value,
        displayValue: match.displayValue,
        widgetAdapter: field.widgetAdapter,
        selected: false,
        autoFillEligible: false,
        decision: 'suggest',
        decisionReason: 'Custom dropdown options not loaded yet — choose matching option on page',
        evidence: [field.reason, path ? `profile:${path}` : ''].filter(Boolean),
        note: 'Saved answer available — choose matching option on page'
      });
      continue;
    }
    if (match && field.options?.length && !field.multiple && !match.matchedOption) {
      items.push({
        key: field.key,
        label,
        type: field.type,
        status: 'manual',
        value: match.value,
        displayValue: match.displayValue,
        widgetAdapter: field.widgetAdapter,
        selected: false,
        autoFillEligible: false,
        decision: 'suggest',
        decisionReason: 'Saved value does not exactly match any available option',
        evidence: [field.reason, path ? `profile:${path}` : ''].filter(Boolean),
        note: 'Saved answer available — select the matching option manually'
      });
      continue;
    }
    if (match && (!field.options?.length || field.multiple || match.matchedOption)) {
      // Enforce selection constraints (e.g., "choose your top 3" / "at most two") — never auto-dump oversized lists.
      if (field.multiple && field.limits) {
        const count = match.value
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean).length;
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
        field.confidence !== 'low' &&
        (field.canonical !== 'positionApplied' || applicationFact(field.label) === 'positionApplied');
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
      decisionReason: field.canonical
        ? `No verified candidate value for ${field.canonical}`
        : field.reason || 'Unknown question intent',
      evidence: [field.reason].filter(Boolean),
      note: 'No saved answer yet'
    });
  }
  return items;
}
