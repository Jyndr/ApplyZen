import type { Knowledge } from '../../features/profile/candidate-knowledge';

const TWO_DIGIT_CC = new Set([
  '20',
  '27',
  '30',
  '31',
  '32',
  '33',
  '34',
  '36',
  '39',
  '40',
  '41',
  '43',
  '44',
  '45',
  '46',
  '47',
  '48',
  '49',
  '51',
  '52',
  '53',
  '54',
  '55',
  '56',
  '57',
  '58',
  '60',
  '61',
  '62',
  '63',
  '64',
  '65',
  '66',
  '81',
  '82',
  '84',
  '86',
  '90',
  '91',
  '92',
  '93',
  '94',
  '95',
  '98'
]);

const COUNTRY_CALLING_CODES: Record<string, string> = {
  australia: '+61',
  au: '+61',
  austria: '+43',
  bangladesh: '+880',
  belgium: '+32',
  brazil: '+55',
  canada: '+1',
  ca: '+1',
  china: '+86',
  denmark: '+45',
  egypt: '+20',
  finland: '+358',
  france: '+33',
  fr: '+33',
  germany: '+49',
  de: '+49',
  deutschland: '+49',
  india: '+91',
  in: '+91',
  ind: '+91',
  'republic of india': '+91',
  indonesia: '+62',
  ireland: '+353',
  israel: '+972',
  italy: '+39',
  japan: '+81',
  malaysia: '+60',
  mexico: '+52',
  nepal: '+977',
  netherlands: '+31',
  'the netherlands': '+31',
  nl: '+31',
  'new zealand': '+64',
  nigeria: '+234',
  norway: '+47',
  pakistan: '+92',
  philippines: '+63',
  poland: '+48',
  portugal: '+351',
  russia: '+7',
  'saudi arabia': '+966',
  singapore: '+65',
  sg: '+65',
  'south africa': '+27',
  'south korea': '+82',
  'republic of korea': '+82',
  'korea republic of': '+82',
  spain: '+34',
  'sri lanka': '+94',
  sweden: '+46',
  switzerland: '+41',
  taiwan: '+886',
  thailand: '+66',
  turkey: '+90',
  turkiye: '+90',
  uae: '+971',
  'united arab emirates': '+971',
  uk: '+44',
  gb: '+44',
  'great britain': '+44',
  'united kingdom': '+44',
  us: '+1',
  usa: '+1',
  'united states': '+1',
  'united states of america': '+1',
  vietnam: '+84'
};

export function callingCodeForCountry(country: string): string {
  const norm = country.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return norm ? COUNTRY_CALLING_CODES[norm] || '' : '';
}

/** Splits an explicit international phone number (`+<cc>...` or `(+<cc>)...`) without guessing country codes. */
export function splitInternationalPhone(raw: string): { callingCode: string; national: string } {
  const trimmed = raw.trim();
  const parenMatch = trimmed.match(/^\(\+(\d{1,3})\)[\s\-()]*(.+)$/);
  if (parenMatch) {
    return { callingCode: `+${parenMatch[1]}`, national: parenMatch[2].trim() };
  }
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

/** Splits a full name conservatively, refusing broken 1-letter initial splits or unreviewed/multi-word names. */
export function resolveNameParts(knowledge: Knowledge): {
  firstName: string;
  lastName: string;
  uncertain: boolean;
} {
  const explicitFirst = (knowledge.firstName || '').trim();
  const explicitLast = (knowledge.lastName || '').trim();
  if (explicitFirst && explicitLast) {
    const full = knowledge.name.trim().toLocaleLowerCase();
    const combined = (explicitFirst + explicitLast).toLocaleLowerCase();
    const brokenSplit = !!full && full.replace(/\s+/g, '') === combined.replace(/\s+/g, '') &&
      full.startsWith(explicitFirst.toLocaleLowerCase()) &&
      !/^\s/.test(full.slice(explicitFirst.length));
    return { firstName: explicitFirst, lastName: explicitLast, uncertain: brokenSplit };
  }
  if (explicitFirst || explicitLast) {
    return { firstName: explicitFirst, lastName: explicitLast, uncertain: false };
  }
  const parts = knowledge.name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    return { firstName: '', lastName: '', uncertain: false };
  }
  const looksSplitInitial = parts[0].length === 1 && !parts[0].endsWith('.') && /^[A-Za-z]$/.test(parts[0]);
  const nameOrigin = knowledge.provenance.name?.origin;
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
    uncertain:
      looksSplitInitial ||
      parts.length !== 2 ||
      (nameOrigin !== 'user-reviewed' && nameOrigin !== 'user-provided')
  };
}

const PHONE_LABEL_RE = /\b(?:phone|mobile|cell|telephone|tel|contact\s+number|whats\s*app)\b/i;

function normalizeTextValue(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function normalizeCallingCodeValue(raw: string): string {
  const trimmed = raw.trim();
  const plusMatch = trimmed.match(/\+(\d{1,3})(?![0-9])/);
  if (plusMatch) return `+${plusMatch[1]}`;
  const bareMatch = trimmed.match(/^(?:00)?(\d{1,3})$/);
  if (bareMatch) return `+${bareMatch[1]}`;
  return '';
}

function normalizeUrlValue(raw: string): string {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return `${u.protocol}//${u.hostname.toLocaleLowerCase()}${u.pathname.replace(/\/+$/, '').toLocaleLowerCase()}${u.search}${u.hash}`;
  } catch {
    return '';
  }
}

/**
 * Compares two candidate answer values conservatively using case-insensitive text,
 * URL normalization, calling-code normalization, and phone formatting/country-context equivalence.
 */
export function answersEquivalent(
  savedValue: string,
  candidateValue: string,
  opts?: { canonical?: string; label?: string; country?: string; matchedOption?: string }
): boolean {
  const a = savedValue.trim();
  const b = candidateValue.trim();
  if (!a || !b) return false;
  if (opts?.matchedOption && normalizeTextValue(opts.matchedOption) === normalizeTextValue(b)) return true;
  if (normalizeTextValue(a) === normalizeTextValue(b)) return true;

  const canonical = opts?.canonical || '';
  if (canonical === 'phoneCountryCode') {
    const ca = normalizeCallingCodeValue(a);
    const cb = normalizeCallingCodeValue(b);
    return !!ca && ca === cb;
  }

  const isPhone =
    canonical === 'phone' || (!canonical && !!opts?.label && PHONE_LABEL_RE.test(opts.label));
  if (isPhone) {
    const pa = splitInternationalPhone(a);
    const pb = splitInternationalPhone(b);
    const da = pa.national.replace(/\D/g, '');
    const db = pb.national.replace(/\D/g, '');
    if (da.length >= 7 && da === db) {
      if (pa.callingCode && pb.callingCode) return pa.callingCode === pb.callingCode;
      if (!pa.callingCode && !pb.callingCode) return true;
      const countryCc = opts?.country ? callingCodeForCountry(opts.country) : '';
      return !!countryCc && (pa.callingCode || pb.callingCode) === countryCc;
    }
    return false;
  }

  if (['linkedin', 'github', 'portfolio', 'codingProfile'].includes(canonical)) {
    const ua = normalizeUrlValue(a);
    const ub = normalizeUrlValue(b);
    return !!ua && ua === ub;
  }

  return false;
}
