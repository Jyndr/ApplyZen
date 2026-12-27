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
  const trimmed = raw.trim().replace(/^00[\s-]*(?=\d)/, '+');
  if (!/^[\d+ .()-]+$/.test(trimmed)) return { callingCode: '', national: raw.trim() };
  const nationalNumber = (callingCode: string, national: string) => ({
    callingCode,
    national: ['+44', '+49', '+33', '+91', '+61', '+81'].includes(callingCode)
      ? national.trim().replace(/^\(0\)\s*/, '') : national.trim()
  });
  const parenMatch = trimmed.match(/^\(\+(\d{1,3})\)[\s-]*(.+)$/);
  if (parenMatch) {
    return nationalNumber('+' + parenMatch[1], parenMatch[2]);
  }
  if (!trimmed.startsWith('+')) {
    return { callingCode: '', national: trimmed };
  }
  const sepMatch = trimmed.match(/^\+(\d{1,3})[\s-]+(.+)$/);
  if (sepMatch) {
    return nationalNumber('+' + sepMatch[1], sepMatch[2]);
  }
  const digits = trimmed.slice(1).replace(/\D/g, '');
  if (digits.startsWith('1') || digits.startsWith('7')) {
    return { callingCode: `+${digits.slice(0, 1)}`, national: digits.slice(1) };
  }
  if (digits.length >= 9 && TWO_DIGIT_CC.has(digits.slice(0, 2))) {
    return { callingCode: `+${digits.slice(0, 2)}`, national: digits.slice(2) };
  }
  const code = '+' + digits.slice(0, 3);
  if (digits.length >= 10 && Object.values(COUNTRY_CALLING_CODES).includes(code))
    return { callingCode: code, national: digits.slice(3) };
  return { callingCode: '', national: trimmed };
}

const NAME_PART = /^[\p{L}\p{M}]+(?:[’'-][\p{L}\p{M}]+)*$/u;
const NAME_AFFIX = /^(?:mr|mrs|ms|mx|miss|dr|prof|jr|sr|ii|iii|iv)$/i;

/** Uses saved name components and derives missing ones only from a simple, reviewed full name. */
export function resolveNameParts(knowledge: Knowledge): {
  firstName: string;
  lastName: string;
  uncertain: boolean;
} {
  const full = knowledge.name.trim();
  const confirmed = ['user-reviewed', 'user-provided', 'ai-generated-and-user-approved']
    .includes(knowledge.provenance.name?.origin);
  const firstName = knowledge.firstName?.trim() || '';
  const lastName = knowledge.lastName?.trim() || '';
  const norm = (v: string) => v.normalize('NFC').toLowerCase().replace(/\s+/g, '');
  const reversed = full.match(/^([^,\s]+),\s*([^,\s]+)$/u);
  const parts = reversed ? [reversed[2], reversed[1]] : full.split(/\s+/).filter(Boolean);
  if (firstName && lastName) {
    const brokenSplit = !!full && norm(full) === norm(firstName + lastName) &&
      full.toLowerCase().startsWith(firstName.toLowerCase()) && !/^\s/.test(full.slice(firstName.length));
    return { firstName, lastName, uncertain: brokenSplit };
  }
  const savedPart = firstName || lastName;
  const edgePart = firstName ? parts[0] : parts.at(-1);
  const piece = norm(savedPart);
  const edge = edgePart ? norm(edgePart) : '';
  const origin = knowledge.provenance[firstName ? 'firstName' : 'lastName']?.origin;
  // Old imports can contain just one side of a split word. Independently reviewed names can be initials.
  if (piece && edge && edge !== piece && (firstName ? edge.startsWith(piece) : edge.endsWith(piece)) &&
      !['user-provided', 'user-reviewed', 'ai-generated-and-user-approved'].includes(origin || '')) {
    return { firstName, lastName, uncertain: true };
  }
  if (confirmed && parts.length === 2 && parts.every(p =>
    NAME_PART.test(p) && (p.match(/\p{L}/gu)?.length ?? 0) >= 2 && !NAME_AFFIX.test(p)) &&
      (!firstName || norm(parts[0]) === norm(firstName)) && (!lastName || norm(parts[1]) === norm(lastName)))
    return { firstName: firstName || parts[0], lastName: lastName || parts[1], uncertain: false };
  return { firstName, lastName, uncertain: !savedPart && parts.length >= 2 };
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
    if (u.username || u.password) return '';
    if (/^(?:www\.)?(?:github|linkedin)\.com$/.test(u.hostname) && !u.port)
      return u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '').toLowerCase() + u.search + u.hash;
    return u.origin + u.pathname.replace(/\/+$/, '') + u.search + u.hash;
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
  if (a === b) return true;
  if (!/^https?:/i.test(a) && normalizeTextValue(a) === normalizeTextValue(b)) return true;

  const canonical = opts?.canonical || '';
  if (canonical === 'phoneCountryCode') {
    const ca = normalizeCallingCodeValue(a);
    const cb = normalizeCallingCodeValue(b);
    return !!ca && ca === cb;
  }

  const isPhone =
    canonical === 'phone' || canonical === 'whatsapp' || (!canonical && !!opts?.label && PHONE_LABEL_RE.test(opts.label));
  if (isPhone) {
    const pa = splitInternationalPhone(a);
    const pb = splitInternationalPhone(b);
    const da = pa.national.replace(/\D/g, '');
    const db = pb.national.replace(/\D/g, '');
    const cc = opts?.country ? callingCodeForCountry(opts.country) : '';
    const national = (d: string) => ['+44', '+49', '+33', '+91', '+61', '+81'].includes(cc) ? d.replace(/^0/, '') : d;
    if (da.length >= 7 && (da === db || (!!pa.callingCode !== !!pb.callingCode && national(da) === national(db)))) {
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
