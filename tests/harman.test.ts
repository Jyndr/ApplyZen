import { describe, it, expect } from 'vitest';
import { inferDefaultScope } from '../src/answer-memory';
import { classifyField, type RawFieldDescriptor } from '../src/fields';
import { blankKnowledge } from '../src/knowledge';
import { layoutText } from '../src/layout';
import { buildFillPlan, resolveNameParts, splitInternationalPhone } from '../src/match';

const base: RawFieldDescriptor = {
  key: 'k',
  tag: 'input',
  type: 'text',
  label: '',
  labelSource: 'label-for',
  name: '',
  id: '',
  autocomplete: '',
  placeholder: '',
  required: false,
  existingValue: false,
  isCustomWidget: false,
  formIndex: 0
};

describe('HARMAN extraction, mapping, privacy and scope defaults', () => {
  it('joins PDF drop-cap / small-caps initial letters without splitting a name word', () => {
    const out = layoutText(
      [
        { str: 'J', transform: [1, 0, 0, 1, 40, 750], width: 9, height: 18, hasEOL: false },
        { str: 'AYENDRA', transform: [1, 0, 0, 1, 51, 750], width: 65, height: 13, hasEOL: false },
        { str: 'PATEL', transform: [1, 0, 0, 1, 126, 750], width: 45, height: 13, hasEOL: true }
      ],
      600
    );
    expect(out.text).toBe('JAYENDRA PATEL');

    const withPeriod = layoutText(
      [
        { str: 'J.', transform: [1, 0, 0, 1, 40, 750], width: 10, height: 12, hasEOL: false },
        { str: 'Patel', transform: [1, 0, 0, 1, 55, 750], width: 32, height: 12, hasEOL: true }
      ],
      600
    );
    expect(withPeriod.text).toBe('J. Patel');
  });

  it('refuses to auto-fill a likely broken 1-letter first-name split and respects explicit overrides', () => {
    const broken = blankKnowledge();
    broken.name = 'J Ayendra Patel';
    expect(resolveNameParts(broken).uncertain).toBe(true);

    const fields = [
      classifyField({ ...base, key: 'fn', label: 'First Name' }),
      classifyField({ ...base, key: 'ln', label: 'Last Name' })
    ];
    const plan = buildFillPlan(fields, broken);
    expect(plan[0].status).toBe('manual');
    expect(plan[0].autoFillEligible).toBe(false);
    expect(plan[1].status).toBe('manual');
    expect(plan[1].autoFillEligible).toBe(false);

    broken.firstName = 'Jayendra';
    broken.lastName = 'Patel';
    const fixed = buildFillPlan(fields, broken);
    expect(fixed[0].value).toBe('Jayendra');
    expect(fixed[0].autoFillEligible).toBe(true);
    expect(fixed[1].value).toBe('Patel');
    expect(fixed[1].autoFillEligible).toBe(true);
  });

  it('splits international phone calling code from national number without dumping full phone into code field', () => {
    expect(splitInternationalPhone('+91 9876543210')).toEqual({ callingCode: '+91', national: '9876543210' });
    expect(splitInternationalPhone('+919876543210')).toEqual({ callingCode: '+91', national: '9876543210' });
    expect(splitInternationalPhone('9876543210')).toEqual({ callingCode: '', national: '9876543210' });

    const k = blankKnowledge();
    k.phone = '+91 9876543210';
    k.location.country = 'India';

    const fields = [
      classifyField({ ...base, key: 'cc', tag: 'select', type: 'select', label: 'Country Phone Code', options: ['India (+91)', 'United States (+1)'] }),
      classifyField({ ...base, key: 'ph', type: 'tel', label: 'Phone Number' }),
      classifyField({ ...base, key: 'ext', type: 'text', label: 'Phone Extension' })
    ];
    expect(fields[0].canonical).toBe('phoneCountryCode');
    expect(fields[1].canonical).toBe('phone');
    expect(fields[2].canonical).toBe('phoneExtension');

    const plan = buildFillPlan(fields, k);
    expect(plan[0].value).toBe('India (+91)');
    expect(plan[0].matchedOption).toBe('India (+91)');
    expect(plan[0].autoFillEligible).toBe(true);
    expect(plan[1].value).toBe('9876543210');
    expect(plan[1].autoFillEligible).toBe(true);
    expect(plan[2].status).toBe('missing');
  });

  it('never maps Preferred Name to legal first/full name and never auto-fills consent checkboxes', () => {
    expect(classifyField({ ...base, label: 'Preferred Name' }).canonical).not.toBe('fullName');
    expect(classifyField({ ...base, label: 'Preferred First Name' }).canonical).not.toBe('firstName');

    const consent = classifyField({ ...base, key: 'c1', type: 'checkbox', label: 'I agree to the Privacy Policy and candidate declaration' });
    expect(consent.canonical).toBe('consent');
    const [planItem] = buildFillPlan([consent], blankKnowledge());
    expect(planItem.status).toBe('manual');
    expect(planItem.autoFillEligible).toBe(false);
  });

  it('never dumps comma-separated skills into a single-choice select, allowing multi-select only', () => {
    const k = blankKnowledge();
    k.skills = ['TypeScript', 'Node.js'];
    const single = classifyField({ ...base, key: 's1', tag: 'select', type: 'select', label: 'Skills', options: ['TypeScript', 'Python'] });
    const multi = classifyField({ ...base, key: 's2', tag: 'select', type: 'select', label: 'Skills', multiple: true, options: ['TypeScript', 'Node.js', 'Python'] });
    const p1 = buildFillPlan([single], k)[0];
    const p2 = buildFillPlan([multi], k)[0];
    expect(p1.status).toBe('missing');
    expect(p2.status).toBe('ready');
    expect(p2.autoFillEligible).toBe(true);
  });

  it('assigns conservative default answer-memory scopes automatically', () => {
    expect(inferDefaultScope('First Name', 'firstName')).toBe('global-factual');
    expect(inferDefaultScope('Email Address', 'email')).toBe('global-factual');
    expect(inferDefaultScope('How did you hear about us?', undefined)).toBe('application');
    expect(inferDefaultScope('Have you ever worked for HARMAN before?', undefined)).toBe('company');
    expect(inferDefaultScope('Why are you interested in this role?', undefined)).toBe('role');
    expect(inferDefaultScope('Tell us something unique', undefined)).toBe('application');
  });
});
