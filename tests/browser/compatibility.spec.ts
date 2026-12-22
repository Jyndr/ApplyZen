import { test, expect } from '@playwright/test';
import http from 'node:http';
import { launchTestExtension } from './ext-helper';

const ZOHO_FIXTURE_HTML = `<!doctype html>
<html>
<head><title>Northstar Labs - Backend Developer Intern - Remote Job</title></head>
<body>
  <h1 class="job_detil">Backend Developer Intern</h1>
  <ul class="cw-summary-list">
    <li>Job Type Full time</li>
    <li>Remote Job</li>
  </ul>
  <div class="cw-job-description">
    <h2>Job Description</h2>
    <p>Build Node.js and TypeScript APIs and PostgreSQL data pipelines.</p>
  </div>
  <button id="interest-btn" type="button">I'm interested</button>
  <div id="app-mount"></div>
  <script>
    document.getElementById('interest-btn').addEventListener('click', () => {
      document.getElementById('app-mount').innerHTML = \`
        <rec-form-component>
          <form id="zoho-app-form">
            <div class="crc-easyresume-upload-wrapper" data-zcqa="easy_apply">
              <lyte-fileupload lt-prop-name="rec-easyresume_file">
                <input type="file" name="rec-easyresume_file" style="display:none">
              </lyte-fileupload>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label"><span class="crc-label-text"><span>First Name</span></span></label>
              <div class="crc-form-field cnl-firstname-row">
                <crux-picklist-component data-zcqa="rec_Salutation">
                  <lyte-dropdown lt-prop-selected="-None-">
                    <lyte-drop-button>-None-</lyte-drop-button>
                    <lyte-drop-box class="lyteDropdownHidden">
                      <lyte-drop-body role="listbox">
                        <lyte-drop-item data-value="-None-">-None-</lyte-drop-item>
                        <lyte-drop-item data-value="Mr.">Mr.</lyte-drop-item>
                        <lyte-drop-item data-value="Ms.">Ms.</lyte-drop-item>
                      </lyte-drop-body>
                    </lyte-drop-box>
                  </lyte-dropdown>
                </crux-picklist-component>
                <crux-text-component data-zcqa="rec_First_Name">
                  <lyte-input class="mandatoryField"><div class="lyteField"><input type="text" name="rec-form_101"></div></lyte-input>
                </crux-text-component>
              </div>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label"><span class="crc-label-text"><span>Last Name</span><span class="crc-form-mandatory">*</span></span></label>
              <div class="crc-form-field"><crux-text-component data-zcqa="rec_Last_Name"><lyte-input class="mandatoryField"><div class="lyteField"><input type="text" name="rec-form_102"></div></lyte-input></crux-text-component></div>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label"><span class="crc-label-text"><span>Email</span></span></label>
              <div class="crc-form-field"><crux-email-component data-zcqa="rec_Email"><lyte-input><div class="lyteField"><input type="text" name="rec-form_103"></div></lyte-input></crux-email-component></div>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label"><span class="crc-label-text"><span>Mobile</span></span></label>
              <div class="crc-form-field">
                <crux-phone-component data-zcqa="rec_Mobile">
                  <lyte-dropdown><lyte-drop-box class="zrc-cc-dropbox lyteDropdownHidden"><lyte-input class="lyteSearchInput"><input type="text" placeholder="Search country with dial code"></lyte-input></lyte-drop-box></lyte-dropdown>
                  <lyte-input><div class="lyteField"><input type="text" name="rec-form_104"></div></lyte-input>
                </crux-phone-component>
              </div>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label"><span class="crc-label-text"><span>City</span></span></label>
              <div class="crc-form-field">
                <crux-text-component data-zcqa="rec_City">
                  <lyte-autocomplete><lyte-dropdown><div role="combobox"><lyte-input><input id="city-ac" type="text"></lyte-input><lyte-drop-body role="listbox"><lyte-drop-item data-value="Jabalpur">Jabalpur</lyte-drop-item></lyte-drop-body></div></lyte-dropdown></lyte-autocomplete>
                </crux-text-component>
              </div>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label"><span class="crc-label-text"><span>Current Job Title</span></span></label>
              <div class="crc-form-field">
                <crux-picklist-component data-zcqa="rec_Current_Job_Title">
                  <lyte-dropdown lt-prop-selected="-None-">
                    <lyte-drop-button>-None-</lyte-drop-button>
                    <lyte-drop-box class="lyteDropdownHidden">
                      <lyte-drop-body role="listbox">
                        <lyte-drop-item data-value="-None-">-None-</lyte-drop-item>
                        <lyte-drop-item data-value="Backend Intern">Backend Intern</lyte-drop-item>
                        <lyte-drop-item data-value="Software Engineer">Software Engineer</lyte-drop-item>
                      </lyte-drop-body>
                    </lyte-drop-box>
                  </lyte-dropdown>
                </crux-picklist-component>
              </div>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label"><span class="crc-label-text"><span>Skill Set</span></span></label>
              <div class="crc-form-field">
                <rec-skills-component data-zcqa="rec_Skill_Set">
                  <skills-tag>
                    <div class="skills-chips-wrap"></div>
                    <input id="addSkills" name="-add-skills" type="text" placeholder="Search and add skills">
                  </skills-tag>
                </rec-skills-component>
              </div>
            </div>
            <rec-tabular-component id="edu-tab">
              <h2>Educational Details</h2>
              <button type="button" class="tabular-group-add" id="add-edu-btn">Add</button>
              <div id="edu-rows"></div>
            </rec-tabular-component>
            <div class="crc-form-row">
              <label class="crm-from-label">Photo</label>
              <rec-file-upload-component data-zcqa="rec_$photo_id">
                <lyte-fileupload lt-prop-name="rec-photo"><input type="file" id="photo-upload" style="display:none"></lyte-fileupload>
              </rec-file-upload-component>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label">Resume</label>
              <rec-file-upload-component data-zcqa="rec_RESUME">
                <lyte-fileupload lt-prop-name="rec-resume"><input type="file" id="resume-upload" style="display:none"></lyte-fileupload>
              </rec-file-upload-component>
            </div>
            <div class="crc-form-row">
              <label class="crm-from-label"><span class="crc-label-text"><span>CAPTCHA</span><span class="crc-form-mandatory">*</span></span></label>
              <div class="crc-form-field"><rec-captcha-component data-zcqa="rec_$Captcha"><input type="text" id="captcha-box" placeholder="Type below image text"></rec-captcha-component></div>
            </div>
            <button type="submit" id="zoho-submit">Submit Application</button>
          </form>
        </rec-form-component>\`;

      document.querySelectorAll('lyte-dropdown').forEach(dd => {
        const btn = dd.querySelector('lyte-drop-button');
        const box = dd.querySelector('lyte-drop-box');
        if (!btn || !box) return;
        btn.addEventListener('click', () => box.classList.remove('lyteDropdownHidden'));
        dd.querySelectorAll('lyte-drop-item').forEach(opt => {
          opt.addEventListener('click', () => {
            btn.textContent = opt.textContent;
            dd.setAttribute('lt-prop-selected', opt.getAttribute('data-value') || opt.textContent);
            box.classList.add('lyteDropdownHidden');
          });
        });
      });

      const skillInput = document.getElementById('addSkills');
      skillInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && skillInput.value.trim()) {
          const chip = document.createElement('span');
          chip.className = 'skillset-tag-item';
          chip.textContent = skillInput.value.trim();
          document.querySelector('.skills-chips-wrap').appendChild(chip);
          skillInput.value = '';
        }
      });

      document.getElementById('add-edu-btn').addEventListener('click', () => {
        document.getElementById('edu-rows').innerHTML = \`
          <lyte-input data-zcqa="_Institute_School_0_1"><input type="text" id="edu-school" name="991_1"></lyte-input>
          <lyte-input data-zcqa="_Major_Department_0_2"><input type="text" id="edu-major" name="992_1"></lyte-input>
          <lyte-input data-zcqa="_Degree_0_3"><input type="text" id="edu-degree" name="993_1"></lyte-input>
        \`;
      });
    });
  </script>
</body>
</html>`;

