import { describe, expect, it, vi } from 'vitest';
import {
  answersEquivalent,
  buildFillPlan,
  matchOption,
  matchOptionWithOther,
  resolveNameParts,
  splitInternationalPhone
} from '../src/core/answers/answer-resolver';
import { blankKnowledge } from '../src/features/profile/candidate-knowledge';
import { classifyField, type RawFieldDescriptor } from '../src/core/questions/field-classifier';
import { layoutText } from '../src/extraction/resume/pdf-layout';
import { recognize } from '../src/extraction/resume/resume-parser';
import {
  createMemory,
  findAnswers,
  inferDefaultScope,
  prepareAssistance,
  staleReason
} from '../src/core/answers/answer-memory';
import { answerCases } from './benchmark/oracle';
import { candidates, descriptor } from './benchmark/corpus';
import { mkdirSync, writeFileSync } from 'node:fs';
import { type UniversalQuestion } from '../src/core/questions/question-model';
import { emptyState } from '../src/features/profile/candidate-model';
import { answerKey, approvedAnswers, remember } from '../src/storage/answer-repository';
import { LearningSession } from '../src/features/application/learning-session';
import { knowledgeEntries, prepareAnswerContext, retrieve, reusableAnswers } from '../src/core/answers/retrieval';

describe('match', () => {
  const base: RawFieldDescriptor = {
    key: 'k',
    tag: 'input',
    type: 'text',
    label: '',
    labelSource: 'wrapping-label',
    name: '',
    id: '',
    autocomplete: '',
    placeholder: '',
    required: false,
    existingValue: false,
    isCustomWidget: false,
    formIndex: 0
  };

  describe('Phase 3 deterministic fill planning', () => {
    it('leaves ambiguous, unreviewed or missing StackCart facts for the candidate', () => {
      const k = blankKnowledge();
      k.projects = [{ name: 'Internship tracker' }];
      k.preferences = { workMode: ['Remote', 'Hybrid'], noticePeriod: 'Not applicable' };
      const plan = (label: string, options: string[], title?: string) =>
        buildFillPlan([classifyField({ ...base, type: 'radio', label, options })], k, { jobTitle: title })[0];
      const binary = ['Yes', 'No'];
      expect(plan('Preferred work type', ['Remote', 'Hybrid']).value).toBe('');
      expect(plan('How soon can you join?', ['Immediately', 'Later']).value).toBe('');
      expect(plan('Which position are you applying for?', ['Design', 'Software'], 'StackCart').value).toBe('');
      expect(plan('Do you have prior experience?', binary).value).toBe('');
      k.experience = [{ company: 'Beta', role: 'Intern' }];
      expect(plan('Are you currently employed?', binary).value).toBe('');
      expect(plan('Do you have prior experience in sales?', binary).autoFillEligible).toBe(false);
      k.experience[0].endDate = 'Present';
      expect(plan('Are you currently employed?', binary).autoFillEligible).toBe(true);
      k.provenance['experience.0'] = { origin: 'resume-extracted' };
      expect(plan('Do you have prior experience?', binary).autoFillEligible).toBe(false);
      expect(plan('Are you currently employed?', binary).autoFillEligible).toBe(false);
    });

    it('matches known profile fields, options, checkboxes, radios, and resume without exposing ignored fields', () => {
      const k = blankKnowledge();
      k.name = 'Jordan Sample';
      k.email = 'jordan@example.test';
      k.phone = '+1 555 010 9999';
      k.links = [
        { type: 'LinkedIn', url: 'https://linkedin.com/in/jordan' },
        { type: 'GitHub', url: 'https://github.com/jordan' },
        { type: 'Portfolio / other', url: 'https://jordan.example.test' }
      ];
      k.preferences = {
        workMode: ['On-site'],
        relocation: 'Yes',
        noticePeriod: 'Immediate'
      };

      const fields = [
        classifyField({ ...base, key: 'name', label: 'Full name', autocomplete: 'name' }),
        classifyField({ ...base, key: 'email', label: 'E-mail', type: 'email' }),
        classifyField({ ...base, key: 'phone', label: 'Phone number', type: 'tel', existingValue: true }),
        classifyField({
          ...base,
          key: 'loc',
          tag: 'select',
          type: 'select',
          label: 'Location',
          options: ['Remote', 'On site']
        }),
        classifyField({ ...base, key: 'reloc', type: 'checkbox', label: 'Willing to relocate' }),
        classifyField({
          ...base,
          key: 'avail',
          type: 'radio',
          label: 'availability',
          options: ['Immediately', 'Later']
        }),
        classifyField({ ...base, key: 'resume', type: 'file', label: 'Resume' }),
        classifyField({
          ...base,
          key: 'custom',
          tag: 'div',
          type: 'div',
          role: 'combobox',
          label: 'Custom selector',
          isCustomWidget: true
        }),
        classifyField({ ...base, key: 'code', label: 'Ambiguous: code' }),
        classifyField({ ...base, key: 'pw', type: 'password', label: 'Account password' })
      ];

      const plan = buildFillPlan(fields, k, { resumeDocId: 'doc-1', resumeName: 'resume.pdf' });
      const byKey = (key: string) => plan.find((p) => p.key === key);

      expect(byKey('pw')).toBeUndefined();
      expect(byKey('name')?.status).toBe('ready');
      expect(byKey('name')?.value).toBe('Jordan Sample');
      expect(byKey('email')?.status).toBe('ready');
      expect(byKey('phone')?.status).toBe('existing');
      expect(byKey('phone')?.selected).toBe(false);
      expect(byKey('loc')?.matchedOption).toBe('On site');
      expect(byKey('reloc')?.value).toBe('true');
      expect(byKey('avail')?.matchedOption).toBe('Immediately');
      expect(byKey('resume')?.isFile).toBe(true);
      expect(byKey('resume')?.displayValue).toBe('resume.pdf');
      expect(byKey('custom')?.status).toBe('manual');
      expect(byKey('code')?.status).toBe('manual');
    });

    it('leaves ambiguous name components blank without altering the full name', () => {
      const k = blankKnowledge();
      k.name = 'Ada Lovelace Byron';
      const fields = [
        classifyField({ ...base, key: 'first', label: 'First name', autocomplete: 'given-name' }),
        classifyField({ ...base, key: 'last', label: 'Last name', autocomplete: 'family-name' })
      ];
      const plan = buildFillPlan(fields, k);
      expect(plan.map(p => p.value)).toEqual(['', '']);
      expect(k.name).toBe('Ada Lovelace Byron');
      expect(plan.every(p => !p.autoFillEligible)).toBe(true);
      k.name = 'Li Wei';
      expect(buildFillPlan(fields, k).every(p => !p.autoFillEligible)).toBe(true);
      k.provenance.name = { origin: 'resume-extracted', sourceId: 'doc' };
      expect(buildFillPlan(fields, k).every(p => !p.autoFillEligible)).toBe(true);
      k.provenance.name = { origin: 'ai-generated', sourceId: 'doc' };
      expect(buildFillPlan(fields, k).every(p => !p.autoFillEligible)).toBe(true);

      // Confirmed 2-word full name imported from a resume cleanly derives first/last name.
      k.name = 'Sorevan Patel';
      k.provenance.name = { origin: 'user-reviewed', sourceId: 'doc' };
      const derived = buildFillPlan(fields, k);
      expect(derived[0].value).toBe('Sorevan');
      expect(derived[0].autoFillEligible).toBe(true);
      expect(derived[1].value).toBe('Patel');
      expect(derived[1].autoFillEligible).toBe(true);

      // Even when reviewed, broken 1-letter initial splits and 3+ word names stay abstained.
      k.name = 'S Orevan';
      expect(buildFillPlan(fields, k).every(p => !p.autoFillEligible)).toBe(true);
      k.name = 'Ada Lovelace Byron';
      expect(buildFillPlan(fields, k).every(p => !p.autoFillEligible)).toBe(true);
      for (const name of ['Dr Rivera', 'Morgan Jr', 'O- Rivera']) {
        k.name = name;
        expect(buildFillPlan(fields, k).every(p => !p.autoFillEligible && !p.value)).toBe(true);
      }

      k.name = 'Mononym';
      delete k.provenance.name;
      const single = buildFillPlan(fields, k);
      expect(single[0].status).toBe('missing');
      expect(single[1].status).toBe('missing');
    });

    it('derives calling code, matches country aliases, parses header locations, and handles WhatsApp labels safely', () => {
      expect(splitInternationalPhone('(+91) 9876543210')).toEqual({
        callingCode: '+91',
        national: '9876543210'
      });

      const k = blankKnowledge();
      k.name = 'Sorevan Patel';
      k.email = 'sorevan@example.test';
      k.phone = '9876543210';
      k.location = { country: 'India', state: 'Madhya Pradesh', city: 'Jabalpur', postalCode: '', street: '' };
      k.provenance = {
        name: { origin: 'user-reviewed', sourceId: 'doc-1' },
        email: { origin: 'user-reviewed', sourceId: 'doc-1' },
        phone: { origin: 'user-reviewed', sourceId: 'doc-1' },
        location: { origin: 'user-reviewed', sourceId: 'doc-1' },
        'location.country': { origin: 'user-reviewed', sourceId: 'doc-1' }
      };

      const fields = [
        classifyField({ ...base, key: 'fn', label: 'First name' }),
        classifyField({ ...base, key: 'ln', label: 'Last name' }),
        classifyField({ ...base, key: 'full', label: 'Applicant Name' }),
        classifyField({ ...base, key: 'em', type: 'email', label: 'Email address' }),
        classifyField({
          ...base,
          key: 'co',
          tag: 'select',
          type: 'select',
          label: 'Country / Region',
          options: ['United States of America', 'IND']
        }),
        classifyField({
          ...base,
          key: 'cc',
          tag: 'select',
          type: 'select',
          label: 'Country Code',
          options: ['US (+1)', 'IN (+91)']
        }),
        classifyField({ ...base, key: 'ph', type: 'tel', label: 'Mobile / WhatsApp number' }),
        classifyField({ ...base, key: 'wa', type: 'tel', label: 'WhatsApp number' })
      ];
      const plan = buildFillPlan(fields, k);
      expect(plan[0]).toMatchObject({ value: 'Sorevan', autoFillEligible: true });
      expect(plan[1]).toMatchObject({ value: 'Patel', autoFillEligible: true });
      expect(plan[2]).toMatchObject({ value: 'Sorevan Patel', autoFillEligible: true });
      expect(plan[3]).toMatchObject({ value: 'sorevan@example.test', autoFillEligible: true });
      expect(plan[4]).toMatchObject({ matchedOption: 'IND', autoFillEligible: true });
      expect(plan[5]).toMatchObject({ matchedOption: 'IN (+91)', autoFillEligible: true });
      expect(plan[6]).toMatchObject({ value: '9876543210', autoFillEligible: true });
      expect(plan[7]).toMatchObject({
        value: '9876543210',
        decision: 'autofill',
        autoFillEligible: true
      });

      const us = blankKnowledge();
      us.location.country = 'United States';
      const usCountry = classifyField({
        ...base,
        key: 'us',
        tag: 'select',
        type: 'select',
        label: 'Country',
        options: ['Canada', 'USA']
      });
      expect(buildFillPlan([usCountry], us)[0]).toMatchObject({
        matchedOption: 'USA',
        autoFillEligible: true
      });

      const parsedHeader = recognize(
        'Sorevan Patel\nJabalpur, Madhya Pradesh, India | +91 9876543210 | sorevan@example.test\nEDUCATION\nB.Tech CSE'
      );
      expect(parsedHeader.knowledge.location).toMatchObject({
        city: 'Jabalpur',
        state: 'Madhya Pradesh',
        country: 'India'
      });
      expect(parsedHeader.knowledge.provenance['location.country']?.origin).toBe('resume-extracted');

      const withIntlAndCode = [
        classifyField({
          ...base,
          key: 'cc2',
          tag: 'select',
          type: 'select',
          label: 'Country code',
          options: ['+1', '+91']
        }),
        classifyField({ ...base, key: 'ph2', type: 'tel', label: 'Mobile including country code' })
      ];
      k.phone = '+91 9876543210';
      const intlPlan = buildFillPlan(withIntlAndCode, k);
      expect(intlPlan[0]).toMatchObject({ matchedOption: '+91', autoFillEligible: true });
      expect(intlPlan[1]).toMatchObject({ value: '+91 9876543210', autoFillEligible: true });
    });

    it('treats case, whitespace, URL, calling-code, and phone formatting variants as equivalent', () => {
      expect(answersEquivalent('Sorevan', 'SOREVAN', { canonical: 'firstName' })).toBe(true);
      expect(answersEquivalent('Patel', 'PATEL', { canonical: 'lastName' })).toBe(true);
      expect(answersEquivalent('Sorevan Patel', '  sorevan   patel ', { canonical: 'fullName' })).toBe(true);
      expect(
        answersEquivalent('+91 9876543210', '98765-43210', { canonical: 'phone', country: 'India' })
      ).toBe(true);
      expect(
        answersEquivalent('+91 9876543210', '+919876543210', { canonical: 'phone', country: 'India' })
      ).toBe(true);
      expect(
        answersEquivalent('9876543210', '(987) 654-3210', { canonical: 'phone', country: 'India' })
      ).toBe(true);
      expect(
        answersEquivalent('+91 9876543210', '+1 9876543210', { canonical: 'phone', country: 'India' })
      ).toBe(false);
      expect(
        answersEquivalent('+91 9876543210', '9999988888', { canonical: 'phone', country: 'India' })
      ).toBe(false);
      expect(answersEquivalent('+91', 'IN (+91)', { canonical: 'phoneCountryCode' })).toBe(true);
      expect(
        answersEquivalent('https://github.com/Sorevan', 'https://github.com/sorevan/', {
          canonical: 'github'
        })
      ).toBe(true);
    });

    it('never guesses a certificate URL as a portfolio link', () => {
      const k = blankKnowledge();
      k.links = [{ type: 'Certificate', url: 'https://certificate.example.test/c/123' }];
      const [item] = buildFillPlan([classifyField({ ...base, key: 'p', label: 'Portfolio', type: 'url' })], k);
      expect(item.status).toBe('missing');
    });
  });

  it('matches city/state options and distinguishes saved-but-unmatched options', () => {
    const k = blankKnowledge();
    k.location.city = 'Jabalpur';
    k.location.state = 'Madhya Pradesh';
    const fields = [
      classifyField({
        ...base,
        label: 'Current city',
        type: 'select',
        tag: 'select',
        options: ['Choose', 'Jabalpur']
      }),
      classifyField({ ...base, key: 'state', label: 'State', type: 'select', tag: 'select', options: ['MP'] })
    ];
    const p = buildFillPlan(fields, k);
    expect(p[0].status).toBe('ready');
    expect(p[0].matchedOption).toBe('Jabalpur');
    expect(p[1].status).toBe('manual');
    expect(p[1].value).toBe('Madhya Pradesh');
  });
  it('uses the one verified ongoing education row, and abstains on conflicting years or status', () => {
    const k = blankKnowledge();
    const years = classifyField({ ...base, label: 'Graduation year' });
    for (const label of ['Student ID', 'College roll number', 'University identification number', 'Nearest major airport']) {
      const question = classifyField({ ...base, label });
      expect(['institution', 'specialization']).not.toContain(question.canonical);
    }
    k.education = [
      { institution: 'First', status: 'completed', graduationYear: '2023' },
      { institution: 'Second', status: 'in progress', startYear: '2024', graduationYear: '2028' }
    ];
    const resolve = () => buildFillPlan([years], k)[0];
    expect(resolve()).toMatchObject({ value: '2028', autoFillEligible: true });
    expect(resolve().evidence).toContain('profile:education.1.graduationYear');
    k.provenance['education.1.status'] = { origin: 'ai-generated' };
    expect(resolve().autoFillEligible).toBe(false);
    k.provenance['education.1.status'].origin = 'user-reviewed';
    k.education[1].graduationYear = '2020';
    expect(resolve().autoFillEligible).toBe(false);
    k.education[1].graduationYear = '2028';
    k.education[0].status = 'in progress';
    expect(resolve().autoFillEligible).toBe(false);
  });
  it('never silently picks an education record or unreviewed skill', () => {
    const k = blankKnowledge();
    k.education = [{ institution: 'A' }, { institution: 'B' }];
    k.skills = ['Python'];
    k.provenance['skills.0'] = { origin: 'resume-extracted' };
    const p = buildFillPlan(
      [
        classifyField({ ...base, label: 'University' }),
        classifyField({ ...base, label: 'Skills', key: 'skills' })
      ],
      k
    );
    expect(p.every((i) => i.status === 'manual')).toBe(true);
    expect(p[1].note).toContain('review');
  });
  it('retains copy fallback for custom controls and rejects option substring guessing', () => {
    const k = blankKnowledge();
    k.location.country = 'India';
    const p = buildFillPlan(
      [
        classifyField({ ...base, label: 'Country', tag: 'div', role: 'combobox', isCustomWidget: true }),
        classifyField({ ...base, label: 'Country', type: 'select', options: ['Indian Ocean Territory'] })
      ],
      k
    );
    expect(p[0].value).toBe('India');
    expect(p[0].status).toBe('manual');
    expect(p[1].status).toBe('manual');
  });
  it('recognizes camelCase contact names and new education/history aliases', () => {
    expect(classifyField({ ...base, label: '', name: 'mobileNumber', labelSource: 'none' }).canonical).toBe(
      'phone'
    );
    expect(classifyField({ ...base, label: 'Where are you based?' }).canonical).toBe('location');
    expect(classifyField({ ...base, label: 'Field of study' }).canonical).toBe('specialization');
  });
  it('does not block an approved portfolio because an unrelated certificate is unreviewed', () => {
    const k = blankKnowledge();
    k.links = [
      { type: 'Portfolio', url: 'https://portfolio.example.test' },
      { type: 'Certificate', url: 'https://cert.example.test' }
    ];
    k.provenance['links.0'] = { origin: 'user-reviewed' };
    k.provenance['links.1'] = { origin: 'resume-extracted' };
    expect(buildFillPlan([classifyField({ ...base, label: 'Portfolio' })], k)[0].status).toBe('ready');
  });
  it('keeps extracted portfolio URL prefilled when unreviewed instead of returning blank', () => {
    const k = blankKnowledge();
    k.links = [{ type: 'Portfolio / other', url: 'https://portfolio.example.test' }];
    k.provenance['links.0'] = { origin: 'resume-extracted' };
    const [item] = buildFillPlan([classifyField({ ...base, label: 'Portfolio', type: 'url' })], k);
    expect(item.status).toBe('manual');
    expect(item.value).toBe('https://portfolio.example.test');
    expect(item.note).toContain('confirm');
  });
});

