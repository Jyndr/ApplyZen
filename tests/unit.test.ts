import { originPattern, requestAccess } from '../src/features/permissions/browser-access';
import { scopedKnowledge, evidenceForSource } from '../src/features/resume/scoped-knowledge';
import { compatibleResumes, incompatibility } from '../src/features/resume/resume-selection';
import { classifyNavOrSubmitLabel } from '../src/content/application-actions';
import { describe, expect, it, vi } from 'vitest';
import {
  emptyState,
  profileSchema,
  projectPrompt,
  reportSchema,
  safeLink,
  suggestions
} from '../src/features/profile/candidate-model';
import { layoutText } from '../src/extraction/resume/pdf-layout';
import { blankKnowledge, mergeKnowledge, reviewed } from '../src/features/profile/candidate-knowledge';
import { canonicalSkill, extractSkills, skillSuggestions, unique } from '../src/features/profile/skill-catalog';
import { normalize, recognize } from '../src/extraction/resume/resume-parser';
import { classifyField, summarizeScan, type RawFieldDescriptor } from '../src/core/questions/field-classifier';
import { evaluateFieldAccuracy } from './benchmark/field-accuracy';
import { extractJobContext } from '../src/extraction/questions/job-context';
import { buildFillPlan } from '../src/core/answers/answer-resolver';
import { type ApplicationAction } from '../src/core/questions/question-model';
import { pickPrimaryAndBackActions } from '../src/content/application-actions';
import { data, materializeQuestion } from './curated/materialize';

describe('model', () => {
  describe('candidate boundaries', () => {
    it('suggests only an unambiguous email', () => {
      expect(suggestions('a@b.com')).toEqual({ email: 'a@b.com' });
      expect(suggestions('a@b.com c@d.com')).toEqual({});
      expect(suggestions('Nothing known')).toEqual({});
    });
    it('rejects executable links', () => {
      expect(safeLink('javascript:alert(1)')).toBeNull();
      expect(safeLink('https://example.com')).toBeTruthy();
    });
    it('rejects incomplete and malformed reports', () => {
      expect(reportSchema.safeParse({ title: 'Project' }).success).toBe(false);
      expect(reportSchema.safeParse('no').success).toBe(false);
    });
    it('accepts a complete report and rejects unexpected claims fields', () => {
      const report = {
        title: 'Demo',
        repository: 'https://github.com/a/b',
        overview: 'Demo',
        functionality: [],
        technologies: [],
        architecture: 'Unknown',
        implementation: 'Unknown',
        decisions: [],
        challenges: [],
        security: 'Unknown',
        performance: 'Unknown',
        testing: 'Unknown',
        limitations: [],
        personalContributions: [],
        sources: [{ path: 'README.md', claim: 'Demo' }]
      };
      expect(reportSchema.safeParse(report).success).toBe(true);
      expect(reportSchema.safeParse({ ...report, inventedMetrics: 10 }).success).toBe(false);
    });
    it('creates independent empty profiles', () => {
      const a = emptyState();
      a.profile.name = 'A';
      expect(emptyState().profile.name).toBe('');
      expect(profileSchema.safeParse(a.profile).success).toBe(true);
    });
    it('requires secure repository links for prompts', () => {
      expect(() => projectPrompt('javascript:bad', '')).toThrow();
      expect(projectPrompt('https://github.com/user/repo', 'Me')).toContain('never infer authorship');
    });
  });
});

