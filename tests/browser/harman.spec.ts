import { test, expect } from '@playwright/test';
import http from 'node:http';
import { launchTestExtension } from './ext-helper';

const HARMAN_SELECT2_HTML = `<!doctype html>
<html lang="en">
<head><title>Software Engineer — HARMAN Careers</title></head>
<body>
  <main>
    <h1>Software Engineer</h1>
    <p class="req-legend">* Required fields</p>
    <form id="harman-form">
      <div class="field-group-multi">
        <div class="row">
          <label for="first-name">First Name *</label>
          <input id="first-name" type="text" required>
        </div>
        <div class="row">
          <label for="last-name">Last Name *</label>
          <input id="last-name" type="text" required>
        </div>
        <div class="row">
          <label for="pref-name">Preferred Name</label>
          <input id="pref-name" type="text">
        </div>
        <div class="row">
          <label for="linkedin-url">LinkedIn Profile</label>
          <input id="linkedin-url" type="url">
        </div>
        <div class="row">
          <label for="email">Email *</label>
          <input id="email" type="email" required>
        </div>

        <!-- Select2 Country Phone Code: hidden <select> + .select2-container + rendered [role="combobox"] -->
        <div class="row">
          <label for="1250">Country Phone Code *</label>
          <select id="1250" class="select2-hidden-accessible" required>
            <option value="">Select an option</option>
            <option value="+1">United States (+1)</option>
            <option value="+91">India (+91)</option>
          </select>
          <span class="select2 select2-container select2-container--default" style="display:inline-block;width:220px;height:32px;border:1px solid #ccc;">
            <span class="selection">
              <span class="select2-selection select2-selection--single" role="combobox" aria-haspopup="true">
                <span class="select2-selection__rendered" id="select2-1250-container">Select an option</span>
              </span>
            </span>
          </span>
        </div>

        <div class="row">
          <label for="mobile">Phone Number *</label>
          <input id="mobile" type="tel" required>
        </div>

        <!-- Select2 Country where Degree was obtained -->
        <div class="row">
          <label for="1262_7_0">Country where Degree was obtained</label>
          <select id="1262_7_0" class="select2-hidden-accessible">
            <option value="">Select an option</option>
            <option value="India">India</option>
            <option value="Germany">Germany</option>
          </select>
          <span class="select2 select2-container" style="display:inline-block;width:220px;height:32px;border:1px solid #ccc;">
            <span class="select2-selection" role="combobox">
              <span class="select2-selection__rendered" id="select2-1262-7-0-container">Select an option</span>
            </span>
          </span>
        </div>

        <!-- Select2 Field of Study -->
        <div class="row">
          <label for="1262_9_0">Field of Study</label>
          <select id="1262_9_0" class="select2-hidden-accessible">
            <option value="">Select an option</option>
            <option value="Computer Science">Computer Science</option>
            <option value="Mechanical Engineering">Mechanical Engineering</option>
          </select>
          <span class="select2 select2-container" style="display:inline-block;width:220px;height:32px;border:1px solid #ccc;">
            <span class="select2-selection" role="combobox">
              <span class="select2-selection__rendered" id="select2-1262-9-0-container">Select an option</span>
            </span>
          </span>
        </div>

        <!-- Multi-select Skills preserving existing selection -->
        <div class="row">
          <label for="skills-select">Skills</label>
          <select id="skills-select" class="select2-hidden-accessible" multiple>
            <option value="Python" selected>Python</option>
            <option value="TypeScript">TypeScript</option>
            <option value="Node.js">Node.js</option>
          </select>
          <span class="select2 select2-container" style="display:inline-block;width:260px;height:36px;border:1px solid #ccc;">
            <span class="select2-selection select2-selection--multiple" role="combobox">
              <span class="select2-selection__rendered">Python</span>
            </span>
          </span>
        </div>

        <!-- Dependent dropdowns -->
        <div class="row">
          <label for="src-cat">Source Category *</label>
          <select id="src-cat" required>
            <option value="">Select an option</option>
            <option value="Job Board">Job Board</option>
            <option value="Referral">Referral</option>
          </select>
        </div>
        <div class="row">
          <label for="src-detail">How did you hear about us?</label>
          <select id="src-detail">
            <option value="">Select an option</option>
          </select>
        </div>

        <!-- Generated file ID without label -->
        <div class="row">
          <input id="file-2023" type="file" style="width:200px;height:28px;">
        </div>

        <!-- Password & legal consent (never auto-filled!) -->
        <div class="row">
          <label for="acct-pw">Create password</label>
          <input id="acct-pw" type="password" value="never-read-this">
        </div>
        <div class="row">
          <label><input id="privacy-agree" type="checkbox" required> I agree to the Privacy Policy and candidate declaration</label>
        </div>
      </div>
      <button type="submit">Submit application</button>
    </form>
  </main>
  <script>
    document.getElementById('src-cat').addEventListener('change', e => {
      const target = document.getElementById('src-detail');
      target.innerHTML = '<option value="">Select an option</option>' +
        (e.target.value === 'Job Board' ? '<option value="LinkedIn">LinkedIn</option><option value="Indeed">Indeed</option>' : '<option value="Employee">Employee</option>');
    });
    for (const sel of document.querySelectorAll('select.select2-hidden-accessible')) {
      sel.addEventListener('change', () => {
        const rendered = sel.nextElementSibling?.querySelector('.select2-selection__rendered');
        if (rendered) {
          rendered.textContent = Array.from(sel.selectedOptions).filter(o => o.value).map(o => o.textContent).join(', ') || 'Select an option';
        }
      });
    }
  </script>
</body>
</html>`;