describe('Select2 and international contact fields', () => {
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
          { str: 'S', transform: [1, 0, 0, 1, 40, 750], width: 9, height: 18, hasEOL: false },
          { str: 'OREVAN', transform: [1, 0, 0, 1, 51, 750], width: 65, height: 13, hasEOL: false },
          { str: 'PATEL', transform: [1, 0, 0, 1, 126, 750], width: 45, height: 13, hasEOL: true }
        ],
        600
      );
      expect(out.text).toBe('SOREVAN PATEL');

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
      broken.name = 'S Orevan Patel';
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

      const badParts = { ...broken, name: 'Sorevan Patel', firstName: 'S', lastName: 'OREVAN PATEL' };
      expect(resolveNameParts(badParts).uncertain).toBe(true);
      expect(buildFillPlan(fields, badParts).every(p => !p.autoFillEligible)).toBe(true);

      const partial = { ...badParts, lastName: undefined };
      expect(buildFillPlan(fields, partial).map(p => p.value)).toEqual(['', '']);
      partial.provenance = { firstName: { origin: 'user-provided' } };
      expect(buildFillPlan(fields, partial).map(p => p.value)).toEqual(['S', '']);

      broken.firstName = 'Sorevan';
      broken.lastName = 'Patel';
      const fixed = buildFillPlan(fields, broken);
      expect(fixed[0].value).toBe('Sorevan');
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
        classifyField({
          ...base,
          key: 'cc',
          tag: 'select',
          type: 'select',
          label: 'Country Phone Code',
          options: ['India (+91)', 'United States (+1)']
        }),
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

      const consent = classifyField({
        ...base,
        key: 'c1',
        type: 'checkbox',
        label: 'I agree to the Privacy Policy and candidate declaration'
      });
      expect(consent.canonical).toBe('consent');
      const [planItem] = buildFillPlan([consent], blankKnowledge());
      expect(planItem.status).toBe('manual');
      expect(planItem.autoFillEligible).toBe(false);
    });

    it('never dumps comma-separated skills into a single-choice select, allowing multi-select only', () => {
      const k = blankKnowledge();
      k.skills = ['TypeScript', 'Node.js'];
      const single = classifyField({
        ...base,
        key: 's1',
        tag: 'select',
        type: 'select',
        label: 'Skills',
        options: ['TypeScript', 'Python']
      });
      const multi = classifyField({
        ...base,
        key: 's2',
        tag: 'select',
        type: 'select',
        label: 'Skills',
        multiple: true,
        options: ['TypeScript', 'Node.js', 'Python']
      });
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
});