describe('recognize', () => {
  it('matches skills and aliases without substring duplicates', () => {
    expect(skillSuggestions('Rea')).toEqual(expect.arrayContaining(['React', 'React Native']));
    expect(skillSuggestions('Mon')).toContain('MongoDB');
    expect(skillSuggestions('Py')).toEqual(expect.arrayContaining(['Python', 'PyTorch']));
    expect(unique(['React', 'react'])).toHaveLength(1);
    expect(canonicalSkill('reactjs')).toBe('React');
    expect(extractSkills('JavaScript React.js Python')).not.toContain('Java');
    expect(canonicalSkill('My Custom Tool')).toBe('My Custom Tool');
  });
  it('normalizes known headings without altering names or genuine words', () => {
    expect(normalize('T ECHNICAL S KILLS\nMary Ann\nRe act')).toBe('Technical Skills\nMary Ann\nRe act');
  });
  it('keeps matching facts usable across resumes and hides unrelated or pending sources', () => {
    const original = reviewed(recognize('Ada Lovelace\nada@example.test\nSKILLS\nReact, Python', [], 'a').knowledge, 'a');
    const second = recognize('Ada Lovelace\nada@example.test\nSKILLS\nVue, Python', [], 'b').knowledge;
    const merged = mergeKnowledge(original, second).knowledge;
    expect(merged.skills.filter(s => s === 'Python')).toHaveLength(1);
    expect(scopedKnowledge(merged, 'a').skills).not.toContain('Vue');
    const scoped = scopedKnowledge(merged, 'b');
    expect(scoped.skills).not.toContain('React');
    expect(scoped.skills).toContain('Python');
    expect(scoped.name).toBe('Ada Lovelace');
    expect(scoped.email).toBe('ada@example.test');
    expect(evidenceForSource(merged.provenance.email, 'b')).toMatchObject({
      sourceId: 'b', origin: 'user-reviewed', excerpt: 'ada@example.test'
    });
    expect(scopedKnowledge(merged, 'c').email).toBe('');
    expect(compatibleResumes([{ name: 'pending.pdf', pendingReview: true } as any], {})).toEqual([]);
  });

  it('recognizes structured multi-entry synthetic resume and measures fields', () => {
    const raw = `Alex Morgan\nalex@example.test | +91 9876543210\nLocation: Jabalpur, Madhya Pradesh, India\nT ECHNICAL S KILLS\nPython, React.js, MongoDB\nEDUCATION\nExample University\nBachelor in Computer Science\n2020 - 2024\nCGPA: 8.5\n\nSecond College\nMaster in Computing\n2024 - 2026\nPROJECTS\nTask App | React\nBuilt a task dashboard using React and MongoDB.\nhttps://github.com/example/task\n\nData Tool | Python\nProcesses CSV files using Python.\nEXPERIENCE\nDeveloper at Example Company\nInternship\nBuilt internal tools.\nACHIEVEMENTS\nHackathon finalist\nAwarded second place.`;
    const start = performance.now();
    const { knowledge: k } = recognize(raw, ['https://linkedin.com/in/example']);
    const checks = [
      k.name === 'Alex Morgan',
      k.email === 'alex@example.test',
      k.phone === '+91 9876543210',
      k.location.city === 'Jabalpur',
      k.skills.includes('React'),
      k.education.length === 2,
      k.education[0].graduationYear === '2024',
      k.projects.length === 2,
      k.projects[0].repository === 'https://github.com/example/task',
      k.experience[0].company === 'Example Company',
      k.achievements.length === 1,
      k.links.some((l) => l.type === 'LinkedIn')
    ];
    console.log(
      JSON.stringify({
        fixture: 'synthetic-multi-entry',
        correct: checks.filter(Boolean).length,
        incorrect: checks.filter((v) => !v).length,
        expected: checks.length,
        latencyMs: performance.now() - start
      })
    );
    expect(checks.every(Boolean)).toBe(true);
    expect(k.projects[0].personalContributions).toBe('');
  });
  it('preserves saved conflicts and requires explicit provenance approval', () => {
    const saved = blankKnowledge();
    saved.name = 'Saved';
    const extracted = recognize('New Person\nnew@example.test').knowledge;
    const merged = mergeKnowledge(saved, extracted);
    expect(merged.knowledge.name).toBe('Saved');
    expect(merged.conflicts).toContain('name');
    expect(merged.knowledge.provenance.email.origin).toBe('resume-extracted');
    expect(reviewed(merged.knowledge, 'source').provenance.email.origin).toBe('user-reviewed');
  });
  it('does not guess ambiguous email or contributions', () => {
    expect(recognize('a@example.test b@example.test').knowledge.email).toBe('');
    expect(recognize('').knowledge.education).toEqual([]);
  });
  it('orders two-column geometry without interleaving', () => {
    const items = [];
    for (let i = 0; i < 4; i++) {
      items.push({
        str: 'Left' + i,
        transform: [1, 0, 0, 1, 30, 700 - i * 20],
        width: 70,
        height: 12,
        hasEOL: true
      });
      items.push({
        str: 'Right' + i,
        transform: [1, 0, 0, 1, 340, 700 - i * 20],
        width: 70,
        height: 12,
        hasEOL: true
      });
    }
    const result = layoutText(items, 600);
    expect(result.twoColumns).toBe(true);
    expect(result.text.indexOf('Left3')).toBeLessThan(result.text.indexOf('Right0'));
  });
  it('recognizes alternate headings and exact dates without manufacturing partial dates', () => {
    const k = recognize(
      'Sam Lee\nsam@example.test\nPROFESSIONAL EXPERIENCE\nEngineer at Sample Labs\n2023-01-01 - 2024-06-30\nBuilt tooling.\nCERTIFICATIONS\nCloud fundamentals\nACADEMIC QUALIFICATIONS\nSample Institute\nB.Tech Computer Science\n2022'
    ).knowledge;
    expect(k.experience[0].startDate).toBe('2023-01-01');
    expect(k.experience[0].endDate).toBe('2024-06-30');
    expect(k.achievements[0].type).toBe('Certification');
    expect(k.education[0].graduationYear).toBe('2022');
  });
  it('retains wrapped project descriptions and never joins arbitrary word fragments', () => {
    const k = recognize(
      'PROJECTS\nCatalog | Python\nA tool to process\nlarge data files.\nTECHNICAL SKILLS\nPyTorch'
    ).knowledge;
    expect(k.projects[0].description).toContain('large data files.');
    expect(k.skills).toContain('PyTorch');
  });
  it('does not infer C from C++ or C#', () => {
    expect(extractSkills('C++ C#')).toEqual(['C++', 'C#']);
    expect(extractSkills('C, C++, C#')).toEqual(['C', 'C++', 'C#']);
  });
  it('separates education fields, keeps explicit unknown skills and separates achievement bullets', () => {
    const k = recognize(
      'Alex Example\nEDUCATION\nExample University, Jabalpur\nB.Tech in Computer Science | 2020 - 2024\nSKILLS\nLanguages: C++, Zig, Elixir\nTools: Bun, Drizzle ORM\nAWARDS AND ACHIEVEMENTS\n• Winner of Example Hackathon\n• Finalist in Example Contest\nPROJECTS\nDemo | Zig\nGitHub https://github.com/example/demo\nLive demo https://demo.example.test'
    ).knowledge;
    expect(k.education[0].institution).toBe('Example University');
    expect(k.education[0].degree).toBe('B.Tech');
    expect(k.education[0].specialization).toBe('Computer Science');
    expect(k.education[0].graduationYear).toBe('2024');
    expect(k.skills).toContain('Drizzle ORM');
    expect(k.skills).not.toContain('C');
    expect(k.projects[0].technologies).not.toContain('GitHub');
    expect(k.achievements).toHaveLength(2);
  });
  it('associates repeated PDF link labels by position and leaves ambiguous annotations unassigned', async () => {
    const { associateAnnotations } = await import('../src/extraction/resume/pdf-layout');
    const items = [700, 500].map((y) => ({
      str: 'GitHub',
      transform: [1, 0, 0, 1, 50, y],
      width: 50,
      height: 12,
      hasEOL: true
    }));
    const result = associateAnnotations(items, [
      { url: 'https://github.com/a/one', rect: [48, 697, 103, 713] },
      { url: 'https://github.com/a/two', rect: [48, 497, 103, 513] },
      { url: 'https://unknown.test', rect: [200, 200, 230, 230] }
    ]);
    expect(result.items[0].str).toContain('/one');
    expect(result.items[1].str).toContain('/two');
    expect(result.uncertain).toBe(1);
    expect(items[0].str).toBe('GitHub');
  });
  it('prevents compound achievement headings and bullets from leaking into skills', () => {
    const raw = `Alex Example\nalex@example.test\nTECHNICAL SKILLS\nCore CS: Data Structures & Algorithms, DBMS\nLanguages: C++, TypeScript\nPROBLEM SOLVING & ACHIEVEMENTS\n– Regionalist – Example Contest 2026\nrepresenting Example Institute.\n– LeetCode Knight (Max Rating: 1900+)\nCodeforces Pupil (Max Rating: 1300+).\n– Winner – Sample Hackathon 2025`;
    const { knowledge: k } = recognize(raw, []);
    expect(k.skills).toEqual(
      expect.arrayContaining(['Data Structures & Algorithms', 'DBMS', 'C++', 'TypeScript'])
    );
    expect(
      k.skills.some((s) =>
        /Core CS:|PROBLEM SOLVING|Regionalist|representing|LeetCode|Codeforces|Winner|Hackathon/i.test(s)
      )
    ).toBe(false);
    expect(k.achievements).toHaveLength(3);
    expect(k.achievements[0].title).toBe('Regionalist – Example Contest 2026');
  });
  it('never glues adjacent date text onto PDF annotation URLs and classifies links', async () => {
    const { associateAnnotations } = await import('../src/extraction/resume/pdf-layout');
    const { classifyLink } = await import('../src/extraction/resume/resume-parser');
    const items = [
      { str: 'Live', transform: [1, 0, 0, 1, 40, 700], width: 25, height: 12, hasEOL: false },
      { str: 'Nov 2025', transform: [1, 0, 0, 1, 65, 700], width: 50, height: 12, hasEOL: true }
    ];
    const associated = associateAnnotations(items, [
      { url: 'https://sample-app.vercel.app/', rect: [39, 697, 66, 713] }
    ]);
    const ordered = layoutText(associated.items, 600);
    expect(ordered.text).toContain('https://sample-app.vercel.app/ Nov 2025');
    expect(ordered.text).not.toContain('vercel.app/Nov');
    const { knowledge: k } = recognize(ordered.text, [
      'https://sample-app.vercel.app/',
      'https://sample-app.vercel.app',
      'https://codolio.com/profile/demo',
      'https://certificate.example.test/c/123'
    ]);
    expect(k.links.map((l) => l.url)).toEqual([
      'https://sample-app.vercel.app/',
      'https://codolio.com/profile/demo',
      'https://certificate.example.test/c/123'
    ]);
    expect(classifyLink('https://sample-app.vercel.app/')).toBe('Live demo');
    expect(classifyLink('https://codolio.com/profile/demo')).toBe('Coding profile');
    expect(classifyLink('https://certificate.example.test/c/123')).toBe('Certificate');
  });
  it('never classifies competitive programming as certifications or attaches mismatched certificate links', () => {
    const raw = `Alex Example\nACHIEVEMENTS & CERTIFICATIONS\n– LeetCode Knight (Max Rating: 1900+)\nCodeforces Pupil (Max Rating: 1300+).\nhttps://certificate.example.test/c/hackathon-123\n– Winner – Sample Hackathon 2025\nhttps://certificate.example.test/c/hackathon-123\n– AWS Certified Cloud Practitioner https://certificate.example.test/c/aws-456`;
    const {
      knowledge: k,
      warnings,
      engine
    } = recognize(raw, [
      'https://certificate.example.test/c/hackathon-123',
      'https://certificate.example.test/c/aws-456'
    ]);
    expect(engine).toBe('deterministic');
    expect(k.achievements).toHaveLength(3);
    expect(k.achievements[0].type).toBe('Competitive Programming');
    expect(k.achievements[0].supportingLink).toBe('');
    expect(k.achievements[1].type).toBe('Hackathon');
    expect(k.achievements[1].supportingLink).toBe('');
    expect(k.achievements[2].type).toBe('Certification');
    expect(k.achievements[2].supportingLink).toBe('https://certificate.example.test/c/aws-456');
    expect(k.links.some((l) => l.url === 'https://certificate.example.test/c/hackathon-123')).toBe(true);
    expect(warnings.some((w) => /ambiguous link association/i.test(w))).toBe(true);
    expect(k.provenance['achievements.0'].origin).toBe('resume-extracted');
  });
});