test('HARMAN Select2 regression: consolidation, name/phone split, required accuracy, auto-fill, privacy & simplified UI', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(HARMAN_SELECT2_HTML);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/job`;

  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    await worker.evaluate(async () => {
      await chrome.storage.local.set({
        candidate: {
          version: 1,
          onboardingStarted: true,
          documents: [],
          projects: [],
          knowledge: {
            name: 'Jayendra Patel',
            email: 'jayendra@example.test',
            phone: '+91 9876543210',
            location: { country: 'India', state: 'MP', city: 'Jabalpur', postalCode: '', street: '' },
            links: [{ type: 'LinkedIn', url: 'https://linkedin.com/in/jayendra' }],
            skills: ['TypeScript', 'Node.js'],
            education: [{ institution: 'JEC', degree: 'B.Tech', specialization: 'Computer Science', graduationYear: '2026' }],
            experience: [],
            projects: [],
            achievements: [],
            preferences: {},
            provenance: {
              name: { origin: 'user-reviewed' },
              email: { origin: 'user-reviewed' },
              phone: { origin: 'user-reviewed' },
              location: { origin: 'user-reviewed' },
              'links.0': { origin: 'user-reviewed' },
              'skills.0': { origin: 'user-reviewed' },
              'skills.1': { origin: 'user-reviewed' },
              'education.0': { origin: 'user-reviewed' }
            },
            legacy: {}
          }
        }
      });
    });

    const page = await context.newPage();
    await page.goto(url);
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

    // Automatic safe autofill runs immediately on one-click activation!
    await expect(page.locator('#first-name')).toHaveValue('Jayendra');
    await expect(page.locator('#last-name')).toHaveValue('Patel');
    await expect(page.locator('#email')).toHaveValue('jayendra@example.test');
    await expect(page.locator('[id="1250"]')).toHaveValue('+91');
    await expect(page.locator('#mobile')).toHaveValue('9876543210');
    await expect(page.locator('[id="1262_7_0"]')).toHaveValue('India');
    await expect(page.locator('[id="1262_9_0"]')).toHaveValue('Computer Science');
    await expect(page.locator('#linkedin-url')).toHaveValue('https://linkedin.com/in/jayendra');

    // Preferred Name is never overwritten with legal first name.
    await expect(page.locator('#pref-name')).toHaveValue('');
    // Existing selected skill (Python) preserved alongside newly added skills!
    await expect
      .poll(
        () => page.locator('#skills-select').evaluate((el: HTMLSelectElement) => Array.from(el.selectedOptions).map(o => o.value)),
        { timeout: 5000 }
      )
      .toEqual(expect.arrayContaining(['Python', 'TypeScript', 'Node.js']));
    // Legal consent checkbox & password MUST never be auto-filled.
    await expect(page.locator('#privacy-agree')).not.toBeChecked();
    await expect(page.locator('#acct-pw')).toHaveValue('never-read-this');

    const text = await panel.locator('#scan-results').innerText();
    // Zero internal IDs, zero redundant scope/checkbox/debug UI in default consumer mode.
    expect(text).not.toContain('select2 1250 container');
    expect(text).not.toContain('select2 1262');
    expect(text).not.toContain('file 2023');
    expect(text).not.toContain('never-read-this');
    expect(text).not.toContain('Autofill new fields during this application');
    expect(text).not.toContain('global-factual');
    expect(text).not.toContain('Developer diagnostics');
    expect(text).not.toContain('Q1');

    // Completed fields collapsed by default; expand to inspect compact 1-line rows.
    const completed = panel.locator('#completed-section');
    await expect(completed).not.toHaveAttribute('open', '');
    await completed.locator('> summary').click();
    await expect(completed).toContainText('First Name');
    await expect(completed).toContainText('Jayendra');
    await expect(completed).toContainText('Last Name');
    await expect(completed).toContainText('Patel');
    await expect(completed).toContainText('Country Phone Code');
    await expect(completed).not.toContainText('Save & Autofill');

    // Preferred Name is optional (not marked required in Needs your input).
    const optDetails = panel.locator('details', { hasText: /Optional questions/i });
    await expect(optDetails).toContainText('Preferred Name');
    expect(await panel.locator('.ui-section').innerText()).not.toContain('Preferred Name');

    // Password & privacy consent sit inside Complete on website.
    const websiteOnly = panel.locator('details', { hasText: /Complete on website/i });
    await expect(websiteOnly).toContainText('I agree to the Privacy Policy');
    await expect(websiteOnly).toContainText('Create password');

    // Dependent dropdown refreshes dynamically after choosing parent Source Category.
    await panel.getByLabel('Source Category').selectOption('Job Board');
    await panel.locator('[data-field-key]').filter({ hasText: 'Source Category' }).getByRole('button', { name: 'Fill', exact: true }).click();
    await expect(page.locator('#src-cat')).toHaveValue('Job Board');
    await expect(panel.getByLabel('How did you hear about us?').locator('option')).toContainText(['Choose an option', 'LinkedIn', 'Indeed']);

    // Turning on Developer mode in Profile → Settings reveals Developer diagnostics.
    await panel.locator('#open-profile-btn').click();
    await panel.locator('#settings-tools > summary').click();
    await panel.locator('#setting-devmode').check();
    await panel.locator('#back-to-app-btn').click();
    await expect(panel.locator('#diagnostics-panel')).toBeVisible();

    console.log(JSON.stringify({ fixture: 'harman-select2-e2e', passed: true }));
  } finally {
    await context.close();
    cleanup();
    await new Promise<void>(r => server.close(() => r()));
  }
});