const GOOGLE_FORM_FIXTURE_HTML = `<!doctype html>
<html>
<head><title>Backend Internship Application - Google Forms</title></head>
<body>
  <form action="https://docs.google.com/forms/d/e/sample/formResponse">
    <div role="heading" aria-level="1" class="F9yp7e">Backend Internship Application</div>
    <div id="sec-1">
      <div role="listitem">
        <div role="heading" id="q-name">Full name *</div>
        <input type="text" id="gf-name" aria-labelledby="q-name" required>
      </div>
      <div role="listitem">
        <div role="heading" id="q-email">Email *</div>
        <input type="email" id="gf-email" aria-labelledby="q-email" required>
      </div>
      <div role="listitem">
        <div role="heading" id="q-loc">Location preference</div>
        <div role="radiogroup" aria-labelledby="q-loc">
          <div role="radio" aria-checked="false" aria-label="Remote">Remote</div>
          <div role="radio" aria-checked="false" aria-label="On-site">On-site</div>
        </div>
      </div>
      <div role="listitem">
        <div role="heading" id="q-reloc">Willing to relocate</div>
        <div role="checkbox" aria-checked="false" aria-labelledby="q-reloc">Yes</div>
      </div>
      <div role="listitem">
        <div role="heading" id="q-notice">Notice period</div>
        <div role="listbox" aria-labelledby="q-notice" id="gf-listbox">
          <div role="option" aria-selected="true" data-value="">Choose</div>
        </div>
      </div>
      <div role="listitem">
        <div role="heading" id="q-why">Why do you want to join?</div>
        <textarea id="gf-why" aria-labelledby="q-why"></textarea>
      </div>
      <div role="button" id="gf-next">Next</div>
    </div>
    <div id="sec-2" hidden>
      <div role="listitem">
        <div role="heading" id="q-port">Portfolio URL</div>
        <input type="text" id="gf-port" aria-labelledby="q-port">
      </div>
      <div role="listitem">
        <div role="heading" id="q-file">Resume (PDF via Drive)</div>
        <div role="button" id="gf-add-file">Add file</div>
      </div>
      <div role="button" id="gf-submit">Submit</div>
    </div>
  </form>
  <script>
    document.querySelectorAll('[role="radio"]').forEach(r => {
      r.addEventListener('click', () => {
        r.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]').forEach(x => x.setAttribute('aria-checked', 'false'));
        r.setAttribute('aria-checked', 'true');
      });
    });
    document.querySelectorAll('[role="checkbox"]').forEach(c => {
      c.addEventListener('click', () => c.setAttribute('aria-checked', c.getAttribute('aria-checked') === 'true' ? 'false' : 'true'));
    });
    const lb = document.getElementById('gf-listbox');
    lb.addEventListener('click', () => {
      if (document.getElementById('gf-popup')) return;
      const popup = document.createElement('div');
      popup.id = 'gf-popup';
      popup.setAttribute('role', 'listbox');
      for (const val of ['Immediate', '30 days']) {
        const opt = document.createElement('div');
        opt.setAttribute('role', 'option');
        opt.setAttribute('aria-selected', 'false');
        opt.textContent = val;
        opt.addEventListener('click', () => {
          lb.innerHTML = '';
          const sel = document.createElement('div');
          sel.setAttribute('role', 'option');
          sel.setAttribute('aria-selected', 'true');
          sel.textContent = val;
          lb.appendChild(sel);
          popup.remove();
        });
        popup.appendChild(opt);
      }
      document.body.appendChild(popup);
    });
    document.getElementById('gf-next').addEventListener('click', () => {
      document.getElementById('sec-1').hidden = true;
      document.getElementById('sec-2').hidden = false;
    });
  </script>
</body>
</html>`;

