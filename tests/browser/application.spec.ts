import { type FixtureStorage, launchTestExtension } from './ext-helper';
import http from 'node:http';
import { expect, test } from '@playwright/test';
import { data } from '../curated/materialize';

test.describe('workflow', () => {
  function startServer(html: string): Promise<{ url: string; close: () => Promise<void> }> {
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(html);
    });
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        resolve({
          url: `http://127.0.0.1:${addr.port}/`,
          close: () => new Promise<void>((r) => server.close(() => r()))
        });
      });
    });
  }

  async function seedCandidate(worker: { evaluate: (fn: () => Promise<void>) => Promise<void> }) {
    await worker.evaluate(async () => {
      await chrome.storage.local.set({
        candidate: {
          version: 1,
          onboardingStarted: true,
          knowledge: {
            name: 'Asha Rao',
            firstName: 'Asha',
            lastName: 'Rao',
            email: 'asha.rao@example.test',
            phone: '+91 9876543210',
            location: { city: 'Bengaluru', state: 'Karnataka', country: 'India' },
            skills: ['TypeScript', 'PostgreSQL'],
            education: [],
            experience: [],
            links: [{ type: 'Portfolio', url: 'https://asha.example.test' }],
            projects: [],
            achievements: [],
            preferences: {},
            provenance: {
              name: { origin: 'user-reviewed' },
              email: { origin: 'user-reviewed' },
              phone: { origin: 'user-reviewed' },
              'links.0': { origin: 'user-reviewed' }
            },
            legacy: {}
          },
          documents: [],
          projects: []
        }
      });
    });
  }

  const MULTI_STEP_MODAL_HTML = `<!doctype html>
  <html lang="en">
  <head><meta charset="utf-8"><title>Senior Engineer — Unknown Corp</title></head>
  <body>
    <!-- Background chrome noise that MUST be ignored when active dialog exists -->
    <header>
      <form role="search"><label for="site-q">Search jobs</label><input id="site-q" type="search"></form>
    </header>
    <footer>
      <form id="newsletter"><label for="nl-email">Newsletter email</label><input id="nl-email" type="email"></form>
    </footer>

    <!-- Active application modal with 2 steps, generic ARIA combobox, contenteditable, validation & submission verification -->
    <dialog open id="app-dialog" aria-labelledby="dlg-title">
      <h1 id="dlg-title">Senior Engineer at Unknown Corp</h1>
      <div id="step-1">
        <form id="f-step1" novalidate>
          <div>
            <label for="s1-name">Full name *</label>
            <input id="s1-name" type="text" required>
          </div>
          <div>
            <label for="s1-email">Email address *</label>
            <input id="s1-email" type="email" required>
          </div>
          <div>
            <label for="s1-why">Why are you interested? *</label>
            <input id="s1-why" type="text" required>
            <div id="s1-why-err" role="alert" style="display:none; color:red;">Why are you interested is required.</div>
          </div>
          <div>
            <label id="cb-lbl">Preferred work mode</label>
            <div id="mode-cb" role="combobox" aria-labelledby="cb-lbl" aria-controls="mode-list" aria-expanded="false" tabindex="0">Choose an option</div>
            <ul id="mode-list" role="listbox" style="display:none;">
              <li role="option" data-value="Remote">Remote</li>
              <li role="option" data-value="Hybrid">Hybrid</li>
            </ul>
          </div>
          <div>
            <label id="ce-lbl">Short note</label>
            <div id="note-ce" contenteditable="true" aria-labelledby="ce-lbl" style="min-height:36px; border:1px solid #999;"></div>
          </div>
          <div>
            <button type="button" id="btn-back-1" disabled>Back</button>
            <button type="button" id="btn-continue-1">Continue</button>
          </div>
        </form>
      </div>

      <div id="step-2" style="display:none;">
        <form id="f-step2" novalidate>
          <div>
            <label for="s2-portfolio">Portfolio URL</label>
            <input id="s2-portfolio" type="url">
          </div>
          <div>
            <label><input id="s2-consent" type="checkbox" required> I agree to the privacy policy *</label>
          </div>
          <div>
            <button type="button" id="btn-prev-2">Previous</button>
            <button type="submit" id="btn-submit-2">Submit Application</button>
          </div>
        </form>
      </div>

      <div id="step-done" style="display:none;">
        <h2>Application submitted successfully</h2>
        <p>Thank you for applying to Unknown Corp. Reference number: APP-2026-9841</p>
      </div>
    </dialog>

    <script>
      const cb = document.getElementById('mode-cb');
      const list = document.getElementById('mode-list');
      cb.addEventListener('click', () => {
        const open = list.style.display === 'none';
        list.style.display = open ? 'block' : 'none';
        cb.setAttribute('aria-expanded', String(open));
      });
      list.querySelectorAll('[role="option"]').forEach(opt => {
        opt.addEventListener('click', () => {
          list.querySelectorAll('[role="option"]').forEach(o => o.setAttribute('aria-selected', 'false'));
          opt.setAttribute('aria-selected', 'true');
          cb.textContent = opt.textContent;
          list.style.display = 'none';
          cb.setAttribute('aria-expanded', 'false');
        });
      });

      document.getElementById('btn-continue-1').addEventListener('click', () => {
        const why = document.getElementById('s1-why');
        const err = document.getElementById('s1-why-err');
        if (!why.value.trim()) {
          why.setAttribute('aria-invalid', 'true');
          why.setAttribute('aria-errormessage', 's1-why-err');
          err.style.display = 'block';
          return;
        }
        why.removeAttribute('aria-invalid');
        err.style.display = 'none';
        document.getElementById('step-1').style.display = 'none';
        document.getElementById('step-2').style.display = 'block';
      });

      document.getElementById('btn-prev-2').addEventListener('click', () => {
        document.getElementById('step-2').style.display = 'none';
        document.getElementById('step-1').style.display = 'block';
      });

      document.getElementById('f-step2').addEventListener('submit', e => {
        e.preventDefault();
        document.getElementById('step-2').style.display = 'none';
        document.getElementById('step-done').style.display = 'block';
      });
    </script>
  </body>
  </html>`;

  test('Settings follows revoked and restored site access without closing the panel', async () => {
    const srv = await startServer(MULTI_STEP_MODAL_HTML);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedCandidate(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.addInitScript(() => {
        let granted = true;
        const host = 'http://127.0.0.1/*';
        type Listener = (permissions: chrome.permissions.Permissions) => void;
        const added: Listener[] = [],
          removed: Listener[] = [];
        chrome.permissions.onRemoved.addListener = (fn) => {
          removed.push(fn);
        };
        chrome.permissions.onAdded.addListener = (fn) => {
          added.push(fn);
        };
        chrome.permissions.contains = async () => granted;
        chrome.permissions.request = async (req) => {
          if (req.origins?.length !== 1 || req.origins[0] !== host) throw Error('Unexpected permission request');
          granted = true;
          added.forEach((fn) => fn({ origins: [host] }));
          return true;
        };
        window.addEventListener('test-revoke', () => {
          granted = false;
          removed.forEach((fn) => fn({ origins: [host] }));
        });
      });
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(site.locator('#s1-name')).toHaveValue('Asha Rao');
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#site-access')).toHaveText('Granted');
      await expect(panel.locator('#site-request')).toBeHidden();
      await panel.evaluate(() => window.dispatchEvent(new Event('test-revoke')));
      await expect(panel.locator('#site-access')).toHaveText('Not granted');
      await panel.locator('#site-request').click();
      await expect(panel.locator('#site-access')).toHaveText('Granted');
      await expect(panel.locator('#site-request')).toBeHidden();
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('one-click activation, compact header and profile round-trip', async () => {
    const srv = await startServer(MULTI_STEP_MODAL_HTML);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedCandidate(worker);
      const site = await context.newPage();
      await site.goto(srv.url);

      // Opening the panel immediately activates scanning without an intermediate Start Scan click.
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      // Old large tabs must be gone.
      await expect(panel.getByRole('button', { name: 'This application', exact: true })).toHaveCount(0);
      await expect(panel.getByRole('button', { name: 'Profile', exact: true })).toHaveCount(1);

      // Current compact header keeps profile and collapse controls.
      const ids = await panel.locator('.header-actions button').evaluateAll((btns) => btns.map((b) => b.id));
      expect(ids).toEqual(['open-profile-btn', 'nav-settings', 'collapse-panel-btn', 'open-full-view']);

      await expect(panel.locator('#workspace-nav')).toBeHidden();
      await panel.locator('#collapse-panel-btn').click();
      await expect(panel.locator('#detect-section')).toBeHidden();
      await panel.locator('#minimized-expand-btn').click();
      await expect(panel.locator('#detect-section')).toBeVisible();
      // Automatic safe autofill completes immediately upon activation (zero Start Scan click!).
      await expect(site.locator('#s1-name')).toHaveValue('Asha Rao', { timeout: 6000 });
      await expect(site.locator('#s1-email')).toHaveValue('asha.rao@example.test');

      // Background search and newsletter noise must NOT be extracted.
      await expect(panel.locator('#scan-results')).not.toContainText('Search jobs');
      await expect(panel.locator('#scan-results')).not.toContainText('Newsletter email');

      // Profile round-trip preserves active session & questions.
      await panel.locator('#open-profile-btn').click();
      await expect(panel.locator('#profile-section')).toBeVisible();
      await panel.getByText('Location (optional)', { exact: true }).click();
      await expect(panel.getByLabel('City', { exact: true })).toHaveValue('Bengaluru');
      await panel.getByLabel('City', { exact: true }).fill('Fictional Harbor');
      await panel.locator('#save-profile-btn').click();
      await expect.poll(() => worker.evaluate(async () =>
        (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.knowledge.location.city
      )).toBe('Fictional Harbor');
      await panel.locator('#back-to-app-btn').click();
      await expect(panel.locator('#detect-section')).toBeVisible();
      await expect(panel.locator('#action-primary-btn')).toHaveText('Continue');
      await panel.setViewportSize({ width: 360, height: 760 });
      await panel.screenshot({ path: '/tmp/applyzen-compact.png' });
      await panel.locator('#nav-settings').click();
      await panel.locator('#back-to-app-btn').click();
      await expect(panel.locator('#action-primary-btn')).toHaveText('Continue');
      const opened = context.waitForEvent('page');
      await panel.locator('#open-full-view').click();
      const full = await opened;
      await full.setViewportSize({ width: 1220, height: 800 });
      await expect(full).toHaveURL(/view=full&tabId=\d+/);
      await expect(full.locator('#action-primary-btn')).toHaveText('Continue');
      await expect(full.locator('#completed-section')).toBeVisible();
      await full.screenshot({ path: '/tmp/applyzen-full.png' });
      await full.locator('#nav-settings').click();
      await expect(full.locator('#site-access')).toHaveText('Granted');
      await full.screenshot({ path: '/tmp/applyzen-full-settings.png', fullPage: true });
      await full.locator('#open-profile-btn').click();
      await full.screenshot({ path: '/tmp/applyzen-full-profile.png', fullPage: true });
      for (const width of [320, 380, 820, 1220]) {
        await full.setViewportSize({ width, height: 780 });
        for (const control of ['#nav-settings', '#open-profile-btn', '#back-to-app-btn']) {
          await full.locator(control).click();
          expect(
            await full.evaluate(() =>
              [...document.querySelectorAll('button:not([hidden]), input, select, textarea, summary')].every(
                (node) => {
                  const rect = node.getBoundingClientRect();
                  return !rect.width || (rect.left >= -1 && rect.right <= innerWidth + 1);
                }
              )
            )
          ).toBe(true);
        }
      }
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('multi-step modal workflow: validation error, Continue auto-rescan, confirmation & verified submission', async () => {
    const srv = await startServer(MULTI_STEP_MODAL_HTML);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedCandidate(worker);
      const site = await context.newPage();
      await site.goto(srv.url);

      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(site.locator('#s1-name')).toHaveValue('Asha Rao', { timeout: 6000 });
      await expect(panel.locator('#action-primary-btn')).toHaveText('Continue');

      // Generic ARIA combobox & contenteditable fill works via capability-based adapters.
      await panel
        .locator('details', { hasText: /Optional questions/i })
        .locator('> summary')
        .click();
      await panel.getByRole('button', { name: 'Preferred work mode' }).click();
      await expect(site.locator('#mode-cb')).toBeFocused();
      await site.locator('#mode-cb').click();
      await site.getByRole('option', { name: 'Remote' }).click();
      await expect(site.locator('#mode-cb')).toHaveText('Remote', { timeout: 5000 });

      const optDetails2 = panel.locator('details', { hasText: /Optional questions/i });
      if ((await optDetails2.count()) && !(await optDetails2.evaluate((el) => (el as HTMLDetailsElement).open)))
        await optDetails2.locator('> summary').click();
      await panel.getByRole('button', { name: 'Short note' }).click();
      await site.locator('#note-ce').fill('Excited to build great software.');
      await expect(site.locator('#note-ce')).toHaveText('Excited to build great software.', { timeout: 5000 });

      // Click Continue while required field is empty -> validation error MUST surface without advancing!
      await panel.locator('#action-primary-btn').click();
      await expect(panel.locator('#scan-results')).toContainText(
        /Please fill in this field|Why are you interested is required/i,
        { timeout: 5000 }
      );
      await expect(site.locator('#step-1')).toBeVisible();
      await expect(site.locator('#step-2')).toBeHidden();

      // Fill the invalid field and retry Continue -> advances to Step 2 and auto-scans + auto-fills Portfolio!
      await panel.getByRole('button', { name: 'Why are you interested?' }).click();
      await site.locator('#s1-why').fill('Strong engineering culture.');
      await expect(site.locator('#s1-why')).toHaveValue('Strong engineering culture.');

      await panel.locator('#action-primary-btn').click();
      await expect(site.locator('#step-2')).toBeVisible({ timeout: 5000 });
      await expect(site.locator('#s2-portfolio')).toHaveValue('https://asha.example.test', { timeout: 6000 });

      // Consent checkbox must NEVER be auto-checked.
      await expect(site.locator('#s2-consent')).not.toBeChecked();

      // Footer updates dynamically to Previous + Submit Application.
      await expect(panel.locator('#action-back-btn')).toHaveText('Previous');
      await expect(panel.locator('#action-primary-btn')).toHaveText('Submit Application on website');

      // Clicking Submit Application opens confirmation drawer — MUST NOT submit yet!
      await panel.locator('#action-primary-btn').click();
      await expect(panel.locator('#confirm-submit-btn')).toHaveCount(0);
      await expect(site.locator('#step-done')).toBeHidden();

      // User explicitly confirms submission -> verifies confirmation text & reference number APP-2026-9841!
      await site.getByRole('button', { name: 'Submit Application', exact: true }).click();
      await expect(panel.locator('#submitted-card')).toContainText('Application submitted successfully', {
        timeout: 6000
      });
      await expect(panel.locator('#submitted-card')).toContainText('APP-2026-9841');

      // Compact local application history recorded (no passwords/raw HTML).
      const history = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('applypilotHistory')).applypilotHistory
      );
      expect(history).toHaveLength(1);
      expect(history[0].referenceNumber).toBe('APP-2026-9841');
      expect(history[0].status).toBe('verified');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('keeps implicit submit buttons and Review and submit on the website', async () => {
    const srv = await startServer(`<h1>Engineer application</h1>
      <form id="application" onsubmit="event.preventDefault(); document.body.dataset.submitted = 'yes'">
        <label>Full name<input id="candidate-name"></label>
        <button>Continue</button>
        <button type="button" onclick="this.form.requestSubmit()">Review and submit</button>
      </form>`);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedCandidate(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(site.locator('#candidate-name')).toHaveValue('Asha Rao');
      await expect(panel.locator('#action-primary-btn')).toHaveText('Review and submit on website');
      await panel.locator('#action-primary-btn').click();
      await expect(site.getByRole('button', { name: 'Review and submit' })).toBeFocused();
      await expect(site.locator('body')).not.toHaveAttribute('data-submitted', 'yes');
      await site.getByRole('button', { name: 'Continue' }).click();
      await expect(site.locator('body')).toHaveAttribute('data-submitted', 'yes');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('unconfirmed submission never claims success when confirmation text is absent', async () => {
    const html = `<!doctype html><html><head><title>Silent Submit</title></head><body>
      <form id="f"><label>Full name<input id="n" type="text"></label><button type="submit">Submit</button></form>
      <div id="after" style="display:none;"><p>Done.</p></div>
      <script>document.getElementById('f').addEventListener('submit', e => { e.preventDefault(); e.target.style.display='none'; document.getElementById('after').style.display='block'; });</script>
    </body></html>`;
    const srv = await startServer(html);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedCandidate(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(site.locator('#n')).toHaveValue('Asha Rao', { timeout: 6000 });
      await panel.locator('#action-primary-btn').click();
      await site.getByRole('button', { name: 'Submit', exact: true }).click();
      await expect(panel.locator('#unconfirmed-card')).toContainText('Submission status unconfirmed', {
        timeout: 6000
      });
      await expect(panel.locator('#submitted-card')).toHaveCount(0);
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('held-out multilingual unseen form (French buttons & confirmation) in Brave', async () => {
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Candidature Développeur</title></head><body>
      <div id="s1"><form id="f1">
        <label for="fr-name">Nom complet</label><input id="fr-name" type="text">
        <button type="button" id="fr-next">Suivant</button>
      </form></div>
      <div id="s2" style="display:none;"><form id="f2">
        <label for="fr-email">Email</label><input id="fr-email" type="email">
        <button type="button" id="fr-back">Précédent</button>
        <button type="submit" id="fr-sub">Soumettre la candidature</button>
      </form></div>
      <div id="s3" style="display:none;"><p>Votre candidature a été envoyée avec succès.</p></div>
      <script>
        document.getElementById('fr-next').onclick = () => { document.getElementById('s1').style.display='none'; document.getElementById('s2').style.display='block'; };
        document.getElementById('fr-back').onclick = () => { document.getElementById('s2').style.display='none'; document.getElementById('s1').style.display='block'; };
        document.getElementById('f2').onsubmit = e => { e.preventDefault(); document.getElementById('s2').style.display='none'; document.getElementById('s3').style.display='block'; };
      </script>
    </body></html>`;
    const srv = await startServer(html);
    const { context, cleanup } = await launchTestExtension({ brave: true, grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedCandidate(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(panel.locator('#action-primary-btn')).toHaveText('Suivant', { timeout: 6000 });
      await panel.locator('#action-primary-btn').click();
      await expect(site.locator('#fr-email')).toHaveValue('asha.rao@example.test', { timeout: 6000 });
      await expect(panel.locator('#action-back-btn')).toHaveText('Précédent');
      await expect(panel.locator('#action-primary-btn')).toHaveText('Soumettre la candidature on website');
      await panel.locator('#action-primary-btn').click();
      await site.getByRole('button', { name: 'Soumettre la candidature', exact: true }).click();
      await expect(panel.locator('#submitted-card')).toContainText('Application submitted successfully', {
        timeout: 6000
      });
      console.log(JSON.stringify({ fixture: 'held-out-french-brave', passed: true }));
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });
});

test.describe('learning', () => {
  test('manual resume link is reviewed after verified website submission and reused across wording', async () => {
    const server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        req.url === '/two'
          ? '<h1>Designer at Other</h1><form><label>Please provide your CV link<input id="resume" type="url"></label></form>'
          : '<h1>Engineer at First</h1><form id="form"><label>Your resume URL<input id="resume" type="url"></label><button type="submit">Submit application</button></form><script>document.querySelector("#form").onsubmit=e=>{e.preventDefault();document.body.innerHTML="<main><h1>Application submitted</h1><p>Thank you for applying</p></main>"}</script>'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: { name: 'Test User' },
            documents: [],
            projects: []
          }
        })
      );
      const site = await context.newPage();
      await site.goto(base + '/one');
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Your resume URL');
      await site.locator('#resume').fill('https://example.test/resume');
      await site.getByRole('button', { name: 'Submit application' }).click();
      await expect(panel.locator('#submitted-card')).toContainText('Would you like ApplyZen to remember', {
        timeout: 8000
      });
      await panel.getByRole('button', { name: 'Yes, remember' }).click();
      await expect(panel.locator('#submitted-card')).toHaveCount(0);
      await expect(panel.locator('#start-scan-btn')).toBeVisible();
      await expect(panel.locator('#status')).toContainText('Answers saved successfully.');
      const approved = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('approvedAnswers')).approvedAnswers
      );
      expect(Object.values(approved).some((a: any) => a.value === 'https://example.test/resume')).toBe(true);
      await site.goto(base + '/two');
      await panel.reload();
      await expect(site.locator('#resume')).toHaveValue('https://example.test/resume', { timeout: 8000 });
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('declining learning review returns to dashboard without saving unapproved answers', async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<h1>Engineer at First</h1><form id="form"><label>Portfolio URL<input id="portfolio" type="url"></label><button type="submit">Submit application</button></form><script>document.querySelector("#form").onsubmit=e=>{e.preventDefault();document.body.innerHTML="<main><h1>Application submitted</h1><p>Thank you for applying</p></main>"}</script>'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: { name: 'Test User' },
            documents: [],
            projects: []
          }
        })
      );
      const site = await context.newPage();
      await site.goto(base);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Portfolio URL');
      await site.locator('#portfolio').fill('https://decline.example.test');
      await site.getByRole('button', { name: 'Submit application' }).click();
      await expect(panel.locator('#submitted-card')).toBeVisible({ timeout: 8000 });
      await panel.getByRole('button', { name: 'Skip learning' }).click();
      await expect(panel.locator('#submitted-card')).toHaveCount(0);
      await expect(panel.locator('#start-scan-btn')).toBeVisible();
      const approved = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('approvedAnswers')).approvedAnswers || {}
      );
      expect(Object.values(approved)).toHaveLength(0);
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('Brave keeps the cream light palette despite a saved dark preference and dark system setting', async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end('<h1>Engineer at First</h1><form><label>Name<input></label></form>');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, brave: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          applypilotSettings: { theme: 'dark', autoFillEnabled: true, developerMode: false },
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: { name: 'Test User' },
            documents: [],
            projects: []
          }
        })
      );
      const site = await context.newPage();
      await site.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
      const panel = await context.newPage();
      await panel.emulateMedia({ colorScheme: 'dark' });
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      const colors = await panel.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const body = getComputedStyle(document.body);
        return {
          scheme: root.colorScheme,
          bg: body.backgroundColor,
          card: root.getPropertyValue('--surface').trim(),
          text: root.getPropertyValue('--text').trim(),
          button: root.getPropertyValue('--primary').trim(),
          buttonText: root.getPropertyValue('--on-primary').trim(),
          border: root.getPropertyValue('--border').trim()
        };
      });
      expect(colors).toEqual({
        scheme: 'light',
        bg: 'rgb(245, 241, 232)',
        card: '#FCFAF5',
        text: '#171717',
        button: '#171717',
        buttonText: '#FCFAF5',
        border: '#DED9CE'
      });
      await expect(panel.locator('#open-profile-btn')).toBeVisible({ timeout: 5000 });
      await panel.locator('#open-profile-btn').click();
      await expect(panel.locator('#nav-settings')).toBeVisible({ timeout: 5000 });
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#setting-theme')).toHaveCount(0);
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('a submit click cannot verify confirmation text that was already visible', async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<main><p>Application submitted</p><h1>Engineer at First</h1><form onsubmit="event.preventDefault()"><label>Resume URL<input id="resume"></label><button type="submit">Submit application</button></form></main>'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: { name: 'Test User' },
            documents: [],
            projects: []
          }
        })
      );
      const site = await context.newPage();
      await site.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Resume URL');
      await site.locator('#resume').fill('https://example.test/resume');
      await site.getByRole('button', { name: 'Submit application' }).click();
      await expect(panel.locator('#unconfirmed-card')).toBeVisible({ timeout: 6000 });
      await expect(panel.locator('#submitted-card')).toHaveCount(0);
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

test.describe('release fixes', () => {
  async function fixture(html: string) {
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
  async function seed(worker: any) {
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
            new File(['PDFRESUME'], 'Mira_Backend.pdf', { type: 'application/pdf' }),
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
              name: 'Mira_Backend.pdf',
              type: 'application/pdf',
              size: 9,
              hash: 'h',
              text: 'Resume',
              links: [],
              warnings: [],
              extractedAt: new Date().toISOString()
            }
          ],
          projects: [],
          knowledge: {
            name: 'Mira Example',
            email: 'mira@example.test',
            phone: '',
            location: { city: '', state: '', country: '' },
            links: [],
            skills: [],
            education: [],
            experience: [],
            projects: [],
            achievements: [],
            preferences: {},
            provenance: { name: { origin: 'user-provided' } },
            legacy: {}
          }
        }
      });
    });
  }

  test('AP-391/AP-441 native and wrapped uploads attach a permitted original', async () => {
    const srv = await fixture(
      '<h1>Engineer application</h1><form><div role="listitem"><div role="heading">Resume *</div><div class="w-file-upload"><input id="resume" type="file" accept="application/pdf" required style="opacity:0;width:1px;height:30px"><label for="resume">Upload File</label></div></div></form>'
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect
        .poll(() => site.locator('#resume').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || ''), {
          timeout: 8000
        })
        .toBe('Mira_Backend.pdf');
      const original = await site.locator('#resume').evaluate((el: HTMLInputElement) => el.files?.[0]?.name);
      await panel.locator('#rescan-btn').click();
      await expect
        .poll(() => site.locator('#resume').evaluate((el: HTMLInputElement) => el.files?.[0]?.name))
        .toBe(original);
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('visible drop area uses the newest compatible available original and verifies the input events', async () => {
    const srv = await fixture(
      '<h1>Job application</h1><form><div data-dropzone><label>Upload resume<input id="cv" type="file" style="display:none" data-max-size="16" accept=".pdf"></label><div hidden class="upload-error">Upload rejected</div><div role="alert"></div><div role="progressbar" hidden></div></div></form>'
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      await worker.evaluate(async () => {
        const { candidate } = await chrome.storage.local.get<{
          candidate: { documents: Array<{ id: string; name: string; size: number }> };
        }>('candidate');
        candidate.documents.push(
          { id: 'missing', name: 'missing.pdf', size: 10 },
          { id: 'large', name: 'large.pdf', size: 1000 }
        );
        await chrome.storage.local.set({ candidate });
      });
      const site = await context.newPage();
      await site.goto(srv.url);
      await site.evaluate(() => {
        for (const type of ['input', 'change'])
          document.addEventListener(
            type,
            () => (document.body.dataset.events = (document.body.dataset.events || '') + type)
          );
      });
      const panel = await context.newPage();
      await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
      await expect(site.locator('body')).toHaveAttribute('data-events', 'inputchange');
      expect(await site.locator('#cv').evaluate((input: HTMLInputElement) => input.files?.[0]?.text())).toBe(
        'PDFRESUME'
      );
      await expect(panel.locator('.ui-resume-card')).toContainText('Mira_Backend.pdf · Waiting for website confirmation');
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#site-access')).toHaveText('Granted');
      await expect(panel.locator('#site-request')).toBeHidden();
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('AP-447 an existing attachment is preserved', async () => {
    const srv = await fixture(
      '<h1>Engineer application</h1><form><label>Resume *<input id="resume" type="file" accept="application/pdf" required></label></form>'
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      await site
        .locator('#resume')
        .setInputFiles({ name: 'Existing.pdf', mimeType: 'application/pdf', buffer: Buffer.from('EXISTING') });
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('done');
      expect(await site.locator('#resume').evaluate((el: HTMLInputElement) => el.files?.[0]?.name)).toBe(
        'Existing.pdf'
      );
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('file type and size restrictions leave an incompatible original unattached', async () => {
    const srv = await fixture(
      '<h1>Engineer application</h1><form><div role="listitem"><div role="heading">Profile image *</div><input id="type" type="file" accept="image/png" required></div><div role="listitem"><div role="heading">Resume *</div><input id="size" type="file" accept="application/pdf" data-max-size="2" required></div></form>'
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('left');
      expect(await site.locator('#type').evaluate((el: HTMLInputElement) => el.files?.length || 0)).toBe(0);
      expect(await site.locator('#size').evaluate((el: HTMLInputElement) => el.files?.length || 0)).toBe(0);
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('AP-442 Google Forms-style protected Add file remains required and exact date question is preserved', async () => {
    const srv = await fixture(
      '<h1>Engineer application</h1><form><div role="listitem"><div role="heading" id="join">What is your expected date of joining?</div><input id="date" type="date" aria-label="Availability"></div><div role="listitem"><div role="heading">Resume (PDF via Drive) *</div><div role="button" id="add">Add file</div><span class="vnumgf">Required</span></div><button type="submit">Submit application</button></form>'
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('What is your expected date of joining?');
      await site.locator('#date').fill('2027-01-01');
      await expect(panel.locator('#scan-results')).toContainText('1 left');
      await expect(panel.locator('#scan-results')).toContainText('Required · No associated file input or drop area was found. Open the website upload control.');
      await expect(panel.getByRole('button', { name: 'Attach resume' })).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Download' })).toBeVisible();
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('AP-443/AP-444 upload rejection and validation failure cannot open learning review', async () => {
    const srv = await fixture(
      '<h1>Engineer application</h1><form id="form"><div role="listitem"><div role="heading">Resume *</div><input id="resume" type="file" accept="application/pdf" required><div id="error" role="alert" hidden>Upload failed</div></div><label>Why this role?<textarea id="why" required></textarea></label><button type="submit">Submit application</button></form><script>document.querySelector("#resume").onchange=e=>{setTimeout(()=>{e.target.value="";document.querySelector("#error").hidden=false},50)};document.querySelector("#form").onsubmit=e=>{e.preventDefault();document.body.insertAdjacentHTML("beforeend","<p role=alert>Please upload a resume</p>")}</script>'
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(site.locator('#resume')).toHaveJSProperty('value', '', { timeout: 5000 });
      await site.locator('#why').fill('I enjoy engineering.');
      await site.getByRole('button', { name: 'Submit application' }).click();
      await expect(panel.locator('#submitted-card')).toHaveCount(0);
      await expect(panel.locator('#scan-results')).toContainText('left');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('accessible upload dialog accepts the saved original after explicit Attach action', async () => {
    const srv = await fixture(
      '<h1>Engineer application</h1><form><div role="listitem"><div role="heading">Resume *</div><button type="button" id="add">Add file</button><span class="vnumgf">Required</span></div></form><script>document.querySelector("#add").onclick=()=>{const d=document.createElement("div");d.setAttribute("role","dialog");d.innerHTML="<input id=picker type=file accept=application/pdf>";document.body.append(d);d.querySelector("input").onchange=e=>{const receipt=document.createElement("span");receipt.className="uploaded-file";receipt.textContent=e.target.files[0].name;document.querySelector("[role=listitem]").append(receipt)}};</script>'
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await panel.getByRole('button', { name: 'Attach resume' }).click();
      await expect
        .poll(() => site.locator('#picker').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || ''), {
          timeout: 5000
        })
        .toBe('Mira_Backend.pdf');
      await expect(site.locator('.uploaded-file')).toHaveText('Mira_Backend.pdf');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('permitted dropzone receives the saved original and shows a page receipt', async () => {
    const srv = await fixture(
      '<h1>Engineer application</h1><form><div role="listitem"><div role="heading">Resume *</div><div class="dropzone" data-accept="application/pdf" ondrop="event.preventDefault();const f=event.dataTransfer.files[0];this.insertAdjacentHTML(\'beforeend\',\'<span class=uploaded-file>\'+f.name+\'</span>\')"><button type="button">Add file</button></div><span class="vnumgf">Required</span></div></form>'
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(site.locator('.uploaded-file')).toHaveText('Mira_Backend.pdf');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('direct website submission across a same-origin page transition retains learning until verified confirmation', async () => {
    const server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        req.url === '/thanks'
          ? '<main><h1>Application submitted</h1><p>Thank you for applying</p></main>'
          : '<h1>Engineer application</h1><form><label>Portfolio URL<input id="answer" type="url"></label><button type="button" id="submit">Submit application</button></form><script>document.querySelector("#submit").onclick=()=>location.href="/thanks"</script>'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seed(worker);
      const site = await context.newPage();
      await site.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/apply`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await site.locator('#answer').fill('https://mira.example.test');
      await site.locator('#submit').click();
      await expect(panel.locator('#submitted-card')).toContainText('Application submitted successfully', {
        timeout: 8000
      });
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('curated file and submission cases remain mapped to independent browser oracles', () => {
    for (const id of ['AP-391', 'AP-441', 'AP-442', 'AP-443', 'AP-444', 'AP-447'])
      expect(data.cases.some((c) => c.id === id)).toBe(true);
  });
});

test.describe('Scoped answer reuse', () => {
  test('Phase 4: application-scoped answer memory, stale fill rejection and same-URL identity reset', async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<h1>Engineer at Acme</h1><form><label>Full name<input id="name"></label><label>Resume<input type="file"></label><label>Describe distributed systems experience<textarea id="answer"></textarea></label><label>Why this company?<textarea id="company-answer"></textarea></label></form>'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              name: 'Test Person',
              projects: [{ name: 'Store', description: 'replication fault tolerance' }]
            },
            documents: [],
            projects: []
          }
        })
      );
      const page = await context.newPage();
      await page.goto(url + '/a');
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(page.locator('#name')).toHaveValue('Test Person', { timeout: 5000 });

      // Auto-sync persists with conservative default scope (no per-card scope dropdowns or Fill clicks in consumer UI).
      const q = 'Describe distributed systems experience';
      await panel.getByRole('button', { name: q, exact: true }).click();
      await page.locator('#answer').fill('I tested replication and recovery.');
      await expect(page.locator('#answer')).toHaveValue('I tested replication and recovery.', { timeout: 5000 });
      await expect(panel.locator('#scan-results')).not.toContainText('Reuse scope');

      // Same-origin cross-document navigation automatically continues session and rescans /b.
      await page.goto(url + '/b');
      await expect(page.locator('#name')).toHaveValue('Test Person', { timeout: 6000 });
      await expect(panel.locator('#start-scan-btn')).toHaveCount(0);

      await panel.getByRole('button', { name: 'Why this company?', exact: true }).click();
      await page.locator('#company-answer').fill('Acme matches my interests.');
      await expect(page.locator('#company-answer')).toHaveValue('Acme matches my interests.', { timeout: 5000 });
      await expect(panel.locator('#completed-section')).toContainText('Acme matches my interests.');

      // Same-URL identity change causes content script to reject stale fills.
      const old = await worker.evaluate(async (url) => {
        const tabs = await chrome.tabs.query({ url: url + '/*' });
        return (await chrome.tabs.sendMessage(tabs[0].id!, { type: 'applypilot:rescan' })).result;
      }, url);
      await page.evaluate(() => {
        document.querySelector('h1')!.textContent = 'Designer at Other';
        (document.querySelector('#company-answer') as HTMLTextAreaElement).value = '';
      });
      const staleFill = await worker.evaluate(
        async ({ url, old }) => {
          const tabs = await chrome.tabs.query({ url: url + '/*' });
          return chrome.tabs.sendMessage(tabs[0].id!, {
            type: 'applypilot:fill',
            applicationSession: old.application.session,
            items: [
              {
                key: old.detectedFields.find((f: { label: string }) => f.label === 'Why this company?').key,
                type: 'textarea',
                value: 'Wrong company'
              }
            ]
          });
        },
        { url, old }
      );
      expect(staleFill.ok).toBe(false);
      await expect(page.locator('#company-answer')).toHaveValue('');
      await expect(panel.getByRole('button', { name: 'Why this company?', exact: true })).toBeVisible();

      // Settings → Advanced answer memory only stores explicitly approved post-submission answers (never unreviewed inline drafts).
      await panel.locator('#open-profile-btn').click();
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#advanced-memory-list')).toContainText('No saved custom answers yet.');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

test.describe('window lifecycle, automatic navigation, submission confirmation and resume upload', () => {
  async function startAppServer(handler: http.RequestListener) {
    const server = http.createServer(handler);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    return { url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
  }

  async function seedProfile(worker: any, withResumes = false) {
    await worker.evaluate(async (withResumes: boolean) => {
      if (withResumes) {
        const req = indexedDB.open('applypilot-files', 1);
        await new Promise<void>((resolve, reject) => {
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains('resumes')) req.result.createObjectStore('resumes');
          };
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const tx = req.result.transaction('resumes', 'readwrite');
            tx.objectStore('resumes').put(
              new File(['BACKEND-PDF'], 'Backend_Systems.pdf', { type: 'application/pdf' }),
              'res-be'
            );
            tx.objectStore('resumes').put(
              new File(['FRONTEND-DOCX'], 'Frontend_React.docx', {
                type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              }),
              'res-fe-docx'
            );
            tx.objectStore('resumes').put(
              new File(['DESIGN-PDF'], 'Visual_Design.pdf', { type: 'application/pdf' }),
              'res-design'
            );
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          };
        });
      }
      await chrome.storage.local.set({
        candidate: {
          version: 1,
          onboardingStarted: true,
          documents: withResumes
            ? [
                {
                  id: 'res-be',
                  name: 'Backend_Systems.pdf',
                  type: 'application/pdf',
                  size: 11,
                  hash: 'h-be',
                  text: 'Go PostgreSQL Kubernetes backend API distributed systems',
                  links: [],
                  warnings: [],
                  extractedAt: '2026-01-01T00:00:00.000Z'
                },
                {
                  id: 'res-fe-docx',
                  name: 'Frontend_React.docx',
                  type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                  size: 13,
                  hash: 'h-fe',
                  text: 'React TypeScript CSS frontend design systems',
                  links: [],
                  warnings: [],
                  extractedAt: '2026-01-02T00:00:00.000Z'
                },
                {
                  id: 'res-design',
                  name: 'Visual_Design.pdf',
                  type: 'application/pdf',
                  size: 10,
                  hash: 'h-ds',
                  text: 'Figma illustration brand typography',
                  links: [],
                  warnings: [],
                  extractedAt: '2026-01-03T00:00:00.000Z'
                }
              ]
            : [],
          projects: [],
          knowledge: {
            name: 'Asha Rao',
            firstName: 'Asha',
            lastName: 'Rao',
            email: 'asha.rao@example.test',
            phone: '+91 9876543210',
            location: { city: 'Bengaluru', state: 'Karnataka', country: 'India' },
            skills: ['TypeScript', 'PostgreSQL'],
            education: [],
            experience: [],
            links: [],
            projects: [],
            achievements: [],
            preferences: {},
            provenance: {
              name: { origin: 'user-reviewed' },
              email: { origin: 'user-reviewed' },
              phone: { origin: 'user-reviewed' }
            },
            legacy: {}
          }
        }
      });
    }, withResumes);
  }

  test('minimize works with and without active session, maximize works from every section and reuses tab', async () => {
    const srv = await startAppServer((_req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(
        '<h1>Platform Engineer — Northstar</h1><form><label>Full name<input id="n"></label><label>Why join?<textarea id="why"></textarea></label></form>'
      );
    });
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedProfile(worker);
      const extUrl = `chrome-extension://${new URL(worker.url()).host}/index.html`;

      // 1) Idle panel (no active http tab yet) -> minimize renders compact meaningful bar, never blank!
      const idlePanel = await context.newPage();
      await idlePanel.setViewportSize({ width: 380, height: 760 });
      await idlePanel.goto(`${extUrl}?panel=profile`);
      await expect(idlePanel.locator('#profile-section')).toBeVisible();
      await expect(idlePanel.locator('#open-full-view')).toBeVisible();
      await idlePanel.locator('#collapse-panel-btn').click();
      await expect(idlePanel.locator('#minimized-bar')).toBeVisible();
      await expect(idlePanel.locator('#minimized-bar')).toContainText('No active application');
      await expect(idlePanel.locator('#minimized-expand-btn')).toBeVisible();
      await idlePanel.screenshot({ path: '/tmp/applyzen-review-minimized-idle.png' });
      await idlePanel.locator('#minimized-expand-btn').click();
      await expect(idlePanel.locator('#profile-section')).toBeVisible();
      await expect(idlePanel.locator('#minimized-bar')).toBeHidden();

      // 2) Maximize works from profile, settings, and history — and reuses the single full-window tab!
      const fullOpen = context.waitForEvent('page');
      await idlePanel.locator('#open-full-view').click();
      const full = await fullOpen;
      await full.setViewportSize({ width: 1200, height: 800 });
      await expect(full).toHaveURL(/view=full.*panel=profile/);
      await expect(full.locator('#profile-section')).toBeVisible();
      await full.locator('#nav-settings').click();
      await expect(full.locator('#settings-section')).toBeVisible();
      await full.locator('#nav-history').click();
      await expect(full.locator('#history-section')).toBeVisible();

      // Full-window dashboard when no session exists is a real usable dashboard, never empty.
      await full.locator('#back-to-app-btn').click();
      await expect(full.locator('.dashboard-shell')).toBeVisible();
      await expect(full.locator('.dashboard-hero')).toContainText('ApplyZen Workspace');
      await expect(full.locator('.dashboard-stats')).toContainText('Asha Rao');
      await full.screenshot({ path: '/tmp/applyzen-review-full-dashboard.png' });

      // Maximize again from another panel's settings reuses the existing full-window tab (no duplicate tab).
      const secondPanel = await context.newPage();
      await secondPanel.goto(`${extUrl}?panel=settings`);
      await expect(secondPanel.locator('#open-full-view')).toBeVisible();
      await secondPanel.locator('#open-full-view').click();
      await expect(full.locator('#settings-section')).toBeVisible({ timeout: 5000 });
      const fullPages = context.pages().filter((p) => p.url().includes('view=full'));
      expect(fullPages).toHaveLength(1);

      // 3) Active session minimize keeps session, counts, monitoring & restores exact state.
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.setViewportSize({ width: 380, height: 760 });
      await panel.goto(extUrl);
      await expect(site.locator('#n')).toHaveValue('Asha Rao', { timeout: 6000 });
      await panel.getByRole('button', { name: 'Why join?' }).click();
      await site.getByLabel('Why join?').fill('Building reliable developer tools');
      await panel.locator('#collapse-panel-btn').click();
      await expect(panel.locator('#minimized-bar')).toBeVisible();
      await expect(panel.locator('#minimized-status-pill')).toHaveText('Active');
      await expect(panel.locator('#minimized-title')).toContainText('Platform Engineer');
      await expect(panel.locator('#minimized-meta')).toContainText('done');
      await panel.screenshot({ path: '/tmp/applyzen-review-minimized-active.png' });
      await panel.locator('#minimized-expand-btn').click();
      await expect(panel.locator('#detect-section')).toBeVisible();
      await expect(site.getByLabel('Why join?')).toHaveValue('Building reliable developer tools');

      // 4) Sync edits from full-window back to reopened side panel with same session.
      const tabId = await worker.evaluate(
        async (u) => (await chrome.tabs.query({ url: u + '/*' }))[0].id!,
        srv.url
      );
      await full.goto(`${extUrl}?view=full&tabId=${tabId}&activate=1`);
      await expect(full.locator('#completed-section')).toContainText('Building reliable developer tools', {
        timeout: 6000
      });
      await site.getByLabel('Why join?').fill('Edited in full window');
      await expect(site.locator('#why')).toHaveValue('Edited in full window', { timeout: 5000 });
      await panel.reload();
      await expect(panel.locator('#completed-section > summary')).toContainText('Completed fields (2)', {
        timeout: 6000
      });
      await panel.locator('#completed-section > summary').click();
      await expect(panel.locator('#completed-section')).toContainText('Edited in full window');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('automatic navigation across native pages, History API pushState, delayed render, Back & reopening', async () => {
    const srv = await startAppServer((req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      if (req.url === '/step2') {
        res.end(
          '<h1>Backend Engineer — Orbit</h1><div id="mount"></div><script>setTimeout(()=>{document.getElementById("mount").innerHTML="<form><label>Email address<input id=email type=email></label><a href=/step1>Previous page</a><a href=/step3 id=unusual-next>Go onward</a></form>"},450)</script>'
        );
        return;
      }
      if (req.url === '/step3') {
        res.end(
          '<h1>Backend Engineer — Orbit</h1><div id="spa"></div><script>document.getElementById("spa").innerHTML="<form><label>Phone number<input id=phone type=tel></label><button type=button id=push-next>Advance</button></form>";document.getElementById("push-next").onclick=()=>{history.pushState({step:4},"","/step4");setTimeout(()=>{document.getElementById("spa").innerHTML="<form><label>Portfolio note<textarea id=note></textarea></label></form>"},450)};</script>'
        );
        return;
      }
      res.end(
        '<h1>Backend Engineer — Orbit</h1><form><label>Full name<input id="name"></label><label>Cover note<textarea id="cover"></textarea></label><a href="/step2" id="go-step2">Proceed onward</a></form>'
      );
    });
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedProfile(worker);
      const site = await context.newPage();
      await site.goto(srv.url + '/step1');
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      // Step 1 auto-fills and saves draft answer.
      await expect(site.locator('#name')).toHaveValue('Asha Rao', { timeout: 6000 });
      await panel.getByRole('button', { name: 'Cover note' }).click();
      await site.locator('#cover').fill('Remembered across back navigation');
      await expect(site.locator('#cover')).toHaveValue('Remembered across back navigation', { timeout: 5000 });

      // Click an unconventional <a> navigation link -> auto-detects step 2 + delayed render (zero manual Scan click!).
      await site.locator('#go-step2').click();
      await expect(site.locator('#email')).toHaveValue('asha.rao@example.test', { timeout: 8000 });
      await expect(panel.locator('#start-scan-btn')).toHaveCount(0);

      // Navigate back -> step 1 answer is preserved (bfcache keeps value on website and panel marks it complete).
      await site.goBack();
      await expect(site).toHaveURL(/\/step1$/);
      await expect(site.locator('#cover')).toHaveValue('Remembered across back navigation', { timeout: 8000 });
      await expect(panel.locator('#completed-section > summary')).toContainText('Completed fields (2)', {
        timeout: 8000
      });
      await panel.locator('#completed-section > summary').click();
      await expect(panel.locator('#completed-section')).toContainText('Remembered across back navigation');

      // Forward to step 2 -> step 3 -> History API pushState /step4 with delayed DOM replacement!
      await site.locator('#go-step2').click();
      await expect(site.locator('#email')).toHaveValue('asha.rao@example.test', { timeout: 8000 });
      await site.locator('#unusual-next').click();
      await expect(site.locator('#phone')).toHaveValue('+91 9876543210', { timeout: 8000 });
      await site.locator('#push-next').click();
      await expect(site).toHaveURL(/\/step4$/);
      await expect(panel.locator('#scan-results')).toContainText('Portfolio note', { timeout: 8000 });

      // Reopen panel while on step 4 -> recovers active session automatically.
      await panel.reload();
      await expect(panel.locator('#scan-results')).toContainText('Portfolio note', { timeout: 8000 });
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('generalized submission detection: recorded response, accessible status, negation guard & failure state', async () => {
    const scenarios = [
      {
        name: 'recorded-response',
        html: '<h1>Operations Associate — Beta</h1><form id="f"><label>Full name<input id="n"></label><button type="submit">Send</button></form><script>document.getElementById("f").onsubmit=e=>{e.preventDefault();document.body.innerHTML="<main><h2>Form finished</h2><p>Your response has been recorded.</p></main>";};</script>',
        expectCard: '#submitted-card',
        expectText: 'Application submitted successfully'
      },
      {
        name: 'accessible-status',
        html: '<h1>Data Analyst — Gamma</h1><form id="f"><label>Full name<input id="n"></label><button type="submit">Submit application</button></form><script>document.getElementById("f").onsubmit=e=>{e.preventDefault();document.getElementById("f").remove();const s=document.createElement("div");s.setAttribute("role","status");s.setAttribute("aria-live","polite");s.textContent="Your submission has been received. Reference ID: SUB-77219";document.body.append(s);};</script>',
        expectCard: '#submitted-card',
        expectText: 'SUB-77219'
      },
      {
        name: 'negated-not-verified',
        html: '<h1>Intern — Delta</h1><form id="f"><label>Full name<input id="n"></label><button type="submit">Submit application</button></form><script>document.getElementById("f").onsubmit=e=>{e.preventDefault();document.body.innerHTML="<main><p>Your application has not been submitted yet.</p></main>";};</script>',
        expectCard: '#unconfirmed-card',
        expectText: 'Submission status unconfirmed'
      },
      {
        name: 'explicit-failure',
        html: '<h1>Engineer — Epsilon</h1><form id="f"><label>Full name<input id="n"></label><button type="submit">Submit application</button></form><script>document.getElementById("f").onsubmit=e=>{e.preventDefault();const a=document.createElement("div");a.setAttribute("role","alert");a.textContent="Submission failed. Could not record your response.";document.body.append(a);};</script>',
        expectCard: '#submission-failed-card',
        expectText: 'Submission failed'
      }
    ];
    for (const sc of scenarios) {
      const srv = await startAppServer((_req, res) => {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(sc.html);
      });
      const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
      try {
        const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
        await seedProfile(worker);
        const site = await context.newPage();
        await site.goto(srv.url);
        const panel = await context.newPage();
        await panel.setViewportSize({ width: 390, height: 780 });
        await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
        await expect(site.locator('#n')).toHaveValue('Asha Rao', { timeout: 6000 });
        await site.locator('button[type="submit"]').click();
        await expect(panel.locator(sc.expectCard)).toContainText(sc.expectText, { timeout: 8000 });
        if (sc.name === 'recorded-response') {
          await expect(panel.locator('#submitted-card')).toContainText('Confirmed by website');
          await expect(panel.locator('#submitted-card')).toContainText('Operations Associate');
          await expect(panel.locator('#submitted-card')).toContainText('View history');
          await panel.screenshot({ path: '/tmp/applyzen-review-submitted.png' });
          // Duplicate confirmation mutations must not create duplicate history entries.
          await site.evaluate(() => {
            const p = document.createElement('p');
            p.textContent = 'Your response has been recorded.';
            document.body.append(p);
          });
          await pageWait(350);
          const history = await worker.evaluate(
            async () => (await chrome.storage.local.get<FixtureStorage>('applypilotHistory')).applypilotHistory
          );
          expect(history).toHaveLength(1);
        } else if (sc.name === 'negated-not-verified') {
          await expect(panel.locator('#submitted-card')).toHaveCount(0);
          await panel.screenshot({ path: '/tmp/applyzen-review-unconfirmed.png' });
        } else if (sc.name === 'explicit-failure') {
          await expect(panel.locator('#submitted-card')).toHaveCount(0);
          await panel.screenshot({ path: '/tmp/applyzen-review-failed.png' });
        }
      } finally {
        await context.close();
        cleanup();
        await srv.close();
      }
    }
  });

  test('automatic resume upload selects relevant compatible resume, supports DOCX, hidden wrapper & honest stage', async () => {
    const srv = await startAppServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      if (req.url === '/docx') {
        res.end(
          '<h1>Product Designer</h1><form><div><label for="cv">Upload Resume (DOCX)</label><input id="cv" type="file" accept=".docx"></div></form>'
        );
        return;
      }
      res.end(
        '<h1>Backend Systems Engineer</h1><p>PostgreSQL and Kubernetes distributed APIs</p><form><div><label for="cv">Upload Resume</label><button type="button" id="fake">Upload Resume</button><input id="cv" type="file" accept=".pdf,.docx" style="display:none"><div id="receipt"></div></div></form><script>document.getElementById("cv").onchange=e=>{const f=e.target.files[0];if(f){document.getElementById("receipt").innerHTML="<span class=uploaded-file>"+f.name+"</span>";}};</script>'
      );
    });
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedProfile(worker, true);
      const site = await context.newPage();
      await site.goto(srv.url + '/backend');
      const panel = await context.newPage();
      await panel.setViewportSize({ width: 390, height: 780 });
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      // Automatically attaches the most relevant compatible resume (Backend_Systems.pdf), NOT newest Visual_Design.pdf!
      await expect
        .poll(() => site.locator('#cv').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || ''), {
          timeout: 8000
        })
        .toBe('Backend_Systems.pdf');
      await expect(site.locator('.uploaded-file')).toHaveText('Backend_Systems.pdf');
      await panel.locator('#completed-section > summary').click();
      await expect(panel.locator('#completed-section')).toContainText('Upload completed');
      await panel.screenshot({ path: '/tmp/applyzen-review-upload-completed.png' });

      // Navigate to DOCX-only upload -> automatically attaches Frontend_React.docx!
      await site.goto(srv.url + '/docx');
      await expect
        .poll(() => site.locator('#cv').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || ''), {
          timeout: 8000
        })
        .toBe('Frontend_React.docx');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('Brave smoke test: minimize, maximize, auto-navigation, recorded response & auto resume upload', async () => {
    const srv = await startAppServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      if (req.url === '/page2') {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(
          '<h1>Backend Engineer — BraveTest</h1><form id="f2"><label>Upload Resume<input id="cv" type="file" accept=".pdf"></label><button type="submit">Send</button></form><script>document.getElementById("f2").onsubmit=e=>{e.preventDefault();document.body.innerHTML="<main><h1>Done</h1><p>Your response has been recorded.</p></main>";};</script>'
        );
        return;
      }
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(
        '<h1>Backend Engineer — BraveTest</h1><form><label>Full name<input id="n"></label><a href="/page2" id="next-link">Continue onward</a></form>'
      );
    });
    const { context, cleanup } = await launchTestExtension({ brave: true, grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedProfile(worker, true);
      const site = await context.newPage();
      await site.goto(srv.url + '/page1');
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(site.locator('#n')).toHaveValue('Asha Rao', { timeout: 6000 });
      await panel.locator('#collapse-panel-btn').click();
      await expect(panel.locator('#minimized-bar')).toBeVisible();
      await panel.locator('#minimized-expand-btn').click();
      await site.locator('#next-link').click();
      await expect
        .poll(() => site.locator('#cv').evaluate((el: HTMLInputElement) => el.files?.[0]?.name || ''), {
          timeout: 8000
        })
        .toBe('Backend_Systems.pdf');
      await site.locator('button[type="submit"]').click();
      await expect(panel.locator('#submitted-card')).toContainText('Application submitted successfully', {
        timeout: 8000
      });
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('autofills basic identity from confirmed resume-imported full name, derives country/calling code, fills WhatsApp, and remembers user entry post-submit', async () => {
    const srv = await startAppServer((req, res) => {
      if (req.url?.startsWith('/done')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<h1>Thank you for applying!</h1><p>Your application has been submitted.</p>');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`
        <!doctype html>
        <h1>Software Engineer Application</h1>
        <form action="/done" method="get">
          <label for="fn">First name *</label><input id="fn" required>
          <label for="ln">Last name *</label><input id="ln" required>
          <label for="full">Applicant Name</label><input id="full">
          <label for="em">Email address *</label><input id="em" type="email" required>
          <label for="co">Country / Region *</label>
          <select id="co" required><option value="">Select</option><option>United States of America</option><option>IND</option></select>
          <label for="cc">Country Code *</label>
          <select id="cc" required><option value="">Select</option><option>US (+1)</option><option>IN (+91)</option></select>
          <label for="ph">Mobile / WhatsApp number *</label><input id="ph" type="tel" required>
          <label for="wa">WhatsApp number</label><input id="wa" type="tel">
          <button type="submit">Submit application</button>
        </form>
      `);
    });
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            profile: { name: 'Sorevan Patel', email: 'sorevan@example.test', phone: '9876543210' },
            knowledge: {
              name: 'Sorevan Patel',
              email: 'sorevan@example.test',
              phone: '9876543210',
              location: { country: 'India', state: 'Madhya Pradesh', city: 'Jabalpur', postalCode: '', street: '' },
              links: [],
              skills: [],
              education: [],
              experience: [],
              projects: [],
              achievements: [],
              preferences: {},
              provenance: {
                name: { origin: 'user-reviewed', sourceId: 'doc-1', excerpt: 'Sorevan Patel' },
                email: { origin: 'user-reviewed', sourceId: 'doc-1', excerpt: 'sorevan@example.test' },
                phone: { origin: 'user-reviewed', sourceId: 'doc-1', excerpt: '9876543210' },
                location: { origin: 'user-reviewed', sourceId: 'doc-1', excerpt: 'Jabalpur, India' },
                'location.country': { origin: 'user-reviewed', sourceId: 'doc-1', excerpt: 'India' }
              },
              legacy: {}
            },
            documents: [],
            projects: [],
            evidence: {}
          }
        });
      });
      const site = await context.newPage();
      await site.goto(srv.url + '/apply');
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      await expect(site.locator('#fn')).toHaveValue('Sorevan', { timeout: 6000 });
      await expect(site.locator('#ln')).toHaveValue('Patel');
      await expect(site.locator('#full')).toHaveValue('Sorevan Patel');
      await expect(site.locator('#em')).toHaveValue('sorevan@example.test');
      await expect(site.locator('#co')).toHaveValue('IND');
      await expect(site.locator('#cc')).toHaveValue('IN (+91)');
      await expect(site.locator('#ph')).toHaveValue('9876543210');
      await expect(site.locator('#wa')).toHaveValue('9876543210');
      await expect(panel.locator('body')).not.toContainText('Check your name in Profile before filling');

      // User corrects the WhatsApp number, submits, and saves it via Yes, remember.
      await site.locator('#wa').fill('9876543211');
      await site.locator('#wa').blur();
      await pageWait(400);
      await site.locator('button[type="submit"]').click();
      await expect(panel.locator('#submitted-card')).toContainText('Application submitted successfully', {
        timeout: 8000
      });
      await expect(panel.locator('#submitted-card')).toContainText('WhatsApp number');
      await expect(panel.locator('#submitted-card')).not.toContainText('Country / Region');
      await expect(panel.locator('#submitted-card')).not.toContainText('Country Code');
      await panel.getByRole('button', { name: 'Yes, remember' }).click();
      await expect(panel.locator('#submitted-card')).toBeHidden({ timeout: 6000 });
      await expect(panel.locator('#start-scan-btn')).toBeVisible({ timeout: 6000 });
      await expect(panel.locator('#status')).toContainText('Answers saved successfully.');
      const savedAnswers = await worker.evaluate(
        async () => (await chrome.storage.local.get('approvedAnswers')).approvedAnswers
      );
      expect(JSON.stringify(savedAnswers)).toContain('WhatsApp number');
      expect(JSON.stringify(savedAnswers)).toContain('9876543211');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('Yes, remember saves new answers, skips conflicts without overwriting, ignores equivalent formatting, exits immediately, and handles no-new / storage failure cleanly', async () => {
    const srv = await startAppServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      if (req.url?.startsWith('/done')) {
        res.end('<h1>Application submitted</h1><p>Thank you for applying.</p>');
        return;
      }
      if (req.url?.startsWith('/same')) {
        res.end(`
          <!doctype html>
          <h1>Backend Engineer Application</h1>
          <form action="/done" method="get">
            <label for="fn">First name</label><input id="fn">
            <label for="ln">Last name</label><input id="ln">
            <label for="ph">Phone number</label><input id="ph" type="tel">
            <button type="submit">Submit application</button>
          </form>
        `);
        return;
      }
      res.end(`
        <!doctype html>
        <h1>Software Engineer Application</h1>
        <form action="/done" method="get">
          <label for="fn">First name</label><input id="fn">
          <label for="ln">Last name</label><input id="ln">
          <label for="ph">Phone number</label><input id="ph" type="tel">
          <label for="city">Current city</label><input id="city">
          <label for="port">Portfolio URL</label><input id="port" type="url">
          <button type="submit">Submit application</button>
        </form>
      `);
    });
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      const seed = async () =>
        worker.evaluate(async () => {
          await chrome.storage.local.set({
            approvedAnswers: {},
            candidate: {
              version: 1,
              onboardingStarted: true,
              profile: { name: 'Sorevan Patel', email: 'sorevan@example.test', phone: '+91 9876543210' },
              knowledge: {
                name: 'Sorevan Patel',
                email: 'sorevan@example.test',
                phone: '+91 9876543210',
                location: { country: 'India', state: 'Madhya Pradesh', city: 'Jabalpur', postalCode: '', street: '' },
                links: [],
                skills: [],
                education: [],
                experience: [],
                projects: [],
                achievements: [],
                preferences: {},
                provenance: {
                  name: { origin: 'user-reviewed', sourceId: 'doc-1' },
                  email: { origin: 'user-reviewed', sourceId: 'doc-1' },
                  phone: { origin: 'user-reviewed', sourceId: 'doc-1' },
                  location: { origin: 'user-reviewed', sourceId: 'doc-1' },
                  'location.city': { origin: 'user-reviewed', sourceId: 'doc-1' },
                  'location.country': { origin: 'user-reviewed', sourceId: 'doc-1' }
                },
                legacy: {}
              },
              documents: [],
              projects: [],
              evidence: {}
            }
          });
        });

      await seed();
      const site = await context.newPage();
      await site.goto(srv.url + '/mixed');
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(site.locator('#fn')).toHaveValue('Sorevan', { timeout: 6000 });
      await expect(site.locator('#ln')).toHaveValue('Patel');
      await expect(site.locator('#ph')).toHaveValue('+91 9876543210');
      await expect(site.locator('#city')).toHaveValue('Jabalpur');

      // Enter equivalent case/formatting variants (must NOT conflict), a genuine conflict (city), and a new answer (portfolio).
      await site.locator('#fn').fill('SOREVAN');
      await site.locator('#ln').fill('PATEL');
      await site.locator('#ph').fill('98765-43210');
      await site.locator('#city').fill('Mumbai');
      await site.locator('#port').fill('https://sorevan.example.test');
      await site.locator('#port').blur();
      await pageWait(450);
      await site.locator('button[type="submit"]').click();

      const card = panel.locator('#submitted-card');
      await expect(card).toContainText('Application submitted successfully', { timeout: 8000 });
      await expect(card).toContainText('Portfolio URL');
      await expect(card).toContainText('Current city');
      await expect(card).toContainText('Different from saved information');
      await expect(card).not.toContainText('First name');
      await expect(card).not.toContainText('Last name');
      await expect(card).not.toContainText('Phone number');
      await expect(card.getByRole('button', { name: 'Return to dashboard' })).toHaveCount(0);
      await expect(card.getByRole('button', { name: 'Yes, remember' })).toBeVisible();
      await expect(card.getByRole('button', { name: 'Skip learning' })).toBeVisible();

      // Even if user checks the conflict row without clicking Replace saved value, existing city stays intact.
      await card.getByLabel('Remember Current city').check();
      await card.getByRole('button', { name: 'Yes, remember' }).click();

      await expect(card).toBeHidden({ timeout: 5000 });
      await expect(panel.locator('#start-scan-btn')).toBeVisible({ timeout: 5000 });
      await expect(panel.locator('#status')).toContainText('Answers saved.');

      // Ensure completed application / learning screen does not reopen after async updates.
      await pageWait(800);
      await expect(card).toBeHidden();
      await expect(panel.locator('#start-scan-btn')).toBeVisible();

      const afterMixed = await worker.evaluate(async () => ({
        approved: (await chrome.storage.local.get('approvedAnswers')).approvedAnswers,
        city: (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.knowledge.location.city,
        sessionMeta: (await chrome.storage.session.get('applypilotSessionMeta')).applypilotSessionMeta
      }));
      expect(JSON.stringify(afterMixed.approved)).toContain('https://sorevan.example.test');
      expect(afterMixed.city).toBe('Jabalpur');
      expect(afterMixed.sessionMeta).toBeUndefined();

      // Scenario 2: Equivalent-only edits produce NO learning prompt at all.
      await site.goto(srv.url + '/same');
      await panel.locator('#start-scan-btn').click();
      await expect(site.locator('#fn')).toHaveValue('Sorevan', { timeout: 6000 });
      await site.locator('#fn').fill('SOREVAN');
      await site.locator('#ln').fill('PATEL');
      await site.locator('#ph').fill('98765-43210');
      await site.locator('#ph').blur();
      await pageWait(450);
      await site.locator('button[type="submit"]').click();
      await expect(card).toContainText('Application submitted successfully', { timeout: 8000 });
      await expect(card.getByRole('button', { name: 'Yes, remember' })).toHaveCount(0);
      await expect(card.getByRole('button', { name: 'Skip learning' })).toHaveCount(0);
      await card.getByRole('button', { name: 'Return to dashboard' }).click();
      await expect(panel.locator('#start-scan-btn')).toBeVisible({ timeout: 5000 });

      // Scenario 3: Actual storage failure displays error and does NOT falsely claim success.
      await worker.evaluate(async () => chrome.storage.local.set({ approvedAnswers: {} }));
      await site.goto(srv.url + '/mixed');
      await panel.locator('#start-scan-btn').click();
      await expect(site.locator('#fn')).toHaveValue('Sorevan', { timeout: 6000 });
      await site.locator('#port').fill('https://fail.example.test');
      await site.locator('#port').blur();
      await pageWait(450);
      await site.locator('button[type="submit"]').click();
      await expect(card).toContainText('Portfolio URL', { timeout: 8000 });
      await panel.evaluate(() => {
        const orig = chrome.storage.local.set.bind(chrome.storage.local);
        (window as any).__origSet = orig;
        chrome.storage.local.set = () => Promise.reject(new Error('Simulated quota exceeded'));
      });
      await card.getByRole('button', { name: 'Yes, remember' }).click();
      await expect(card.getByRole('alert')).toContainText('Simulated quota exceeded', { timeout: 5000 });
      await expect(panel.locator('#status')).not.toContainText('Answers saved successfully');
      await expect(card).toBeVisible();
      await panel.evaluate(() => {
        chrome.storage.local.set = (window as any).__origSet;
      });
      await card.getByRole('button', { name: 'Yes, remember' }).click();
      await expect(card).toBeHidden({ timeout: 5000 });
      await expect(panel.locator('#start-scan-btn')).toBeVisible({ timeout: 5000 });
      await expect(panel.locator('#status')).toContainText('Answers saved successfully.');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });
});

function pageWait(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