describe('fields', () => {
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
      const r = classifyField({
        ...base,
        tag: 'div',
        type: 'div',
        role: 'combobox',
        label: 'Custom selector',
        isCustomWidget: true
      });
      expect(r.status).toBe('unsupported');
      expect(r.reason).toContain('combobox');
    });

    it('ignores password, OTP, hidden, submit and CAPTCHA fields', () => {
      expect(classifyField({ ...base, type: 'password', label: 'Account password' }).status).toBe('ignored');
      expect(classifyField({ ...base, autocomplete: 'one-time-code', label: 'Verification' }).status).toBe(
        'ignored'
      );
      expect(classifyField({ ...base, label: 'Verify you are human (CAPTCHA)' }).status).toBe('ignored');
      expect(classifyField({ ...base, type: 'hidden', name: 'csrf' }).status).toBe('ignored');
      expect(classifyField({ ...base, type: 'submit', label: 'Submit' }).status).toBe('ignored');
    });

    it('summarizes scan counts and measures accuracy cleanly', () => {
      const fields = [
        classifyField({ ...base, label: 'Full name', autocomplete: 'name' }),
        classifyField({ ...base, label: 'E-mail', type: 'email', existingValue: true }),
        classifyField({ ...base, label: 'Ambiguous: code' }),
        classifyField({
          ...base,
          tag: 'div',
          type: 'div',
          role: 'combobox',
          label: 'Custom',
          isCustomWidget: true
        }),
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

  it('separates narrative, other-person and preference intent from factual keywords', () => {
    for (const label of ['First name of reference', 'Preferred work mode'])
      expect(classifyField({ ...base, label, autocomplete: 'given-name' }).status).toBe('ambiguous');
    expect(classifyField({ ...base, label: 'Describe your experience with GitHub' }).canonical).toBe(
      'openQuestion'
    );
    expect(
      summarizeScan(
        ['Name', 'Email', 'Message'].map((label) => classifyField({ ...base, label })),
        1
      ).isApplicationForm
    ).toBe(false);
  });

  it('abstains for third-party, conditional and distinct compensation facts even with autocomplete hints', () => {
    for (const label of [
      'Manager email',
      'Supervisors email',
      'Current compensation',
      'Compensation currently earned',
      'Not willing to relocate',
      'Willing to relocate if travel is paid',
      'Years of GitHub experience'
    ]) {
      const field = classifyField({
        key: 'regression',
        tag: 'input',
        type: 'text',
        label,
        labelSource: 'label-for',
        name: '',
        id: '',
        autocomplete: 'email',
        placeholder: '',
        required: false,
        existingValue: false,
        isCustomWidget: false,
        formIndex: 0
      });
      expect(field.status, label).toBe('ambiguous');
      expect(field.canonical, label).toBeUndefined();
    }
  });
});

describe('compatibility', () => {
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
      expect(classifyField({ ...base, label: 'CAPTCHA', placeholder: 'Type below image text' }).status).toBe(
        'ignored'
      );
      expect(classifyField({ ...base, type: 'text', name: 'cf-turnstile-response', label: '' }).status).toBe(
        'ignored'
      );

      expect(
        classifyField({ ...base, label: 'Salutation', type: 'select', widgetAdapter: 'zoho-dropdown' }).canonical
      ).toBe('salutation');
      expect(classifyField({ ...base, label: 'Photo', type: 'file' }).canonical).toBe('photo');
      expect(classifyField({ ...base, label: 'Position Applied For', type: 'select' }).canonical).toBe(
        'positionApplied'
      );
      expect(classifyField({ ...base, label: 'Zip/Postal Code' }).canonical).toBe('postalCode');
      expect(classifyField({ ...base, label: 'Mobile' }).canonical).toBe('phone');
      expect(classifyField({ ...base, label: 'Address' }).canonical).toBe('street');
      expect(
        classifyField({ ...base, label: 'Experience summary', tag: 'textarea', type: 'textarea' }).canonical
      ).toBe('experienceSummary');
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
        summarizeScan(webflowStep1, 1, { formHint: 'wf-form-Job-Application Join Us' }).isApplicationForm
      ).toBe(true);

      const gformNoFile = [
        classifyField({ ...base, formIndex: -1, label: 'Full name' }),
        classifyField({ ...base, formIndex: -1, label: 'Email', type: 'email' }),
        classifyField({
          ...base,
          formIndex: -1,
          label: 'Work mode',
          type: 'radio',
          widgetAdapter: 'aria-radiogroup',
          options: ['Remote', 'Hybrid']
        }),
        classifyField({
          ...base,
          formIndex: -1,
          label: 'Why do you want to join?',
          tag: 'textarea',
          type: 'textarea'
        })
      ];
      expect(summarizeScan(gformNoFile, 0, { formHint: 'Backend Intern Application' }).isApplicationForm).toBe(
        true
      );

      const gformNonJobRsvp = [
        classifyField({ ...base, formIndex: -1, label: 'Full name' }),
        classifyField({ ...base, formIndex: -1, label: 'Email', type: 'email' }),
        classifyField({
          ...base,
          formIndex: -1,
          label: 'Dietary restriction',
          type: 'radio',
          widgetAdapter: 'aria-radiogroup',
          options: ['Veg', 'Non-Veg']
        })
      ];
      expect(summarizeScan(gformNonJobRsvp, 0, { formHint: 'Team Dinner RSVP' }).isApplicationForm).toBe(false);

      const contactForm = ['Name', 'Email', 'Company', 'Message'].map((label) =>
        classifyField({ ...base, label })
      );
      expect(summarizeScan(contactForm, 1).isApplicationForm).toBe(false);
    });

    it('never uploads resume PDF into photo fields and only fills positionApplied when jobTitle matches an option', () => {
      const k = blankKnowledge();
      k.location = { country: 'India', state: 'MP', city: 'Jabalpur', postalCode: '482001', street: '' };
      k.experience = [{ company: 'Acme', role: 'SWE Intern', responsibilities: 'Built REST APIs' }];

      const fields = [
        classifyField({ ...base, key: 'photo', label: 'Photo', type: 'file' }),
        classifyField({ ...base, key: 'addr', label: 'Address', type: 'text' }),
        classifyField({
          ...base,
          key: 'pos',
          label: 'Position Applied For',
          type: 'select',
          tag: 'select',
          options: ['UX Designer', 'Backend Developer Intern']
        }),
        classifyField({
          ...base,
          key: 'jobTitleCur',
          label: 'Current Job Title',
          type: 'select',
          widgetAdapter: 'zoho-dropdown',
          options: []
        }),
        classifyField({ ...base, key: 'expSum', label: 'Experience summary', type: 'textarea', tag: 'textarea' })
      ];
      const plan = buildFillPlan(fields, k, {
        resumeDocId: 'doc-1',
        resumeName: 'resume.pdf',
        jobTitle: 'Backend Developer Intern'
      });
      const byKey = (key: string) => plan.find((p) => p.key === key);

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

    it('derives job context from the document independently of the hosting platform', () => {
      const fakeDoc = {
        title: 'Example Corp - Backend Intern',
        querySelector: () => null,
        querySelectorAll: () => [],
        location: { href: 'https://sparkplus.zohorecruit.in/jobs/Careers/12345/Backend-Intern' }
      } as unknown as Document;

      const ctx = extractJobContext(
        fakeDoc,
        false,
        'https://sparkplus.zohorecruit.in/jobs/Careers/12345/Backend-Intern'
      );
      expect(ctx.jobId).toBe('12345');
      for (const url of [
        'https://docs.google.com/forms/d/e/1FAIpQL/viewform',
        'https://boards.greenhouse.io/company/jobs/1',
        'https://jobs.lever.co/company/abc',
        'https://jobs.ashbyhq.com/company/xyz',
        'https://company.myworkdayjobs.com/en-US/Careers',
        'https://internshala.com/application/form/1',
        'https://wellfound.com/jobs/123'
      ]) {
        const other = extractJobContext(fakeDoc, false, url);
        expect(other.jobTitle).toBe(ctx.jobTitle);
        expect(other.company).toBe(ctx.company);
        expect(other.pageKind).toBe('unknown');
      }
    });
  });
});

