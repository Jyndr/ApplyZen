import { launchTestExtension } from './ext-helper';
import http from 'node:http';
import { expect, test } from '@playwright/test';

test.describe('compatibility', () => {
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
          tx.objectStore('resumes').put(
            new File(['PDFRESUME'], 'Candidate_Resume.pdf', { type: 'application/pdf' }),
            'doc-1'
          );
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      });
      await chrome.storage.local.set({
        candidate: {
          version: 1,
          onboardingStarted: true,
          documents: [
            {
              id: 'doc-1',
              name: 'Candidate_Resume.pdf',
              type: 'application/pdf',
              size: 9,
              hash: 'h1',
              text: 'Resume',
              links: [],
              warnings: [],
              extractedAt: new Date().toISOString()
            }
          ],
          projects: [],
          profile: {
            name: 'Ada Lovelace',
            email: 'ada@example.test',
            phone: '+91 9876543210',
            summary: '',
            education: '',
            experience: '',
            links: ''
          },
          knowledge: {
            name: 'Ada Lovelace',
            email: 'ada@example.test',
            phone: '+91 9876543210',
            location: { country: 'India', state: 'MP', city: 'Jabalpur', postalCode: '482001', street: '' },
            links: [{ type: 'Portfolio / other', url: 'https://ada.example.test' }],
            skills: ['TypeScript', 'Node.js'],
            education: [
              {
                institution: 'National Institute',
                degree: 'B.Tech',
                specialization: 'Computer Science',
                startYear: '2022',
                graduationYear: '2026',
                grade: '9.0'
              }
            ],
            experience: [
              {
                company: 'Northstar Labs',
                role: 'Backend Intern',
                employmentType: 'Internship',
                startDate: '2025-05',
                endDate: '2025-08',
                responsibilities: 'Built APIs'
              }
            ],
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
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as any).port}/jobs/Careers/250632000000423162/Backend-Developer-Intern`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedProfile(worker);
      const page = await context.newPage();
      await page.goto(url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(panel.locator('#scan-results')).toContainText("I'm interested");

      await page.locator('#interest-btn').click();
      await expect(page.locator('input[name="rec-form_101"]')).toHaveValue('Ada', { timeout: 5000 });
      await expect(page.locator('input[name="rec-form_102"]')).toHaveValue('Lovelace');
      await expect(page.locator('input[name="rec-form_103"]')).toHaveValue('ada@example.test');
      await expect(page.locator('input[name="rec-form_104"]')).toHaveValue('+91 9876543210');
      await expect(page.locator('#city-ac')).toHaveValue('Jabalpur');
      await expect(page.locator('[data-zcqa="rec_Current_Job_Title"] lyte-drop-button')).toHaveText(
        'Backend Intern'
      );
      await expect(page.locator('.skills-chips-wrap')).toContainText('TypeScript');
      await expect(page.locator('.skills-chips-wrap')).toContainText('Node.js');
      await expect
        .poll(() => page.locator('#resume-upload').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || ''))
        .toBe('Candidate_Resume.pdf');
      expect(await page.locator('#photo-upload').evaluate((el: HTMLInputElement) => el.files?.length || 0)).toBe(
        0
      );
      await expect(page.locator('#captcha-box')).toHaveValue('');

      // Expanding Educational tabular row auto-detects and auto-fills Institute/Major/Degree.
      await page.locator('#add-edu-btn').click();
      await expect(page.locator('#edu-school')).toHaveValue('National Institute', { timeout: 5000 });
      await expect(page.locator('#edu-major')).toHaveValue('Computer Science');
      await expect(page.locator('#edu-degree')).toHaveValue('B.Tech');
      console.log(JSON.stringify({ fixture: 'zoho-recruit-e2e', passed: true }));
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('Phase D: Google Forms ARIA radio/checkbox/listbox, multi-section Next, manual Add file', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(GOOGLE_FORM_FIXTURE_HTML);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as any).port}/forms/d/e/sample/viewform`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedProfile(worker);
      const page = await context.newPage();
      await page.goto(url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(page.locator('#gf-name')).toHaveValue('Ada Lovelace', { timeout: 5000 });
      await expect(page.locator('#gf-email')).toHaveValue('ada@example.test');
      await expect(page.locator('[role="radio"][aria-label="Remote"]')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('#gf-listbox [role="option"][aria-selected="true"]')).toHaveText('Immediate');

      await panel.getByLabel('Why do you want to join?', { exact: true }).fill('I enjoy backend engineering.');
      await expect(page.locator('#gf-why')).toHaveValue('I enjoy backend engineering.');

      await page.locator('#gf-next').click();
      await expect(panel.locator('#scan-results')).toContainText('Resume (PDF via Drive)', { timeout: 5000 });
      await expect(panel.getByRole('button', { name: 'Download', exact: true })).toBeVisible();
      await expect(page.locator('#gf-port')).toHaveValue('https://ada.example.test', { timeout: 5000 });
      console.log(JSON.stringify({ fixture: 'google-forms-e2e', passed: true }));
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('Phase D: Webflow Cognivance-style 2-slide form with sibling labels, Turnstile & hidden file upload', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(WEBFLOW_FIXTURE_HTML);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as any).port}/application-form`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedProfile(worker);
      const page = await context.newPage();
      await page.goto(url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(page.locator('#fn')).toHaveValue('Ada', { timeout: 5000 });
      await expect(page.locator('#ln')).toHaveValue('Lovelace');
      await expect(page.locator('#em')).toHaveValue('ada@example.test');
      await expect(page.locator('#ph')).toHaveValue('+91 9876543210');
      await expect(page.locator('#addr')).toHaveValue('Jabalpur, MP, India');
      await expect(page.locator('#pos')).toHaveValue('');

      // Advance slide to reveal Resume & Cover Letter file inputs (auto-filled when active).
      await page.locator('#wf-next').click();
      await expect
        .poll(() => page.locator('#wf-resume').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || ''), {
          timeout: 5000
        })
        .toBe('Candidate_Resume.pdf');
      expect(await page.locator('#wf-cl').evaluate((el: HTMLInputElement) => el.files?.length || 0)).toBe(0);
      await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue('');
      console.log(JSON.stringify({ fixture: 'webflow-cognivance-e2e', passed: true }));
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

test.describe('Select2 and international contact fields', () => {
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
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/job`;

    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, diagnostics: true });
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
              education: [
                {
                  institution: 'JEC',
                  degree: 'B.Tech',
                  specialization: 'Computer Science',
                  graduationYear: '2026'
                }
              ],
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
          () =>
            page
              .locator('#skills-select')
              .evaluate((el: HTMLSelectElement) => Array.from(el.selectedOptions).map((o) => o.value)),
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

      // Dependent dropdown auto-syncs immediately after choosing parent Source Category.
      await panel.getByLabel('Source Category').selectOption('Job Board');
      await expect(page.locator('#src-cat')).toHaveValue('Job Board', { timeout: 5000 });
      await expect(panel.getByLabel('How did you hear about us?').locator('option')).toContainText([
        'Choose an option',
        'LinkedIn',
        'Indeed'
      ]);

      // Turning on Developer mode in Profile → Settings reveals Developer diagnostics.
      await panel.locator('#open-profile-btn').click();
      await panel.locator('#nav-settings').click();
      await panel.locator('#advanced-diagnostics-wrap > summary').click();
      await panel.locator('#setting-devmode').check();
      await panel.locator('#back-to-app-btn').click();
      await expect(panel.locator('#diagnostics-panel')).toBeVisible();

      console.log(JSON.stringify({ fixture: 'harman-select2-e2e', passed: true }));
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

