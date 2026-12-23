import { test, expect } from '@playwright/test';
import http from 'node:http';
import { launchTestExtension } from './ext-helper';
import type { UniversalExtractionResult } from '../../src/universal-schema';

function verifiedProfile() {
  return {
    version: 1,
    onboardingStarted: true,
    documents: [],
    projects: [],
    knowledge: {
      name: 'Jordan Rivera',
      firstName: 'Jordan',
      lastName: 'Rivera',
      email: 'jordan.rivera@example.test',
      phone: '+1 555 010 9988',
      location: {
        country: 'United States',
        state: 'California',
        city: 'San Jose',
        postalCode: '95112',
        street: ''
      },
      links: [
        { type: 'LinkedIn', url: 'https://www.linkedin.com/in/jordan-rivera-test/' },
        { type: 'GitHub', url: 'https://github.com/jordanrivera' },
        { type: 'Portfolio', url: 'https://jordanrivera.example.test' }
      ],
      education: [
        {
          institution: 'State Polytechnic University',
          degree: 'B.S. Computer Science',
          specialization: 'Software Engineering',
          startYear: '2022',
          graduationYear: '2026',
          grade: '3.8',
          notes: ''
        }
      ],
      experience: [],
      skills: ['TypeScript', 'Python', 'React', 'PostgreSQL', 'Docker', 'AWS'],
      achievements: [],
      preferences: {
        workMode: ['Remote'],
        relocation: 'Yes',
        workAuthorization: 'Authorized',
        noticePeriod: 'Immediate'
      },
      legacy: {},
      provenance: {
        name: { origin: 'user-provided' },
        email: { origin: 'user-provided' },
        phone: { origin: 'user-provided' },
        location: { origin: 'user-provided' },
        'links.0': { origin: 'user-provided' },
        'links.1': { origin: 'user-provided' },
        'links.2': { origin: 'user-provided' },
        education: { origin: 'user-provided' },
        skills: { origin: 'user-provided' },
        preferences: { origin: 'user-provided' }
      }
    }
  };
}