const WEBFLOW_FIXTURE_HTML = `<!doctype html>
<html>
<head><title>Application Form</title><meta property="og:site_name" content="ExampleWebflow"></head>
<body>
  <form id="wf-form-Job-Application" class="w-form">
    <div class="w-slide" id="slide-1">
      <h1 class="main-heading">Join Us</h1>
      <div class="name-input-wrapper">
        <label for="pos">Position Applied For</label>
        <select id="pos" name="field-2"><option value="">Select one...</option><option value="Backend Intern">Backend Intern</option><option value="Designer">Designer</option></select>
      </div>
      <div class="name-input-wrapper"><label for="fn">First Name</label><input id="fn" type="text" required></div>
      <div class="name-input-wrapper"><label for="ln">Last Name</label><input id="ln" type="text" required></div>
      <label class="form-label-3">Email Address</label>
      <div class="full-width-input-wrapper-3"><input id="em" type="email" placeholder="Enter your email address" required></div>
      <label class="form-label-3">Phone Number</label>
      <div class="full-width-input-wrapper-3"><input id="ph" type="text" placeholder="Enter your phone number" required></div>
      <label class="form-label-3">Address</label>
      <div class="full-width-input-wrapper-3"><input id="addr" name="City" type="text" placeholder="Enter Address" required></div>
      <div role="button" id="wf-next">Next</div>
    </div>
    <div class="w-slide" id="slide-2" aria-hidden="true">
      <h1 class="main-heading">Attach Your Resume and Cover Letter</h1>
      <div class="div-block-50">
        <label>Resume</label>
        <div class="w-file-upload"><div class="w-file-upload-default"><input class="w-file-upload-input" id="wf-resume" type="file" style="opacity:0;width:1px;height:38px" required><label for="wf-resume" class="w-file-upload-label">Upload File</label></div></div>
      </div>
      <div class="div-block-50">
        <label>Cover Letter</label>
        <div class="w-file-upload"><div class="w-file-upload-default"><input class="w-file-upload-input" id="wf-cl" type="file" style="opacity:0;width:1px;height:38px"><label for="wf-cl" class="w-file-upload-label">Upload File</label></div></div>
      </div>
      <input type="hidden" name="cf-turnstile-response" value="">
      <input type="submit" value="Complete Submission">
    </div>
  </form>
  <script>
    document.getElementById('wf-next').addEventListener('click', () => {
      document.getElementById('slide-1').setAttribute('aria-hidden', 'true');
      document.getElementById('slide-2').removeAttribute('aria-hidden');
    });
  </script>
</body>
</html>`;