describe('app actions', () => {
  function makeAction(overrides: Partial<ApplicationAction>): ApplicationAction {
    return {
      id: overrides.id || 'doc:a',
      key: overrides.key || 'k1',
      label: overrides.label || 'Action',
      category: overrides.category || 'ambiguous',
      regionId: 'region-form-0',
      frameId: 0,
      documentId: 'doc',
      enabled: overrides.enabled ?? true,
      evidence: overrides.evidence || [],
      isFinalSubmission: overrides.category === 'submit',
      isNavigation: ['next', 'continue', 'review', 'back'].includes(overrides.category || '')
    };
  }

  describe('pickPrimaryAndBackActions', () => {
    it('prioritizes step progression (continue/next/review) over final submission', () => {
      const actions = [
        makeAction({ key: 'back', label: 'Previous', category: 'back' }),
        makeAction({ key: 'sub', label: 'Submit Application', category: 'submit' }),
        makeAction({ key: 'cont', label: 'Save and Continue', category: 'continue' })
      ];
      const picked = pickPrimaryAndBackActions(actions);
      expect(picked.back?.key).toBe('back');
      expect(picked.primary?.key).toBe('cont');
      expect(picked.primary?.isFinalSubmission).toBe(false);
    });

    it('prefers enabled action over disabled action in same category', () => {
      const actions = [
        makeAction({ key: 'n1', label: 'Next', category: 'next', enabled: false }),
        makeAction({ key: 'n2', label: 'Next Step', category: 'next', enabled: true })
      ];
      const picked = pickPrimaryAndBackActions(actions);
      expect(picked.primary?.key).toBe('n2');
    });

    it('never picks ambiguous or save-only actions as primary action', () => {
      const actions = [
        makeAction({ key: 'ok', label: 'OK', category: 'ambiguous' }),
        makeAction({ key: 'save', label: 'Save Draft', category: 'save' })
      ];
      const picked = pickPrimaryAndBackActions(actions);
      expect(picked.primary).toBeUndefined();
      expect(picked.back).toBeUndefined();
    });

    it('picks final submit when no forward step exists', () => {
      const actions = [
        makeAction({ key: 'back', label: 'Back', category: 'back' }),
        makeAction({ key: 'sub', label: 'Submit Application', category: 'submit' })
      ];
      const picked = pickPrimaryAndBackActions(actions);
      expect(picked.primary?.key).toBe('sub');
      expect(picked.primary?.isFinalSubmission).toBe(true);
      expect(picked.back?.key).toBe('back');
    });
  });
});