test.describe('bidirectional', () => {
  function profile() {
    return {
      version: 1,
      onboardingStarted: true,
      documents: [],
      projects: [],
      knowledge: {
        name: 'Taylor Brooks',
        firstName: 'Taylor',
        lastName: 'Brooks',
        email: 'taylor.brooks@example.test',
        phone: '+1 555 019 2233',
        location: { country: 'United States', state: 'Texas', city: 'Austin', postalCode: '78701', street: '' },
        links: [{ type: 'Portfolio', url: 'https://taylor.example.test' }],
        education: [
          {
            institution: 'Central University',
            degree: 'B.S.',
            specialization: 'CS',
            startYear: '2022',
            graduationYear: '2026',
            grade: '3.9',
            notes: ''
          }
        ],
        experience: [],
        skills: ['TypeScript', 'React'],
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
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    return {
      url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`,
      close: () => new Promise<void>((r) => server.close(() => r()))
    };
  }

  test('bidirectional sync: grouping, real controls, option matching, partial/clear/dynamic states & file recognition', async () => {
    const html = `<!doctype html><html><head><title>BiSync Form</title></head><body>
      <main>
        <h1>Application Form</h1>
        <form id="f">
          <!-- Existing user value: must be recognized in Completed and NOT overwritten -->
          <div><label for="email">Email *</label><input id="email" type="email" value="existing@example.test" required></div>

          <!-- Text question for website <-> panel live sync -->
          <div><label for="headline">Short headline *</label><input id="headline" type="text" required></div>

          <!-- Semantic option match must prefer Bachelor of Science over Other -->
          <fieldset>
            <legend>Highest degree *</legend>
            <label><input type="radio" name="deg" value="Bachelor of Science"> Bachelor of Science</label>
            <label><input type="radio" name="deg" value="Master of Science"> Master of Science</label>
            <label><input type="radio" name="deg" value="Other"> Other</label>
          </fieldset>

          <!-- Ungrouped checkbox question inside plain DIV (no fieldset) with min/max limits -->
          <div class="q-plain">
            <h3>Preferred tracks</h3>
            <p class="help">Choose 1 to 2 options.</p>
            <label><input type="checkbox" value="Backend"> Backend</label>
            <label><input type="checkbox" value="Frontend"> Frontend</label>
            <label><input type="checkbox" value="Data"> Data</label>
          </div>

          <!-- Single checkbox: must render as checkbox, NOT Yes/No select -->
          <div>
            <label><input id="notify" type="checkbox"> Send status updates</label>
          </div>

          <!-- Conditional question toggled by radio selection -->
          <fieldset>
            <legend>Need equipment?</legend>
            <label><input type="radio" name="eq" value="Yes" onchange="document.getElementById('eq-wrap').style.display='block'"> Yes</label>
            <label><input type="radio" name="eq" value="No" onchange="document.getElementById('eq-wrap').style.display='none'"> No</label>
          </fieldset>
          <div id="eq-wrap" style="display:none">
            <label for="eq-detail">Equipment needed *</label>
            <input id="eq-detail" type="text" required>
          </div>

          <!-- Existing file upload recognized as completed -->
          <div>
            <label for="cv">Resume PDF *</label>
            <input id="cv" type="file" accept=".pdf">
          </div>

          <!-- Unsupported custom control -->
          <div>
            <span id="cust-lbl">Custom widget</span>
            <div role="listbox" aria-labelledby="cust-lbl"><div role="option">Alpha</div></div>
          </div>
        </form>
      </main>
    </body></html>`;

    const srv = await serverFor(html);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async (p) => {
        await chrome.storage.local.set({
          candidate: p,
          applypilotSettings: { autoFillEnabled: true, developerMode: false }
        });
      }, profile());

      const site = await context.newPage();
      await site.goto(srv.url);
      // Attach an existing file directly on the page before opening the side panel.
      await site
        .locator('#cv')
        .setInputFiles({ name: 'taylor-cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });

      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      // 1. Existing user value preserved & semantic match prefers Bachelor of Science over Other
      await expect(site.locator('#email')).toHaveValue('existing@example.test');
      await expect(site.locator('input[name="deg"][value="Bachelor of Science"]')).toBeChecked({ timeout: 5000 });
      await expect(site.locator('input[name="deg"][value="Other"]')).not.toBeChecked();

      // 2. Existing upload & completed items recognized in Completed fields
      const completed = panel.locator('#completed-section');
      await expect(completed).toContainText('Completed fields');
      await completed.locator('> summary').click();
      await expect(completed).toContainText('existing@example.test');
      await expect(completed).toContainText('Bachelor of Science');
      await expect(completed).toContainText('taylor-cv.pdf');

      // 3. Checkbox group inside plain DIV renders as ONE logical question with real checkboxes & limits
      const optDetails = panel.locator('details', { hasText: /Optional questions/i });
      if (await optDetails.count()) await optDetails.locator('> summary').click();
      const tracksGroup = panel.getByRole('group', { name: 'Preferred tracks' });
      await expect(tracksGroup).toBeVisible();
      await expect(tracksGroup.locator('input[type="checkbox"]')).toHaveCount(3);
      await expect(panel.locator('.ui-q-card', { hasText: 'Preferred tracks' })).toContainText('Select 1–2');

      // 4. Single checkbox renders as real checkbox (NOT Yes/No <select>)
      const singleCb = panel.getByLabel('Send status updates');
      await expect(singleCb).toHaveAttribute('type', 'checkbox');

      // 5. Side panel -> Website sync for checkbox-group & maxSelect enforcement
      await tracksGroup.getByLabel('Backend').check();
      await expect(site.locator('.q-plain input[value="Backend"]')).toBeChecked({ timeout: 5000 });
      await tracksGroup.getByLabel('Frontend').check();
      await expect(site.locator('.q-plain input[value="Frontend"]')).toBeChecked({ timeout: 5000 });
      // Now it moves to Completed fields with real selected values
      if (!(await completed.evaluate((el) => (el as HTMLDetailsElement).open)))
        await completed.locator('> summary').click();
      await expect(completed).toContainText('Backend, Frontend');

      // 6. Website -> Side panel manual fill removes question from unresolved without manual Rescan
      await expect(panel.getByLabel('Short headline')).toBeVisible();
      await site.locator('#headline').fill('Systems Engineer');
      await expect(panel.locator('.ui-q-card', { hasText: 'Short headline' })).toHaveCount(0, { timeout: 5000 });
      if (!(await completed.evaluate((el) => (el as HTMLDetailsElement).open)))
        await completed.locator('> summary').click();
      await expect(completed).toContainText('Systems Engineer');

      // 7. Clearing answer on website immediately returns question to unresolved section
      await site.locator('#headline').fill('');
      await expect(panel.getByLabel('Short headline')).toBeVisible({ timeout: 5000 });

      // 8. Conditional question appears when radio selected on website and disappears when hidden
      await site.locator('input[name="eq"][value="Yes"]').check();
      await expect(panel.getByLabel('Equipment needed')).toBeVisible({ timeout: 5000 });
      await site.locator('input[name="eq"][value="No"]').check();
      await expect(panel.getByLabel('Equipment needed')).toHaveCount(0, { timeout: 5000 });

      // 9. Unsupported control stays unanswered (no bad fill)
      await expect(site.locator('[role="listbox"] [aria-selected="true"]')).toHaveCount(0);
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });
});
