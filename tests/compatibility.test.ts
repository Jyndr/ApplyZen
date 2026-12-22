import { describe, expect, it } from 'vitest';
import { classifyField, summarizeScan, type RawFieldDescriptor } from '../src/fields';
import { blankKnowledge } from '../src/knowledge';
import { buildFillPlan } from '../src/match';
import { detectPortal, extractJobContext } from '../src/portals';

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

describe('Phase C portal detection, new canonicals & multi-signal gating', () => {
  it('ignores CAPTCHA text prompts and Turnstile fields while mapping new portal aliases', () => {
    expect(classifyField({ ...base, label: 'CAPTCHA', placeholder: 'Type below image text' }).status).toBe('ignored');
    expect(classifyField({ ...base, type: 'text', name: 'cf-turnstile-response', label: '' }).status).toBe('ignored');

    expect(classifyField({ ...base, label: 'Salutation', type: 'select', widgetAdapter: 'zoho-dropdown' }).canonical).toBe('salutation');
    expect(classifyField({ ...base, label: 'Photo', type: 'file' }).canonical).toBe('photo');
    expect(classifyField({ ...base, label: 'Position Applied For', type: 'select' }).canonical).toBe('positionApplied');
    expect(classifyField({ ...base, label: 'Zip/Postal Code' }).canonical).toBe('postalCode');
    expect(classifyField({ ...base, label: 'Mobile' }).canonical).toBe('phone');
    expect(classifyField({ ...base, label: 'Address' }).canonical).toBe('street');
    expect(classifyField({ ...base, label: 'Experience summary', tag: 'textarea', type: 'textarea' }).canonical).toBe('experienceSummary');
  });

  it('activates on Cognivance-like and Google-Forms-like job forms without dropping contact-us negatives', () => {
    const webflowStep1 = [
      classifyField({ ...base, label: 'Position Applied For', type: 'select' }),
      classifyField({ ...base, label: 'First Name' }),
      classifyField({ ...base, label: 'Last Name' }),
      classifyField({ ...base, label: 'Email Address', type: 'email' }),
      classifyField({ ...base, label: 'Phone Number' }),
      classifyField({ ...base, label: 'Address' })
    ];
    expect(
      summarizeScan(webflowStep1, 1, { portalId: 'webflow-custom', formHint: 'wf-form-Job-Application Join Us' }).isApplicationForm
    ).toBe(true);

    const gformNoFile = [
      classifyField({ ...base, formIndex: -1, label: 'Full name' }),
      classifyField({ ...base, formIndex: -1, label: 'Email', type: 'email' }),
      classifyField({ ...base, formIndex: -1, label: 'Work mode', type: 'radio', widgetAdapter: 'aria-radiogroup', options: ['Remote', 'Hybrid'] }),
      classifyField({ ...base, formIndex: -1, label: 'Why do you want to join?', tag: 'textarea', type: 'textarea' })
    ];
    expect(
      summarizeScan(gformNoFile, 0, { portalId: 'google-forms', formHint: 'Backend Intern Application' }).isApplicationForm
    ).toBe(true);

    const gformNonJobRsvp = [
      classifyField({ ...base, formIndex: -1, label: 'Full name' }),
      classifyField({ ...base, formIndex: -1, label: 'Email', type: 'email' }),
      classifyField({ ...base, formIndex: -1, label: 'Dietary restriction', type: 'radio', widgetAdapter: 'aria-radiogroup', options: ['Veg', 'Non-Veg'] })
    ];
    expect(
      summarizeScan(gformNonJobRsvp, 0, { portalId: 'google-forms', formHint: 'Team Dinner RSVP' }).isApplicationForm
    ).toBe(false);

    const contactForm = ['Name', 'Email', 'Company', 'Message'].map(label => classifyField({ ...base, label }));
    expect(summarizeScan(contactForm, 1).isApplicationForm).toBe(false);
  });

  it('never uploads resume PDF into photo fields and only fills positionApplied when jobTitle matches an option', () => {
    const k = blankKnowledge();
    k.location = { country: 'India', state: 'MP', city: 'Jabalpur', postalCode: '482001', street: '' };
    k.experience = [{ company: 'Acme', role: 'SWE Intern', responsibilities: 'Built REST APIs' }];

    const fields = [
      classifyField({ ...base, key: 'photo', label: 'Photo', type: 'file' }),
      classifyField({ ...base, key: 'addr', label: 'Address', type: 'text' }),
      classifyField({ ...base, key: 'pos', label: 'Position Applied For', type: 'select', tag: 'select', options: ['UX Designer', 'Backend Developer Intern'] }),
      classifyField({ ...base, key: 'jobTitleCur', label: 'Current Job Title', type: 'select', widgetAdapter: 'zoho-dropdown', options: [] }),
      classifyField({ ...base, key: 'expSum', label: 'Experience summary', type: 'textarea', tag: 'textarea' })
    ];
    const plan = buildFillPlan(fields, k, {
      resumeDocId: 'doc-1',
      resumeName: 'resume.pdf',
      jobTitle: 'Backend Developer Intern'
    });
    const byKey = (key: string) => plan.find(p => p.key === key);

    expect(byKey('photo')?.status).toBe('manual');
    expect(byKey('photo')?.isFile).toBeUndefined();
    expect(byKey('addr')?.status).toBe('ready');
    expect(byKey('addr')?.value).toContain('Jabalpur');
    expect(byKey('pos')?.status).toBe('ready');
    expect(byKey('pos')?.matchedOption).toBe('Backend Developer Intern');
    expect(byKey('jobTitleCur')?.status).toBe('manual');
    expect(byKey('jobTitleCur')?.value).toBe('SWE Intern');
    expect(byKey('expSum')?.status).toBe('ready');
    expect(byKey('expSum')?.value).toBe('Built REST APIs');
  });

  it('recognizes all major portal hostnames safely without raw DOM rendering', () => {
    const fakeDoc = {
      title: 'Example Corp - Backend Intern',
      querySelector: () => null,
      querySelectorAll: () => [],
      location: { href: 'https://sparkplus.zohorecruit.in/jobs/Careers/12345/Backend-Intern' }
    } as unknown as Document;

    expect(detectPortal(fakeDoc).id).toBe('zoho-recruit');
    expect(detectPortal(fakeDoc, 'https://docs.google.com/forms/d/e/1FAIpQL/viewform').id).toBe('google-forms');
    expect(detectPortal(fakeDoc, 'https://boards.greenhouse.io/company/jobs/1').id).toBe('greenhouse');
    expect(detectPortal(fakeDoc, 'https://jobs.lever.co/company/abc').id).toBe('lever');
    expect(detectPortal(fakeDoc, 'https://jobs.ashbyhq.com/company/xyz').id).toBe('ashby');
    expect(detectPortal(fakeDoc, 'https://company.myworkdayjobs.com/en-US/Careers').id).toBe('workday');
    expect(detectPortal(fakeDoc, 'https://internshala.com/application/form/1').id).toBe('internshala');
    expect(detectPortal(fakeDoc, 'https://wellfound.com/jobs/123').id).toBe('wellfound');

    const ctx = extractJobContext(fakeDoc, false, 'https://sparkplus.zohorecruit.in/jobs/Careers/12345/Backend-Intern');
    expect(ctx.jobId).toBe('12345');
    expect(ctx.portal).toBe('zoho-recruit');
  });
});