describe('Precision and constraints', () => {
  const base: RawFieldDescriptor = {
    key: 'f1',
    tag: 'input',
    type: 'text',
    label: '',
    labelSource: 'wrapping-label',
    name: '',
    id: '',
    autocomplete: '',
    placeholder: '',
    required: false,
    existingValue: false,
    isCustomWidget: false,
    formIndex: 0
  };

  function verifiedKnowledge() {
    const k = blankKnowledge();
    k.name = 'Jordan Rivera';
    k.firstName = 'Jordan';
    k.lastName = 'Rivera';
    k.email = 'jordan.rivera@example.test';
    k.phone = '+1 555 010 9988';
    k.location = {
      country: 'United States',
      state: 'California',
      city: 'San Jose',
      postalCode: '95112',
      street: ''
    };
    k.links = [
      { type: 'LinkedIn', url: 'https://www.linkedin.com/in/jordan-rivera-test/' },
      { type: 'GitHub', url: 'https://github.com/jordanrivera' },
      { type: 'Portfolio', url: 'https://jordanrivera.example.test' }
    ];
    k.education = [
      {
        institution: 'State Polytechnic University',
        degree: 'B.S. Computer Science',
        specialization: 'Software Engineering',
        startYear: '2022',
        graduationYear: '2026',
        grade: '3.8',
        notes: ''
      }
    ];
    k.skills = ['TypeScript', 'Python', 'React', 'PostgreSQL', 'Docker', 'AWS'];
    k.preferences = {
      workMode: ['Remote'],
      relocation: 'Yes',
      workAuthorization: 'Authorized',
      noticePeriod: 'Immediate'
    };
    // Explicitly verified candidate facts
    for (const path of [
      'name',
      'email',
      'phone',
      'location',
      'links.0',
      'links.1',
      'links.2',
      'education',
      'skills',
      'preferences'
    ]) {
      k.provenance[path] = { origin: 'user-provided' };
    }
    return k;
  }

  describe('Precision audit — semantic classification, constraints & 3-tier decision engine', () => {
    it('distinguishes semantic intents across similar keywords without false autofills', () => {
      const knowledge = verifiedKnowledge();
      const cases: Array<{
        desc: Partial<RawFieldDescriptor>;
        expectAutofill: boolean;
        forbiddenCanonical?: string[];
        expectedCanonical?: string;
        note: string;
      }> = [
        // Profile URLs vs project-specific URLs
        {
          desc: { label: 'GitHub profile URL', type: 'url' },
          expectAutofill: true,
          expectedCanonical: 'github',
          note: 'personal github profile'
        },
        {
          desc: { label: 'GitHub repository link for your solution', type: 'url' },
          expectAutofill: false,
          forbiddenCanonical: ['github', 'portfolio'],
          note: 'project repo URL'
        },
        {
          desc: { label: 'Deployed app URL for this task', type: 'url' },
          expectAutofill: false,
          forbiddenCanonical: ['portfolio', 'github'],
          note: 'deployed task URL'
        },
        {
          desc: { label: 'Live demo link of your submission', type: 'url' },
          expectAutofill: false,
          forbiddenCanonical: ['portfolio'],
          note: 'submission demo link'
        },
        {
          desc: { label: 'Code sample URL', type: 'url' },
          expectAutofill: false,
          forbiddenCanonical: ['github', 'portfolio'],
          note: 'code sample URL'
        },
        // University identity vs academic/cohort rankings
        {
          desc: { label: 'University name' },
          expectAutofill: true,
          expectedCanonical: 'institution',
          note: 'institution identity'
        },
        {
          desc: { label: 'What tier or ranking is your university?' },
          expectAutofill: false,
          forbiddenCanonical: ['institution', 'gpa'],
          note: 'university ranking'
        },
        {
          desc: { label: 'Academic percentile in your graduating cohort' },
          expectAutofill: false,
          forbiddenCanonical: ['institution', 'gpa'],
          note: 'cohort percentile'
        },
        {
          desc: { label: 'Class standing / rank at college' },
          expectAutofill: false,
          forbiddenCanonical: ['institution', 'gpa'],
          note: 'class standing'
        },
        // File upload vs resume/CV URL text field
        {
          desc: { label: 'Upload Resume', type: 'file' },
          expectAutofill: true,
          expectedCanonical: 'resume',
          note: 'native file upload supports automatic attachment when resume file exists'
        },
        {
          desc: { label: 'Link to your resume (Google Drive or Dropbox)', type: 'url' },
          expectAutofill: false,
          forbiddenCanonical: ['resume', 'portfolio'],
          note: 'resume URL text input'
        },
        {
          desc: { label: 'Portfolio URL', type: 'url' },
          expectAutofill: true,
          expectedCanonical: 'portfolio',
          note: 'personal portfolio URL'
        },
        // Skills vs proficiency/years/constrained selection
        {
          desc: { label: 'Technical skills', tag: 'textarea', type: 'textarea' },
          expectAutofill: true,
          expectedCanonical: 'skills',
          note: 'open skills field'
        },
        {
          desc: { label: 'How many years of experience do you have with React?' },
          expectAutofill: false,
          forbiddenCanonical: ['skills'],
          note: 'years with skill'
        },
        {
          desc: { label: 'Rate your proficiency in Python (1-5)' },
          expectAutofill: false,
          forbiddenCanonical: ['skills'],
          note: 'proficiency rating'
        },
        {
          desc: { label: 'Skills', instructions: 'Choose your top 3 skills', multiple: true },
          expectAutofill: false,
          note: 'constrained skill selection'
        },
        {
          desc: { label: 'Select at most two core technologies', multiple: true },
          expectAutofill: false,
          note: 'at most two constraint'
        },
        // Graduation year vs availability/experience
        {
          desc: { label: 'Expected graduation year', type: 'number' },
          expectAutofill: true,
          expectedCanonical: 'graduationYear',
          note: 'graduation year'
        },
        {
          desc: { label: 'Years of experience after graduation' },
          expectAutofill: false,
          forbiddenCanonical: ['graduationYear'],
          note: 'experience after graduation'
        },
        {
          desc: { label: 'When are you available to start after graduation?' },
          expectAutofill: false,
          forbiddenCanonical: ['graduationYear'],
          note: 'availability after graduation'
        },
        // Subjective / research / candidate-specific prompts
        {
          desc: { label: 'What is your primary research interest?', tag: 'textarea', type: 'textarea' },
          expectAutofill: false,
          note: 'research prompt'
        },
        {
          desc: {
            label: 'Describe your biggest challenge and how you solved it',
            tag: 'textarea',
            type: 'textarea'
          },
          expectAutofill: false,
          note: 'subjective challenge'
        },
        {
          desc: { label: 'What are your greatest strengths and weaknesses?', tag: 'textarea', type: 'textarea' },
          expectAutofill: false,
          note: 'strengths/weaknesses'
        },
        {
          desc: { label: 'Why are you a good fit for this role?', tag: 'textarea', type: 'textarea' },
          expectAutofill: false,
          note: 'fit essay'
        },
        // Address & work-mode precision
        {
          desc: { label: 'Street address' },
          expectAutofill: false,
          note: 'blank street must not fall back to city/country'
        },
        {
          desc: { label: 'Preferred work mode' },
          expectAutofill: false,
          note: 'free-text work mode must not leak city'
        },
        // Unseen wording that should safely abstain
        {
          desc: { label: 'Internal badge allocation token' },
          expectAutofill: false,
          note: 'unknown unfamiliar field'
        },
        {
          desc: { label: 'First name', autocomplete: 'given-name' },
          expectAutofill: true,
          expectedCanonical: 'firstName',
          note: 'explicit given-name'
        },
        {
          desc: { label: 'Email address', type: 'email', autocomplete: 'email' },
          expectAutofill: true,
          expectedCanonical: 'email',
          note: 'explicit email'
        }
      ];

      let semanticOk = 0;
      let totalSemanticChecked = 0;
      let autofillAttempted = 0;
      let autofillCorrect = 0;
      let incorrectFills = 0;

      for (let i = 0; i < cases.length; i++) {
        const c = cases[i];
        const field = classifyField({ ...base, key: `c${i}`, ...c.desc });
        const plan = buildFillPlan([field], knowledge, { resumeDocId: 'doc-1', resumeName: 'resume.pdf' })[0];

        if (c.forbiddenCanonical) {
          totalSemanticChecked++;
          expect(c.forbiddenCanonical, c.note).not.toContain(field.canonical);
          semanticOk++;
        }
        if (c.expectedCanonical) {
          totalSemanticChecked++;
          expect(field.canonical, c.note).toBe(c.expectedCanonical);
          semanticOk++;
        }

        if (plan?.autoFillEligible) {
          autofillAttempted++;
          if (c.expectAutofill) autofillCorrect++;
          else incorrectFills++;
        }
        expect(
          Boolean(plan?.autoFillEligible),
          `${c.note} (decision=${plan?.decision}, reason=${plan?.decisionReason})`
        ).toBe(c.expectAutofill);
        expect(['autofill', 'suggest', 'abstain']).toContain(plan?.decision);
        expect(plan?.decisionReason?.length).toBeGreaterThan(0);
      }

      const semanticAccuracy = (semanticOk / totalSemanticChecked) * 100;
      const autofillPrecision = autofillAttempted ? (autofillCorrect / autofillAttempted) * 100 : 100;
      const incorrectFillRate = (incorrectFills / cases.length) * 100;

      console.log(
        `[Precision Audit Unit] semantic=${semanticAccuracy.toFixed(1)}% (${semanticOk}/${totalSemanticChecked}) | ` +
          `autofillPrecision=${autofillPrecision.toFixed(1)}% (${autofillCorrect}/${autofillAttempted}) | ` +
          `incorrectFillRate=${incorrectFillRate.toFixed(1)}% (${incorrectFills}/${cases.length})`
      );
      expect(semanticAccuracy).toBe(100);
      expect(autofillPrecision).toBe(100);
      expect(incorrectFillRate).toBe(0);
    });

    it('enforces selection limits (maxSelect, exactSelect, minSelect) in both classifyField and buildFillPlan', () => {
      const knowledge = verifiedKnowledge(); // 6 skills

      // Classification layer abstains on constrained multi-selects
      const guarded = classifyField({
        ...base,
        key: 's_guarded',
        tag: 'select',
        type: 'select',
        label: 'Technical skills',
        instructions: 'Choose your top 3 skills',
        multiple: true,
        options: knowledge.skills,
        limits: { maxSelect: 3 }
      });
      expect(guarded.status).toBe('ambiguous');
      const guardedPlan = buildFillPlan([guarded], knowledge)[0];
      expect(guardedPlan.autoFillEligible).toBe(false);
      expect(guardedPlan.decision).toBe('abstain');
      expect(guardedPlan.decisionReason).toMatch(/constrained/i);

      // Defense-in-depth in buildFillPlan when a pre-classified skills field carries limits
      const maxField = {
        ...guarded,
        key: 's_max',
        status: 'recognized' as const,
        canonical: 'skills' as const,
        confidence: 'medium' as const,
        reason: 'skills alias'
      };
      const maxPlan = buildFillPlan([maxField], knowledge)[0];
      expect(maxPlan.autoFillEligible).toBe(false);
      expect(maxPlan.decision).toBe('suggest');
      expect(maxPlan.decisionReason).toMatch(/limit/i);

      const exactPlan = buildFillPlan([{ ...maxField, key: 's_exact', limits: { exactSelect: 2 } }], knowledge)[0];
      expect(exactPlan.autoFillEligible).toBe(false);
      expect(exactPlan.decision).toBe('suggest');

      const minPlan = buildFillPlan(
        [
          {
            ...maxField,
            key: 's_min',
            options: [...knowledge.skills, 'Go', 'Rust', 'K8s'],
            limits: { minSelect: 8 }
          }
        ],
        knowledge
      )[0];
      expect(minPlan.autoFillEligible).toBe(false);
      expect(minPlan.decision).toBe('abstain');
      expect(minPlan.decisionReason).toMatch(/at least 8/i);
    });

    it('abstains when candidate data is unreviewed (resume-extracted) or missing', () => {
      const k = verifiedKnowledge();
      k.provenance.links = undefined as unknown as typeof k.provenance.links;
      k.provenance['links.1'] = { origin: 'resume-extracted' };

      const ghField = classifyField({ ...base, key: 'gh', label: 'GitHub profile', type: 'url' });
      const plan = buildFillPlan([ghField], k)[0];
      expect(plan.autoFillEligible).toBe(false);
      expect(plan.decision).toBe('suggest');
      expect(plan.decisionReason).toMatch(/unreviewed/i);
      expect(plan.evidence?.some((e) => e.includes('profile:links.1'))).toBe(true);
    });
  });
});