async function serverFor(html: string) {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(html);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`,
    close: () => new Promise<void>(r => server.close(() => r()))
  };
}

test('precision audit: logical grouping, constraints, semantic abstention, post-fill verification & diagnostics', async () => {
  const html = `<!doctype html><html><head><title>Synthetic Audit Form</title></head><body>
    <main>
      <h1>Software Engineering Application</h1>
      <form id="audit-form">
        <!-- Verified factual fields (should autofill) -->
        <label for="fn">First name *</label>
        <input id="fn" type="text" autocomplete="given-name" required>

        <label for="em">Email address *</label>
        <input id="em" type="email" autocomplete="email" required>

        <!-- Existing user-entered value (must NOT be overwritten) -->
        <label for="city">City</label>
        <input id="city" type="text" value="Seattle">

        <!-- Blank street address (must NOT leak city/country) -->
        <label for="street">Street address</label>
        <input id="street" type="text">

        <!-- Similar keywords with different semantic meanings -->
        <label for="gh-profile">GitHub profile URL</label>
        <input id="gh-profile" type="url">

        <label for="gh-repo">GitHub repository link for your solution</label>
        <input id="gh-repo" type="url">

        <label for="uni">University name</label>
        <input id="uni" type="text">

        <label for="rank">What tier or ranking is your university?</label>
        <input id="rank" type="text">

        <label for="grad">Expected graduation year</label>
        <input id="grad" type="number">

        <label for="exp-grad">Years of experience after graduation</label>
        <input id="exp-grad" type="text">

        <label for="resume-link">Link to your resume (Google Drive)</label>
        <input id="resume-link" type="url">

        <label for="resume-file">Upload your resume (PDF)</label>
        <input id="resume-file" type="file" accept=".pdf">

        <!-- Subjective question without verified answer -->
        <label for="research">What is your primary research interest?</label>
        <textarea id="research"></textarea>

        <!-- Required checkbox group with max selection limit -->
        <fieldset id="core-areas">
          <legend>Core areas of interest *</legend>
          <p class="help">Choose your top 3 options.</p>
          <label><input type="checkbox" value="Systems" required> Systems</label>
          <label><input type="checkbox" value="Frontend"> Frontend</label>
          <label><input type="checkbox" value="Data"> Data</label>
          <label><input type="checkbox" value="ML"> ML</label>
          <label><input type="checkbox" value="Security"> Security</label>
        </fieldset>

        <!-- Select-all checkbox group -->
        <fieldset id="env-check">
          <legend>Preferred environments</legend>
          <p class="help">Select all that apply.</p>
          <label><input type="checkbox" value="Linux"> Linux</label>
          <label><input type="checkbox" value="macOS"> macOS</label>
        </fieldset>

        <!-- Duplicate visual / misleading wrapper around single radio question -->
        <div role="radiogroup" aria-labelledby="auth-q">
          <div id="auth-q" role="heading">Are you authorized to work? *</div>
          <label><input type="radio" name="auth" value="Yes" required> Yes</label>
          <label><input type="radio" name="auth" value="No"> No</label>
        </div>

        <!-- Unseen misleading DOM wording -->
        <label for="unseen">Internal cohort allocation badge</label>
        <input id="unseen" type="text">

        <div id="dynamic-slot"></div>
      </form>
    </main>
  </body></html>`;

  const srv = await serverFor(html);
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    await worker.evaluate(
      async profile => {
        await chrome.storage.local.set({
          candidate: profile,
          applypilotSettings: { autoFillEnabled: true, developerMode: true }
        });
      },
      verifiedProfile()
    );

    const site = await context.newPage();
    await site.goto(srv.url);
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

    // Wait for automatic verified autofill to finish
    await expect(site.locator('#fn')).toHaveValue('Jordan');
    await expect(site.locator('#em')).toHaveValue('jordan.rivera@example.test');
    await expect(site.locator('#gh-profile')).toHaveValue('https://github.com/jordanrivera');
    await expect(site.locator('#uni')).toHaveValue('State Polytechnic University');
    await expect(site.locator('#grad')).toHaveValue('2026');

    // Verify existing user-entered value preserved
    await expect(site.locator('#city')).toHaveValue('Seattle');

    // Verify zero incorrect autofills on semantically distinct / ambiguous / subjective fields
    await expect(site.locator('#street')).toHaveValue('');
    await expect(site.locator('#gh-repo')).toHaveValue('');
    await expect(site.locator('#rank')).toHaveValue('');
    await expect(site.locator('#exp-grad')).toHaveValue('');
    await expect(site.locator('#resume-link')).toHaveValue('');
    await expect(site.locator('#research')).toHaveValue('');
    await expect(site.locator('#unseen')).toHaveValue('');

    // Verify logical question extraction & selection constraints
    const result = await worker.evaluate(async url => {
      const tab = (await chrome.tabs.query({})).find(t => t.url === url);
      return (await chrome.tabs.sendMessage(tab!.id!, { type: 'applypilot:rescan' })).result as UniversalExtractionResult;
    }, srv.url);

    const questions = result.questions;
    const byText = (re: RegExp) => questions.filter(q => re.test(q.originalText));

    // Checkbox group must be ONE required logical question with maxSelect=3, NOT individual optional options!
    const core = byText(/core areas of interest/i);
    expect(core).toHaveLength(1);
    expect(core[0].questionType).toBe('checkbox-group');
    expect(core[0].required).toBe('required');
    expect(core[0].limits.maxSelect).toBe(3);
    expect(core[0].options).toEqual(['Systems', 'Frontend', 'Data', 'ML', 'Security']);
    expect(questions.some(q => ['Systems', 'Frontend', 'Data', 'ML', 'Security'].includes(q.originalText))).toBe(false);

    // Select-all group detected accurately
    const envs = byText(/preferred environments/i);
    expect(envs).toHaveLength(1);
    expect(envs[0].limits.selectAll).toBe(true);

    // Radio group must be ONE required logical question
    const auth = byText(/authorized to work/i);
    expect(auth).toHaveLength(1);
    expect(auth[0].questionType).toBe('radio');
    expect(auth[0].required).toBe('required');

    // File upload clearly identified as file type
    const upload = byText(/upload your resume/i);
    expect(upload).toHaveLength(1);
    expect(upload[0].questionType).toBe('file');

    // Verify Developer Diagnostics panel surfaces per-question diagnostics & post-fill verification
    const diag = panel.locator('#diagnostics-panel');
    await expect(diag).toBeVisible();
    // Wait for the 150 ms post-fill verification response to arrive and re-render.
    await expect(diag).toContainText('unrelatedUnchanged=true', { timeout: 5000 });
    await diag.locator('summary').click();
    const diagText = await diag.innerText();
    expect(diagText).toContain('Logical questions');
    expect(diagText).toContain('maxSelect=3');
    expect(diagText).toContain('selectAll');
    expect(diagText).toContain('decision=autofill');
    expect(diagText).toContain('decision=abstain');
    expect(diagText).toContain('unrelatedUnchanged=true');

    // Verify dynamic question appearing mid-session is discovered without overwriting existing fields
    await site.locator('#dynamic-slot').evaluate(el => {
      el.innerHTML = `<label for="dyn-port">Personal portfolio website</label><input id="dyn-port" type="url">`;
    });
    await expect(site.locator('#dyn-port')).toHaveValue('https://jordanrivera.example.test');
    await expect(site.locator('#city')).toHaveValue('Seattle');
    await expect(site.locator('#gh-repo')).toHaveValue('');
  } finally {
    await context.close();
    cleanup();
    await srv.close();
  }
});
