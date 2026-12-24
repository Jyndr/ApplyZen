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

/** Splits a full name conservatively, refusing to auto-fill a likely broken 1-letter initial split like "J" + "Ayendra". */
export function resolveNameParts(knowledge: Knowledge): {
  firstName: string;
  lastName: string;
  uncertain: boolean;
} {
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