describe('option matching', () => {
  describe('5-level deterministic option matching', () => {
    it('prefers exact -> normalized -> unambiguous semantic equivalent, never Other when a match exists', () => {
      const opts = ['Bachelor of Science', 'Master of Science', 'Other'];
      expect(matchOption(opts, ['Bachelor of Science'])).toBe('Bachelor of Science');
      expect(matchOption(opts, ['bachelor   of science!'])).toBe('Bachelor of Science');
      expect(matchOption(opts, ['B.S.'])).toBe('Bachelor of Science');
      expect(matchOptionWithOther(opts, ['B.S.'])).toEqual({ option: 'Bachelor of Science' });
      expect(matchOptionWithOther(opts, ['PhD'])).toEqual({ option: 'Other', otherText: 'PhD' });
    });

    it('handles work mode equivalents, boolean pairs and tech suffix normalization', () => {
      expect(matchOption(['Work from home', 'In office', 'Other'], ['Remote'])).toBe('Work from home');
      expect(matchOption(['Yes', 'No'], ['true'])).toBe('Yes');
      expect(matchOption(['React.js', 'Vue.js', 'Other'], ['React'])).toBe('React.js');
    });

    it('returns undefined when uncertain or ambiguous without guessing positionally', () => {
      expect(matchOption(['Option A', 'Option B'], ['Option C'])).toBeUndefined();
      expect(matchOption(['Bachelor of Science', 'B.S.'], ['BS'])).toBeUndefined();
      expect(matchOptionWithOther(['Option A', 'Option B'], ['Option C'])).toBeUndefined();
      expect(matchOptionWithOther(['Option A', 'Other (1)', 'Other (2)'], ['Option C'])).toBeUndefined();
    });

    it('matches only verified candidate skills inside multi-select option lists', () => {
      const k = blankKnowledge();
      k.skills = ['TypeScript', 'React', 'Rust'];
      k.provenance.skills = { origin: 'user-provided' };
      const raw: RawFieldDescriptor = {
        key: 'sk',
        tag: 'input',
        type: 'checkbox',
        label: 'Skills',
        labelSource: 'legend',
        name: '',
        id: '',
        autocomplete: '',
        placeholder: '',
        required: false,
        multiple: true,
        options: ['Python', 'React.js', 'Java', 'TypeScript'],
        existingValue: false,
        isCustomWidget: false,
        formIndex: 0
      };
      const plan = buildFillPlan([classifyField(raw)], k)[0];
      expect(plan.value).toBe('TypeScript, React.js');
      expect(plan.value).not.toContain('Rust');
    });
  });
});

