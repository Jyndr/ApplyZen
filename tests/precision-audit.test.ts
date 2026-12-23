import { describe, it, expect } from 'vitest';
import { classifyField, type RawFieldDescriptor } from '../src/fields';
import { buildFillPlan } from '../src/match';
import { blankKnowledge } from '../src/knowledge';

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
  for (const path of ['name', 'email', 'phone', 'location', 'links.0', 'links.1', 'links.2', 'education', 'skills', 'preferences']) {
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
      { desc: { label: 'GitHub profile URL', type: 'url' }, expectAutofill: true, expectedCanonical: 'github', note: 'personal github profile' },
      { desc: { label: 'GitHub repository link for your solution', type: 'url' }, expectAutofill: false, forbiddenCanonical: ['github', 'portfolio'], note: 'project repo URL' },
      { desc: { label: 'Deployed app URL for this task', type: 'url' }, expectAutofill: false, forbiddenCanonical: ['portfolio', 'github'], note: 'deployed task URL' },
      { desc: { label: 'Live demo link of your submission', type: 'url' }, expectAutofill: false, forbiddenCanonical: ['portfolio'], note: 'submission demo link' },
      { desc: { label: 'Code sample URL', type: 'url' }, expectAutofill: false, forbiddenCanonical: ['github', 'portfolio'], note: 'code sample URL' },
      // University identity vs academic/cohort rankings
      { desc: { label: 'University name' }, expectAutofill: true, expectedCanonical: 'institution', note: 'institution identity' },
      { desc: { label: 'What tier or ranking is your university?' }, expectAutofill: false, forbiddenCanonical: ['institution', 'gpa'], note: 'university ranking' },
      { desc: { label: 'Academic percentile in your graduating cohort' }, expectAutofill: false, forbiddenCanonical: ['institution', 'gpa'], note: 'cohort percentile' },
      { desc: { label: 'Class standing / rank at college' }, expectAutofill: false, forbiddenCanonical: ['institution', 'gpa'], note: 'class standing' },
      // File upload vs resume/CV URL text field
      { desc: { label: 'Upload Resume', type: 'file' }, expectAutofill: true, expectedCanonical: 'resume', note: 'native file upload supports automatic attachment when resume file exists' },
      { desc: { label: 'Link to your resume (Google Drive or Dropbox)', type: 'url' }, expectAutofill: false, forbiddenCanonical: ['resume', 'portfolio'], note: 'resume URL text input' },
      { desc: { label: 'Portfolio URL', type: 'url' }, expectAutofill: true, expectedCanonical: 'portfolio', note: 'personal portfolio URL' },
      // Skills vs proficiency/years/constrained selection
      { desc: { label: 'Technical skills', tag: 'textarea', type: 'textarea' }, expectAutofill: true, expectedCanonical: 'skills', note: 'open skills field' },
      { desc: { label: 'How many years of experience do you have with React?' }, expectAutofill: false, forbiddenCanonical: ['skills'], note: 'years with skill' },
      { desc: { label: 'Rate your proficiency in Python (1-5)' }, expectAutofill: false, forbiddenCanonical: ['skills'], note: 'proficiency rating' },
      { desc: { label: 'Skills', instructions: 'Choose your top 3 skills', multiple: true }, expectAutofill: false, note: 'constrained skill selection' },
      { desc: { label: 'Select at most two core technologies', multiple: true }, expectAutofill: false, note: 'at most two constraint' },
      // Graduation year vs availability/experience
      { desc: { label: 'Expected graduation year', type: 'number' }, expectAutofill: true, expectedCanonical: 'graduationYear', note: 'graduation year' },
      { desc: { label: 'Years of experience after graduation' }, expectAutofill: false, forbiddenCanonical: ['graduationYear'], note: 'experience after graduation' },
      { desc: { label: 'When are you available to start after graduation?' }, expectAutofill: false, forbiddenCanonical: ['graduationYear'], note: 'availability after graduation' },
      // Subjective / research / candidate-specific prompts
      { desc: { label: 'What is your primary research interest?', tag: 'textarea', type: 'textarea' }, expectAutofill: false, note: 'research prompt' },
      { desc: { label: 'Describe your biggest challenge and how you solved it', tag: 'textarea', type: 'textarea' }, expectAutofill: false, note: 'subjective challenge' },
      { desc: { label: 'What are your greatest strengths and weaknesses?', tag: 'textarea', type: 'textarea' }, expectAutofill: false, note: 'strengths/weaknesses' },
      { desc: { label: 'Why are you a good fit for this role?', tag: 'textarea', type: 'textarea' }, expectAutofill: false, note: 'fit essay' },
      // Address & work-mode precision
      { desc: { label: 'Street address' }, expectAutofill: false, note: 'blank street must not fall back to city/country' },
      { desc: { label: 'Preferred work mode' }, expectAutofill: false, note: 'free-text work mode must not leak city' },
      // Unseen wording that should safely abstain
      { desc: { label: 'Internal badge allocation token' }, expectAutofill: false, note: 'unknown unfamiliar field' },
      { desc: { label: 'First name', autocomplete: 'given-name' }, expectAutofill: true, expectedCanonical: 'firstName', note: 'explicit given-name' },
      { desc: { label: 'Email address', type: 'email', autocomplete: 'email' }, expectAutofill: true, expectedCanonical: 'email', note: 'explicit email' }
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
      expect(Boolean(plan?.autoFillEligible), `${c.note} (decision=${plan?.decision}, reason=${plan?.decisionReason})`).toBe(c.expectAutofill);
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
      [{ ...maxField, key: 's_min', options: [...knowledge.skills, 'Go', 'Rust', 'K8s'], limits: { minSelect: 8 } }],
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
    expect(plan.evidence?.some(e => e.includes('profile:links.1'))).toBe(true);
  });
});
