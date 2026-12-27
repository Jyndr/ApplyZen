import type { RawFieldDescriptor } from './field-classifier';
import { splitInternationalPhone } from '../answers/candidate-identity';

const channel = /\bwhats\s*app\b/i;
const otherIntent = /\b(?:join\w*|group|community|channel|member\w*|consent|agree|permission|allow|opt[- ]?in|contact(?:ed|ing) (?:you|me|via|through|on)|receive|subscribe|confirm|verify|code sent|alternate|alternative|secondary|backup|different|work|corporate|business|academic|parent|guardian|emergency|reference|referee|recruiter|friend|manager|company|supervisor|someone else|yes|no thanks)\b/i;

export function whatsAppNumberLabel(label: string) {
  const text = label.toLowerCase().replace(/\bwhats\s*app\b/g, 'whatsapp')
    .replace(/[?*.:()/-]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:what is |please (?:provide |enter )?|provide |enter )?(?:your |candidate |applicant )?/, '')
    .replace(/\s+(?:required|optional|mandatory)$/, '')
    .replace(/\s+(?:(?:ten|10) digits?(?: only)?|digits? only)$/, '');
  return /^(?:whatsapp(?: (?:phone|mobile|contact|cell))?(?: number| no)?|(?:phone|mobile|contact|cell)(?: number| no)?(?: (?:registered|linked))?(?: (?:on|with|for|or|&))? whatsapp(?: number| no)?)(?: (?:with|including|without) (?:the )?country code)?$/.test(text);
}

// A contact label cannot override a membership, third-party or permission prompt.
export function whatsAppIntent(field: RawFieldDescriptor) {
  const prompt = [field.label, field.instructions, field.placeholder].join(' ');
  if (!channel.test(prompt) && !(channel.test(field.sectionContext || '') && /\b(phone|mobile|number)\b/i.test(prompt))) return;
  if (otherIntent.test(prompt) || otherIntent.test(field.sectionContext || '') ||
      !['tel', 'text', 'number', 'textarea'].includes(field.type) || field.options?.length || field.multiple) return 'manual';
  const label = field.label || field.placeholder;
  if (whatsAppNumberLabel(label) ||
      (/^(?:your )?(?:phone|mobile|contact)(?: number| no)?[*: ]*$/i.test(label) && channel.test(prompt)) ||
      (/^number[*: ]*$/i.test(label) && channel.test(field.sectionContext || ''))) return 'number';
  return 'manual';
}

export function formatWhatsAppNumber(raw: string, field: RawFieldDescriptor, split: boolean) {
  const { national, callingCode } = splitInternationalPhone(raw);
  const digits = national.replace(/\D/g, '');
  if (!/^(?:\(\+\d{1,3}\)|\+)?[()\d .-]+$/.test(raw) || digits.length < 6 || raw.replace(/\D/g, '').length > 15) return;
  const prompt = [field.label, field.instructions, field.placeholder].join(' ');
  const full = /\b(?:with|including|include)\s+(?:the\s+)?(?:country code|isd)\b/i.test(prompt);
  const local = !full && (split || field.autocomplete === 'tel-national' ||
    /\b(?:(?:ten|10)[- ]digits?|without (?:the )?country code|national number)\b/i.test(prompt));
  const max = field.maxLength ?? field.limits?.maxLength ?? Infinity;
  const pattern = field.pattern?.replace(/^\^|\$$/g, '') || '';
  const patternLength = pattern.match(/^(?:\\d|\[0-9\])\{(\d{1,2})\}$/)?.[1];
  const length = Number(patternLength) || (/\b(?:ten|10)[- ]digits?\b/i.test(prompt) ? 10 : 0);
  const numeric = field.type === 'number' || !!length || /\bdigits? only\b/i.test(prompt) ||
    /^(?:\\d|\[0-9\])/.test(pattern);
  const compact = (numeric ? callingCode.replace('+', '') : callingCode) + digits;
  const fitsNational = length === digits.length || max === digits.length;
  const value = local || (!full && fitsNational) ? digits
    : numeric || raw.length > max || field.pattern ? compact : raw;
  if (value.length > max || (length && value.length !== length) || (full && !callingCode)) return;
  return value;
}