async function seedProfile(worker: any) {
  await worker.evaluate(async () => {
    const req = indexedDB.open('applypilot-files', 1);
    await new Promise<void>((resolve, reject) => {
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('resumes')) req.result.createObjectStore('resumes');
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction('resumes', 'readwrite');
        tx.objectStore('resumes').put(new File(['PDFRESUME'], 'Candidate_Resume.pdf', { type: 'application/pdf' }), 'doc-1');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
    });
    await chrome.storage.local.set({
      candidate: {
        version: 1,
        onboardingStarted: true,
        documents: [{ id: 'doc-1', name: 'Candidate_Resume.pdf', type: 'application/pdf', size: 9, hash: 'h1', text: 'Resume', links: [], warnings: [], extractedAt: new Date().toISOString() }],
        projects: [],
        profile: { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+91 9876543210', summary: '', education: '', experience: '', links: '' },
        knowledge: {
          name: 'Ada Lovelace',
          email: 'ada@example.test',
          phone: '+91 9876543210',
          location: { country: 'India', state: 'MP', city: 'Jabalpur', postalCode: '482001', street: '' },
          links: [{ type: 'Portfolio / other', url: 'https://ada.example.test' }],
          skills: ['TypeScript', 'Node.js'],
          education: [{ institution: 'National Institute', degree: 'B.Tech', specialization: 'Computer Science', startYear: '2022', graduationYear: '2026', grade: '9.0' }],
          experience: [{ company: 'Northstar Labs', role: 'Backend Intern', employmentType: 'Internship', startDate: '2025-05', endDate: '2025-08', responsibilities: 'Built APIs' }],
          projects: [],
          achievements: [],
          preferences: { workMode: ['Remote'], relocation: 'Yes', noticePeriod: 'Immediate' },
          provenance: {
            name: { origin: 'user-reviewed' },
            email: { origin: 'user-reviewed' },
            phone: { origin: 'user-reviewed' },
            location: { origin: 'user-reviewed' },
            'links.0': { origin: 'user-reviewed' },
            'skills.0': { origin: 'user-reviewed' },
            'skills.1': { origin: 'user-reviewed' },
            'education.0': { origin: 'user-reviewed' },
            'experience.0': { origin: 'user-reviewed' },
            preferences: { origin: 'user-reviewed' }
          },
          legacy: {}
        }
      }
    });
  });
}

