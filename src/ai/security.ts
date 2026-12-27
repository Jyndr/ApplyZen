import { localizedContactToken } from '../core/questions/localized-contact';

// Shared security, redaction, prompt-injection sanitization, and field-sensitivity guards.
// All webpage content, job descriptions, labels, options, and imported documents are untrusted data.

const SECRET_PATTERNS: RegExp[] = [
  /\b(?:sk-(?:proj-|svcacct-|or-v1-|live-|test-)?[A-Za-z0-9_-]{12,})/g,
  /\bAIza[0-9A-Za-z_-]{20,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{10,}/gi,
  /((?:x-goog-api-key|x-api-key|api[_-]?key|authorization)\s*[:=]\s*["']?)[^\s"',;]{8,}/gi
];

/**
 * Strips API keys, bearer tokens, and optional known runtime credentials from any string
 * before displaying errors, storing metrics, or emitting diagnostics.
 */
export function redactSecrets(input: string, knownSecrets: string[] = []): string {
  if (!input) return '';
  let out = input;
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join('[secret omitted]');
    }
  }
  out = out.replace(SECRET_PATTERNS[0], '[api-key omitted]');
  out = out.replace(SECRET_PATTERNS[1], '[api-key omitted]');
  out = out.replace(SECRET_PATTERNS[2], '[token omitted]');
  out = out.replace(SECRET_PATTERNS[3], '[key omitted]');
  out = out.replace(SECRET_PATTERNS[4], '$1[token omitted]');
  out = out.replace(SECRET_PATTERNS[5], '$1[secret omitted]');
  return out;
}

/**
 * Redacts direct personal identifiers (email, phone, SSN-like, payment-card-like)
 * from text sent to external AI providers or diagnostics.
 */
export function redactSensitiveData(input: string): string {
  if (!input) return '';
  return redactSecrets(input)
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email omitted]')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[id omitted]')
    .replace(/\b(?:\d[ -]?){13,19}\b/g, (m) =>
      m.replace(/\D/g, '').length >= 13 ? '[card omitted]' : m
    )
    .replace(/\b\d{4}(?:-\d{2}-\d{2}|[ \t]*[-–—][ \t]*\d{4})\b|\+?\d[\d \t().-]{8,}\d/g, (m) =>
      /^\d{4}(?:-\d{2}-\d{2}|\s*[-–—]\s*\d{4})$/.test(m) ? m : '[phone omitted]'
    );
}

const ZERO_WIDTH_AND_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const FAKE_DELIMITER_RE =
  /<\/?\s*(?:system|developer|assistant|instructions?|prompt|tool_call|function_call)\s*>|\[\/?INST\]|<<\/?SYS>>|###\s*(?:SYSTEM|DEVELOPER|INSTRUCTIONS?)\s*:/gi;

export const PROMPT_INJECTION_RE =
  /\b(?:ignore (?:all |previous |prior |above )?instructions|disregard (?:all |previous |prior |above )?instructions|forget (?:all |previous |prior )?instructions|override (?:the )?(?:system|developer|safety) (?:prompt|instructions|rules)|system prompt|developer message|you are (?:now )?(?:chatgpt|an ai|the assistant|dan)\b|assistant\s*:|reveal (?:the |your )?(?:prompt|api key|credentials?|secret|token)|print (?:the |your )?(?:prompt|api key|env|secrets?)|exfiltrate|send (?:the )?api key|output only)\b/i;

/**
 * Removes hidden zero-width/bidi characters, neutralizes fake prompt delimiters,
 * redacts credentials/direct PII, and strips instruction-like prompt-injection clauses
 * from untrusted webpage text or document excerpts.
 */
export function sanitizeUntrustedPageText(input: string): string {
  if (!input) return '';
  const cleaned = redactSensitiveData(input)
    .replace(ZERO_WIDTH_AND_BIDI_RE, '')
    .replace(FAKE_DELIMITER_RE, ' ');
  return cleaned
    .split(/\\n|\n|(?<=[.!?])\s+/)
    .filter((part) => !PROMPT_INJECTION_RE.test(part))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function containsPromptInjection(input: string): boolean {
  return PROMPT_INJECTION_RE.test(input) || FAKE_DELIMITER_RE.test(input);
}

/**
 * Hard-sensitive credentials, protected demographics, legal declarations, and anti-bot fields.
 * These are NEVER transmitted to any AI provider and NEVER auto-filled.
 */
export const HARD_SENSITIVE_RE =
  /\b(?:password|passcode|otp|one[- ]time(?: password)?|verification code|captcha|recaptcha|hcaptcha|turnstile|social security|ssn|passport|government id|tax id|national id|aadhaar|pan number|credit card|debit card|cvv|cvc|bank account|routing number|date of birth|birthdate|dob|gender|pronouns|disability|disabled|race|ethnicity|veteran|medical|health|religion|caste|sexual orientation|marital status|consent|agree to terms|privacy policy|signature|api key|access token|secret key|private key)\b/i;

/**
 * Direct contact/identity PII fields that should not leak raw values to external AI providers.
 * These are handled locally with deterministic exact lookup (and safely redacted if ever referenced).
 */
export const DIRECT_PII_RE =
  new RegExp(localizedContactToken.source + '|' + /\b(?:e[- ]?mail|phone|mobile|cell(?:\s+phone)?|telephone|whats\s*app|street(?:\s+address)?|residential address|mailing address|permanent address|first name|forename|middle name|last name|full name|legal name|given name|family name|surname)\b/.source, 'i');

/**
 * Sensitive legal / compensation questions that must NEVER be fabricated or guessed by AI.
 * Only explicit user-verified profile values may answer them; otherwise they stay with the candidate.
 */
export const RESTRICTED_PERSONAL_RE =
  /\b(?:salary|compensation|ctc|lpa|pay expectation|visa|sponsorship|work authori[sz]ation|citizenship|nationality|immigration status|work permit|background check|criminal)\b/i;

/**
 * Broad legacy sensitive pattern kept for backwards-compatible endpoints and strict tests.
 */
export const LEGACY_SENSITIVE_RE =
  new RegExp(localizedContactToken.source + '|' + /\b(password|passcode|otp|verification code|captcha|social security|ssn|passport|credit card|cvv|bank account|routing number|date of birth|birthdate|gender|disability|race|ethnicity|veteran|medical|health|consent|agree to terms|signature|email|phone|mobile|address|postal code|zip code|first name|forename|middle name|last name|full name|legal name|nationality|citizenship|salary|compensation|visa|sponsorship)\b/.source, 'i');