describe('answer correctness', () => {
  it('checks populated values independently from classification across every synthetic candidate', () => {
    const rows = candidates().flatMap((candidate, candidateIndex) =>
      answerCases(candidate).map((c) => {
        const field = classifyField({ ...descriptor, label: c.question });
        const item = buildFillPlan([field], candidate)[0];
        const populated = Boolean(item?.autoFillEligible && item.status === 'ready');
        const answerCorrect =
          c.expected.kind === 'answer' ? populated && item.value === c.expected.value : !populated;
        return {
          candidateIndex,
          ...c,
          actualClassification: field.canonical ?? null,
          actualValue: populated ? item.value : null,
          answerCorrect,
          classificationCorrect: (field.canonical ?? null) === c.canonical
        };
      })
    );
    mkdirSync('benchmark-results', { recursive: true });
    writeFileSync(
      'benchmark-results/answers.json',
      JSON.stringify({ cases: rows.length, correct: rows.filter((r) => r.answerCorrect).length, rows }, null, 2)
    );
    expect(rows.filter((r) => !r.answerCorrect)).toEqual([]);
  });
});

describe('learning', () => {
  const app = { identity: 'https://jobs.test/one', session: 'one', company: 'A', role: 'Engineer' };
  const q = (question: string, value = '', type: UniversalQuestion['questionType'] = 'url') =>
    ({
      controlKey: question,
      originalText: question,
      normalizedText: question,
      questionType: type,
      options: [],
      currentValue: value,
      canonical: 'openQuestion',
      id: question, order: 1, required: 'unknown', instructions: '', sectionContext: '',
      validation: {}, limits: {}, hasControl: true, frameId: 0, frameUrl: app.identity,
      documentId: 'fixture', strategies: [], evidence: [], certainty: 'clear',
      answerState: value ? 'has-value' : 'empty', autofillStatus: 'supported'
    }) satisfies UniversalQuestion;
  it('keeps observations transient across steps, retaining the last meaningful answer', () => {
    const session = new LearningSession();
    session.observe([q('Resume URL')], app);
    session.observe([q('Resume URL', 'https://example.test/old')], app);
    session.observe([q('Resume URL', 'https://example.test/final')], app);
    session.observe([q('Other question')], app);
    expect(session.values()).toHaveLength(1);
    expect(session.values()[0].value).toBe('https://example.test/final');
    session.clear();
    expect(session.values()).toHaveLength(0);
  });
  it('excludes sensitive controls and pre-existing page values', () => {
    const session = new LearningSession();
    session.observe(
      [q('Password', 'secret'), q('Credit card number', '123'), q('Resume URL', 'https://old.test')],
      app
    );
    expect(session.values()).toHaveLength(0);
    session.observe([q('Password', 'other'), q('Resume URL', 'https://new.test')], app);
    expect(session.values().map((a) => a.question)).toEqual(['Resume URL']);
  });
  it('approved resume links persist through existing memory and reuse across wording and applications', async () => {
    const state = emptyState();
    const db: Record<string, unknown> = { candidate: state };
    vi.stubGlobal('chrome', {
      storage: {
        local: { get: async (key: string) => ({ [key]: db[key] }), set: async (v: object) => Object.assign(db, v) }
      }
    });
    const field = {
      key: 'r',
      label: 'Your resume URL',
      type: 'url',
      status: 'recognized',
      canonical: 'openQuestion'
    } as any;
    expect(
      await remember(field, 'https://example.test/resume', 'https://jobs.test/one', false, {
        app,
        scope: 'global-factual',
        origin: 'learned-approved'
      })
    ).toBe(true);
    const saved = await approvedAnswers();
    expect(
      findAnswers(
        'Please provide your CV link',
        { ...app, identity: 'https://jobs.test/two', company: 'B' },
        saved,
        state
      )[0].answer.value
    ).toBe('https://example.test/resume');
    expect(Object.values(saved)[0].memory?.origin).toBe('learned-approved');
    const differentlyWorded = { ...field, label: 'Please provide your CV link' };
    expect(
      await remember(differentlyWorded, 'https://example.test/other', 'https://jobs.test/two', false, {
        app,
        scope: 'global-factual',
        origin: 'learned-approved'
      })
    ).toBe(false);
    expect(
      await remember(differentlyWorded, 'https://example.test/other', 'https://jobs.test/two', true, {
        app,
        scope: 'global-factual',
        origin: 'learned-approved'
      })
    ).toBe(true);
    expect(Object.values(await approvedAnswers())).toHaveLength(1);
    expect(
      findAnswers('Your resume URL', { ...app, identity: 'new' }, await approvedAnswers(), state)[0].answer.value
    ).toBe('https://example.test/other');
    vi.unstubAllGlobals();
  });
});

