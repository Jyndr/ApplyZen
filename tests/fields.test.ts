import { describe, it, expect } from 'vitest';
import { classifyField, evaluateFieldAccuracy, summarizeScan, type RawFieldDescriptor } from '../src/fields';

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

describe('Phase 2 deterministic field understanding', () => {
  it('recognizes standard autocomplete attributes with high confidence', () => {
    const res = classifyField({ ...base, label: 'Applicant', autocomplete: 'name' });
    expect(res.status).toBe('recognized');
    expect(res.canonical).toBe('fullName');
    expect(res.confidence).toBe('high');
    expect(res.reason).toContain('autocomplete="name"');
  });

  it('recognizes common application field aliases and file uploads', () => {
    const cases: Array<[Partial<RawFieldDescriptor>, string]> = [
      [{ label: 'E-mail', type: 'email' }, 'email'],
      [{ label: 'Phone number', type: 'tel' }, 'phone'],
      [{ label: 'LinkedIn Profile URL', type: 'url' }, 'linkedin'],
      [{ label: 'GitHub', type: 'url' }, 'github'],
      [{ label: 'Portfolio Website', type: 'url' }, 'portfolio'],
      [{ label: 'LeetCode profile', type: 'url' }, 'codingProfile'],
      [{ label: 'Upload Resume', type: 'file' }, 'resume'],
      [{ label: 'Cover Letter', type: 'file' }, 'coverLetter'],
      [{ label: 'Willing to relocate', type: 'checkbox' }, 'relocation'],
      [{ label: 'Require visa sponsorship?', type: 'radio' }, 'workAuthorization'],
      [{ label: 'Expected CTC', type: 'text' }, 'expectedCompensation'],
      [{ label: 'Notice period', type: 'select' }, 'noticePeriod'],
      [{ label: 'Graduation Year', type: 'number' }, 'graduationYear'],
      [{ label: 'Your clg name' }, 'institution'],
      [{ label: 'CGPA', type: 'text' }, 'gpa'],
      [{ label: 'Tell us more', tag: 'textarea', type: 'textarea' }, 'openQuestion']
    ];
    for (const [override, canonical] of cases) {
      const r = classifyField({ ...base, ...override });
      expect(r.status).toBe('recognized');
      expect(r.canonical).toBe(canonical);
    }
  });

  it('marks ambiguous and unlabeled inputs as ambiguous instead of guessing', () => {
    expect(classifyField({ ...base, label: 'Ambiguous: code' }).status).toBe('ambiguous');
    expect(classifyField({ ...base, label: 'code' }).status).toBe('ambiguous');
    expect(classifyField({ ...base, label: 'Dynamic question' }).status).toBe('ambiguous');
    expect(classifyField({ ...base, label: '', labelSource: 'none' }).status).toBe('ambiguous');
  });

  it('marks custom ARIA widgets as unsupported', () => {
    const r = classifyField({ ...base, tag: 'div', type: 'div', role: 'combobox', label: 'Custom selector', isCustomWidget: true });
    expect(r.status).toBe('unsupported');
    expect(r.reason).toContain('combobox');
  });

  it('ignores password, OTP, hidden, submit and CAPTCHA fields', () => {
    expect(classifyField({ ...base, type: 'password', label: 'Account password' }).status).toBe('ignored');
    expect(classifyField({ ...base, autocomplete: 'one-time-code', label: 'Verification' }).status).toBe('ignored');
    expect(classifyField({ ...base, label: 'Verify you are human (CAPTCHA)' }).status).toBe('ignored');
    expect(classifyField({ ...base, type: 'hidden', name: 'csrf' }).status).toBe('ignored');
    expect(classifyField({ ...base, type: 'submit', label: 'Submit' }).status).toBe('ignored');
  });

  it('summarizes scan counts and measures accuracy cleanly', () => {
    const fields = [
      classifyField({ ...base, label: 'Full name', autocomplete: 'name' }),
      classifyField({ ...base, label: 'E-mail', type: 'email', existingValue: true }),
      classifyField({ ...base, label: 'Ambiguous: code' }),
      classifyField({ ...base, tag: 'div', type: 'div', role: 'combobox', label: 'Custom', isCustomWidget: true }),
      classifyField({ ...base, type: 'password', label: 'Password' })
    ];
    const summary = summarizeScan(fields, 1);
    expect(summary).toEqual({
      total: 5,
      active: 4,
      recognized: 2,
      ambiguous: 1,
      unsupported: 1,
      ignored: 1,
      withExistingValue: 1,
      isApplicationForm: false
    });
    const report = evaluateFieldAccuracy(fields, {
      'Full name': { status: 'recognized', canonical: 'fullName' },
      'E-mail': { status: 'recognized', canonical: 'email' },
      'Ambiguous: code': { status: 'ambiguous' },
      Custom: { status: 'unsupported' }
    });
    expect(report.accuracy).toBe(1);
    expect(report.mismatches).toEqual([]);
  });

  it('does not flag login forms as job application forms', () => {
    const login = [
      classifyField({ ...base, label: 'Email', type: 'email' }),
      classifyField({ ...base, label: 'Password', type: 'password' }),
      classifyField({ ...base, label: 'Remember me', type: 'checkbox' })
    ];
    expect(summarizeScan(login, 1).isApplicationForm).toBe(false);
  });

  it('still detects a job form even when a separate login modal exists on the page', () => {
    const mixed = [
      classifyField({ ...base, formIndex: 0, label: 'Email', type: 'email' }),
      classifyField({ ...base, formIndex: 0, label: 'Password', type: 'password' }),
      classifyField({ ...base, formIndex: 1, label: 'Full name', autocomplete: 'name' }),
      classifyField({ ...base, formIndex: 1, label: 'LinkedIn', type: 'url' }),
      classifyField({ ...base, formIndex: 1, label: 'Resume', type: 'file' })
    ];
    expect(summarizeScan(mixed, 2).isApplicationForm).toBe(true);
  });
});

it('separates narrative, other-person and preference intent from factual keywords',()=>{
 for(const label of ['First name of reference','Preferred work mode'])
  expect(classifyField({...base,label,autocomplete:'given-name'}).status).toBe('ambiguous');
 expect(classifyField({...base,label:'Describe your experience with GitHub'}).canonical).toBe('openQuestion');
 expect(summarizeScan(['Name','Email','Message'].map(label=>classifyField({...base,label})),1).isApplicationForm).toBe(false);
});

it('abstains for third-party, conditional and distinct compensation facts even with autocomplete hints', () => {
  for (const label of ['Manager email', 'Supervisors email', 'Current compensation', 'Compensation currently earned', 'Not willing to relocate', 'Willing to relocate if travel is paid', 'Years of GitHub experience']) {
    const field = classifyField({key:'regression',tag:'input',type:'text',label,labelSource:'label-for',name:'',id:'',autocomplete:'email',placeholder:'',required:false,existingValue:false,isCustomWidget:false,formIndex:0});
    expect(field.status, label).toBe('ambiguous');
    expect(field.canonical, label).toBeUndefined();
  }
});