test('Phase D: Zoho Recruit listing -> application -> dropdown/skills/tabular/hidden-upload/CAPTCHA', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(ZOHO_FIXTURE_HTML);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as any).port}/jobs/Careers/250632000000423162/Backend-Developer-Intern`;
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    await seedProfile(worker);
    const page = await context.newPage();
    await page.goto(url);
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await panel.getByRole('button', { name: 'This application', exact: true }).click();
    await panel.locator('#start-scan-btn').click();

    await expect(panel.locator('#scan-results')).toContainText('I\'m interested');

    await page.locator('#interest-btn').click();
    await expect(panel.locator('#autofill-btn')).toBeVisible({ timeout: 5000 });
    await panel.locator('#autofill-btn').click();

    await expect(page.locator('input[name="rec-form_101"]')).toHaveValue('Ada');
    await expect(page.locator('input[name="rec-form_102"]')).toHaveValue('Lovelace');
    await expect(page.locator('input[name="rec-form_103"]')).toHaveValue('ada@example.test');
    await expect(page.locator('input[name="rec-form_104"]')).toHaveValue('+91 9876543210');
    await expect(page.locator('#city-ac')).toHaveValue('Jabalpur');
    await expect(page.locator('[data-zcqa="rec_Current_Job_Title"] lyte-drop-button')).toHaveText('Backend Intern');
    await expect(page.locator('.skills-chips-wrap')).toContainText('TypeScript');
    await expect(page.locator('.skills-chips-wrap')).toContainText('Node.js');
    await expect.poll(() => page.locator('#resume-upload').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || '')).toBe('Candidate_Resume.pdf');
    expect(await page.locator('#photo-upload').evaluate((el: HTMLInputElement) => el.files?.length || 0)).toBe(0);
    await expect(page.locator('#captcha-box')).toHaveValue('');

    // Expanding Educational tabular row auto-detects Institute/Major/Degree.
    await expect(panel.getByRole('status')).toContainText('Filled');
    await page.locator('#add-edu-btn').click();
    await expect(panel.locator('#autofill-btn')).toBeVisible({ timeout: 5000 });
    await panel.locator('#autofill-btn').click();
    await expect(page.locator('#edu-school')).toHaveValue('National Institute');
    await expect(page.locator('#edu-major')).toHaveValue('Computer Science');
    await expect(page.locator('#edu-degree')).toHaveValue('B.Tech');
    console.log(JSON.stringify({ fixture: 'zoho-recruit-e2e', passed: true }));
  } finally {
    await context.close();
    cleanup();
    await new Promise<void>(r => server.close(() => r()));
  }
});

test('Phase D: Google Forms ARIA radio/checkbox/listbox, multi-section Next, manual Add file', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(GOOGLE_FORM_FIXTURE_HTML);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as any).port}/forms/d/e/sample/viewform`;
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    await seedProfile(worker);
    const page = await context.newPage();
    await page.goto(url);
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await panel.getByRole('button', { name: 'This application', exact: true }).click();
    await panel.locator('#start-scan-btn').click();

    await expect(panel.locator('#autofill-btn')).toBeVisible({ timeout: 5000 });
    await panel.locator('#autofill-btn').click();

    await expect(page.locator('#gf-name')).toHaveValue('Ada Lovelace');
    await expect(page.locator('#gf-email')).toHaveValue('ada@example.test');
    await expect(page.locator('[role="radio"][aria-label="Remote"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#gf-listbox [role="option"][aria-selected="true"]')).toHaveText('Immediate');
    await expect(panel.getByRole('status')).toContainText('Filled');

    await panel.getByLabel('Answer Why do you want to join?', { exact: true }).fill('I enjoy backend engineering.');
    await panel.getByRole('button', { name: 'Save & Autofill Why do you want to join?', exact: true }).click();
    await expect(page.locator('#gf-why')).toHaveValue('I enjoy backend engineering.');

    await page.locator('#gf-next').click();
    await expect(panel.locator('#autofill-btn')).toBeVisible({ timeout: 5000 });
    await expect(panel.locator('#scan-results')).toContainText('Resume (PDF via Drive)');
    await expect(panel.getByRole('button', { name: 'Download', exact: true })).toBeVisible();
    await panel.locator('#autofill-btn').click();
    await expect(page.locator('#gf-port')).toHaveValue('https://ada.example.test');
    console.log(JSON.stringify({ fixture: 'google-forms-e2e', passed: true }));
  } finally {
    await context.close();
    cleanup();
    await new Promise<void>(r => server.close(() => r()));
  }
});