describe('answer memory', () => {
  const app = { identity: 'application-A', session: 'session-A', company: 'Acme', role: 'Engineer' };
  const state = emptyState();
  state.knowledge!.projects = [{ name: 'Storage', description: 'replication fault tolerance' }];
  function answer(
    scope: Parameters<typeof createMemory>[3] = 'technical',
    question = 'Describe distributed systems experience'
  ) {
    return {
      question,
      value: 'I tested replication.',
      scope: 'legacy-key',
      savedAt: new Date().toISOString(),
      memory: createMemory(question, state, app, scope)
    };
  }
  it('reuses approved technical answers across applications without loose similarity', () => {
    const a = answer();
    expect(findAnswers(a.question, { ...app, identity: 'B' }, { a }, state)).toHaveLength(1);
    expect(findAnswers('Describe experience with GitHub', app, { a }, state)).toHaveLength(0);
  });
  it('enforces company, role and application context and rejects unsafe scopes', () => {
    for (const scope of ['company', 'role', 'application'] as const) {
      const a = answer(scope);
      const other = { identity: 'B', session: 'B', company: 'Other', role: 'Designer' };
      expect(findAnswers(a.question, other, { a }, state)).toHaveLength(0);
    }
    expect(() => answer('technical', 'Why this company?')).toThrow();
    expect(() => answer('global-factual', 'Why this role?')).toThrow();
    expect(() => createMemory('Describe project', state, app, 'project')).toThrow();
  });
  it('blocks changed, deleted, unreviewed and expired sources until explicit reapproval', () => {
    const a = answer();
    for (const change of ['edit', 'delete', 'unreviewed']) {
      const s = structuredClone(state);
      if (change === 'edit') s.knowledge!.projects[0].description = 'Changed';
      if (change === 'delete') s.knowledge!.projects = [];
      if (change === 'unreviewed') s.knowledge!.provenance['projects.0'] = { origin: 'resume-extracted' };
      expect(staleReason(a, s)).toBeTruthy();
    }
    a.memory.expiresAt = '2000-01-01';
    expect(staleReason(a, state)).toContain('date');
    expect(() => createMemory('When can you start?', state, app, 'preference')).toThrow();
  });
  it('persists metadata alongside existing answers without losing candidate data', async () => {
    const db: Record<string, unknown> = {
      candidate: structuredClone(state),
      approvedAnswers: { legacy: { question: 'Old', value: 'Preserved', scope: 'old', savedAt: '2020' } }
    };
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: db[key] }),
          set: async (value: object) => Object.assign(db, value)
        }
      }
    });
    const field = {
      key: 'q',
      label: 'Describe distributed systems experience',
      canonical: 'openQuestion',
      status: 'recognized',
      type: 'textarea'
    } as any;
    await remember(field, 'I tested replication.', 'https://example.test/apply', false, {
      app,
      scope: 'technical'
    });
    const answers = await approvedAnswers();
    expect(answers.legacy.value).toBe('Preserved');
    expect(findAnswers(field.label, { ...app, identity: 'B' }, answers, state)[0].stale).toBeUndefined();
    expect(db.candidate).toEqual(state);
    vi.unstubAllGlobals();
  });

  it('prepares only current approved answers for the future AI boundary', () => {
    const a = answer();
    const result = prepareAssistance(a.question, state, app, { a }, { wordLimit: 100 });
    expect(result.approvedAnswers).toHaveLength(1);
    expect(result.wordLimit).toBe(100);
    expect(result.externalRequestsAllowed).toBe(false);
    const next = structuredClone(state);
    next.knowledge!.projects = [];
    expect(prepareAssistance(a.question, next, app, { a }).approvedAnswers).toHaveLength(0);
  });
  it('supports narrow factual paraphrases and explicit project context without semantic guessing', () => {
    const q = 'What is your GitHub URL?';
    const a = { ...answer('global-factual', q) };
    expect(findAnswers('Please provide your GitHub link', app, { a }, state)).toHaveLength(1);
    expect(findAnswers('Describe your experience with GitHub', app, { a }, state)).toHaveLength(0);
    const project = {
      ...answer(),
      question: 'Describe the Store project',
      memory: createMemory('Describe the Store project', state, app, 'project', 'Store')
    };
    expect(findAnswers(project.question, { ...app, identity: 'other' }, { project }, state)).toHaveLength(1);
    expect(findAnswers('Describe the Other project', app, { project }, state)).toHaveLength(0);
  });
});