describe('curated regression', () => {
  it('does not substitute primary facts for alternate contacts or residence meanings', () => {
    for (const id of ['AP-025', 'AP-027', 'AP-028', 'AP-033', 'AP-034', 'AP-047', 'AP-050', 'AP-051', 'AP-057']) {
      const setup = materializeQuestion(id)!;
      const spec = data.cases.find((c) => c.id === id)!;
      const item = buildFillPlan([classifyField(setup.field)], setup.knowledge)[0];
      if (spec.expected_action === 'fill') {
        expect(item.autoFillEligible, id).toBe(true);
        expect(item.value, id).toBe(spec.expected_value);
      } else expect(item.autoFillEligible, id).not.toBe(true);
    }
  });
});

describe('Browser permission state', () => {
  it('requests a specific host only when absent and checks actual grants after every request', async () => {
    const site = 'https://example.test/*';
    const contains = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const request = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('chrome', { permissions: { contains, request } });
    try {
      expect(originPattern('https://example.test:4090/path?q=secret')).toBe(site);
      expect(originPattern('chrome://extensions')).toBeUndefined();
      expect(await requestAccess(site)).toBe(true);
      expect(request).not.toHaveBeenCalled();
      expect(await requestAccess(site)).toBe(false);
      expect(await requestAccess(site)).toBe(true);
      expect(request).toHaveBeenCalledTimes(2);
      expect(request).toHaveBeenCalledWith({ origins: [site] });
      await expect(requestAccess('https://*/*')).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('uses MIME and size limits for resume selection and ranks compatible resumes by relevance', () => {
    const resume = { name: 'Document.PDF', size: 5000, type: 'application/octet-stream' };
    expect(incompatibility(resume, { accept: 'application/pdf' })).toBeUndefined();
    expect(incompatibility(resume, { accept: '.txt' })).toContain('accepts');
    expect(incompatibility(resume, { instructions: 'Maximum file size 4 KB' })).toContain('size limit');
    const docx = {
      id: 'd1',
      name: 'Backend_Engineer.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 4000,
      hash: 'h1',
      text: 'Go PostgreSQL Kubernetes distributed systems',
      links: [],
      warnings: [],
      pages: 1, importedAt: '2026-01-01T00:00:00.000Z'
    };
    const pdfFrontend = {
      id: 'd2',
      name: 'Frontend_Designer.pdf',
      type: 'application/pdf',
      size: 4000,
      hash: 'h2',
      text: 'Figma CSS React UI prototyping',
      links: [],
      warnings: [],
      pages: 1, importedAt: '2026-01-02T00:00:00.000Z'
    };
    const pdfBackend = {
      id: 'd3',
      name: 'Systems_Backend.pdf',
      type: 'application/pdf',
      size: 4000,
      hash: 'h3',
      text: 'Rust PostgreSQL Kubernetes backend APIs',
      links: [],
      warnings: [],
      pages: 1, importedAt: '2026-01-01T12:00:00.000Z'
    };
    // Explicit accept permits DOCX even if instructional prose mentions PDF preference.
    expect(
      incompatibility(docx, { accept: '.docx,.pdf', instructions: 'PDF preferred' })
    ).toBeUndefined();
    expect(compatibleResumes([docx, pdfFrontend], { accept: '.docx' }).map((d) => d.id)).toEqual(['d1']);
    // Relevance picks backend PDF over newer frontend PDF for a backend role; ties stay newest-first.
    expect(
      compatibleResumes(
        [docx, pdfBackend, pdfFrontend],
        { accept: '.pdf,.docx' },
        { jobTitle: 'Backend Systems Engineer', jobDescription: 'Kubernetes and PostgreSQL APIs' }
      )[0].id
    ).toBe('d3');
  });
  it('classifies generalized step navigation and final submit action labels', () => {
    expect(classifyNavOrSubmitLabel('Save & Continue')).toBe('step');
    expect(classifyNavOrSubmitLabel('Review')).toBe('step');
    expect(classifyNavOrSubmitLabel('Next step 2 →')).toBe('step');
    expect(classifyNavOrSubmitLabel('Suivant')).toBe('step');
    expect(classifyNavOrSubmitLabel('Submit', { isSubmitType: true, hasForwardSibling: true })).toBe('step');
    expect(classifyNavOrSubmitLabel('Submit application')).toBe('final');
    expect(classifyNavOrSubmitLabel('Complete submission')).toBe('final');
    expect(classifyNavOrSubmitLabel('Download resume')).toBe('none');
  });
});