test('Phase D: Webflow Cognivance-style 2-slide form with sibling labels, Turnstile & hidden file upload', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(WEBFLOW_FIXTURE_HTML);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as any).port}/application-form`;
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    await seedProfile(worker);
    const page = await context.newPage();
    await page.goto(url);
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await panel.getByRole('button', { name: 'This application', exact: true }).click();
    await panel.locator('#start-scan-btn').click();

    await expect(panel.locator('#autofill-btn')).toBeVisible({ timeout: 5000 });
    await panel.locator('#autofill-btn').click();

    await expect(page.locator('#fn')).toHaveValue('Ada');
    await expect(page.locator('#ln')).toHaveValue('Lovelace');
    await expect(page.locator('#em')).toHaveValue('ada@example.test');
    await expect(page.locator('#ph')).toHaveValue('+91 9876543210');
    await expect(page.locator('#addr')).toHaveValue('Jabalpur, MP, India');
    await expect(page.locator('#pos')).toHaveValue('');

    // Advance slide to reveal Resume & Cover Letter file inputs.
    await expect(panel.getByRole('status')).toContainText('Filled');
    await page.locator('#wf-next').click();
    await expect(panel.locator('#autofill-btn')).toBeVisible({ timeout: 5000 });
    await panel.locator('#autofill-btn').click();
    await expect.poll(() => page.locator('#wf-resume').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || '')).toBe('Candidate_Resume.pdf');
    expect(await page.locator('#wf-cl').evaluate((el: HTMLInputElement) => el.files?.length || 0)).toBe(0);
    await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue('');
    console.log(JSON.stringify({ fixture: 'webflow-cognivance-e2e', passed: true }));
  } finally {
    await context.close();
    cleanup();
    await new Promise<void>(r => server.close(() => r()));
  }
});