describe('answers', () => {
  it('scopes exact approved questions to an application path', () => {
    expect(answerKey('Why us?', 'https://jobs.example/a#step2')).toBe(
      answerKey('Why us?', 'https://jobs.example/a')
    );
    expect(answerKey('Why us?', 'https://jobs.example/a')).not.toBe(
      answerKey('Why us?', 'https://jobs.example/b')
    );
    expect(answerKey('Why us?', 'https://jobs.example/a')).not.toBe(
      answerKey('Why you?', 'https://jobs.example/a')
    );
  });
  it('keeps different job queries separate', () => {
    expect(answerKey('Why us?', 'https://jobs.example/apply?job=1')).not.toBe(
      answerKey('Why us?', 'https://jobs.example/apply?job=2')
    );
  });
});

describe('retrieval', () => {
  it('ranks related project evidence and separates unreviewed documents', () => {
    const s = emptyState();
    s.knowledge!.projects = [
      { name: 'Store', description: 'replication fault tolerance' },
      { name: 'Design', description: 'CSS colors' }
    ];
    s.documents = [
      {
        id: 'doc',
        name: 'resume',
        hash: 'x',
        text: 'distributed systems',
        links: [],
        warnings: [],
        pages: 1,
        importedAt: ''
      }
    ];
    const result = prepareAnswerContext('distributed systems', s);
    expect(result.knowledge[0].id).toBe('projects.0');
    expect(result.needsReview[0].id).toBe('document.doc');
    expect(retrieve('CSS', knowledgeEntries(s))[0].id).toBe('projects.1');
  });
  it('rejects cross-company, changed-source, expired and different-meaning answers', () => {
    const entry = { id: 'notes', text: 'Available June', source: 'notes', approved: true };
    const a = {
      question: 'When can you start?',
      value: 'June',
      scope: 'company' as const,
      context: 'Acme',
      approvedAt: '2026-01-01',
      sources: { notes: entry.text }
    };
    expect(reusableAnswers(a.question, 'company', 'Other', [a], [entry])).toHaveLength(0);
    expect(reusableAnswers(a.question, 'company', 'Acme', [a], [entry])).toHaveLength(1);
    expect(reusableAnswers(a.question, 'company', 'Acme', [a], [{ ...entry, text: 'July' }])).toHaveLength(0);
    expect(reusableAnswers('When did you start?', 'company', 'Acme', [a], [entry])).toHaveLength(0);
    expect(
      reusableAnswers(a.question, 'company', 'Acme', [{ ...a, expiresAt: '2000-01-01' }], [entry])
    ).toHaveLength(0);
  });
});
