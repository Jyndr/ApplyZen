import { launchTestExtension } from './ext-helper';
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
      await panel.locator('#collapse-panel-btn').click();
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
      await panel.locator('#back-to-app-btn').click();
      await expect(panel.locator('#detect-section')).toBeVisible();
      await expect(panel.locator('#action-primary-btn')).toHaveText('Continue');
      await panel.setViewportSize({ width: 360, height: 760 });
      await panel.screenshot({ path: '/tmp/applypilot-compact.png' });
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
      await full.screenshot({ path: '/tmp/applypilot-full.png' });
      await full.locator('#nav-settings').click();
      await expect(full.locator('#site-access')).toHaveText('Granted');
      await full.screenshot({ path: '/tmp/applypilot-full-settings.png', fullPage: true });
      await full.locator('#open-profile-btn').click();
      await full.screenshot({ path: '/tmp/applypilot-full-profile.png', fullPage: true });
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
      await panel.getByLabel('Preferred work mode').fill('Remote');
      await expect(site.locator('#mode-cb')).toHaveText('Remote', { timeout: 5000 });

      const optDetails2 = panel.locator('details', { hasText: /Optional questions/i });
      if ((await optDetails2.count()) && !(await optDetails2.evaluate((el) => (el as HTMLDetailsElement).open)))
        await optDetails2.locator('> summary').click();
      await panel.getByLabel('Short note').fill('Excited to build great software.');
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
      await panel.getByLabel('Why are you interested?').fill('Strong engineering culture.');
      await expect(site.locator('#s1-why')).toHaveValue('Strong engineering culture.');

      await panel.locator('#action-primary-btn').click();
      await expect(site.locator('#step-2')).toBeVisible({ timeout: 5000 });
      await expect(site.locator('#s2-portfolio')).toHaveValue('https://asha.example.test', { timeout: 6000 });

      // Consent checkbox must NEVER be auto-checked.
      await expect(site.locator('#s2-consent')).not.toBeChecked();

      // Footer updates dynamically to Previous + Submit Application.
      await expect(panel.locator('#action-back-btn')).toHaveText('Previous');
      await expect(panel.locator('#action-primary-btn')).toHaveText('Submit Application');

      // Clicking Submit Application opens confirmation drawer — MUST NOT submit yet!
      await panel.locator('#action-primary-btn').click();
      await expect(panel.locator('#confirm-submit-btn')).toBeVisible();
      await expect(site.locator('#step-done')).toBeHidden();

      // User explicitly confirms submission -> verifies confirmation text & reference number APP-2026-9841!
      await panel.locator('#confirm-submit-btn').click();
      await expect(panel.locator('#submitted-card')).toContainText('Application submitted successfully', {
        timeout: 6000
      });
      await expect(panel.locator('#submitted-card')).toContainText('APP-2026-9841');

      // Compact local application history recorded (no passwords/raw HTML).
      const history = await worker.evaluate(
        async () => (await chrome.storage.local.get('applypilotHistory')).applypilotHistory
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
      await panel.locator('#confirm-submit-btn').click();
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
      await expect(panel.locator('#action-primary-btn')).toHaveText('Soumettre la candidature');
      await panel.locator('#action-primary-btn').click();
      await panel.locator('#confirm-submit-btn').click();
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
      await expect(panel.locator('#submitted-card')).toContainText('Would you like ApplyPilot to remember', {
        timeout: 8000
      });
      await panel.getByRole('button', { name: 'Remember selected answers' }).click();
      const approved = await worker.evaluate(
        async () => (await chrome.storage.local.get('approvedAnswers')).approvedAnswers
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
        const { candidate } = await chrome.storage.local.get('candidate');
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
      await expect(panel.locator('#completed-section')).toContainText('Mira_Backend.pdf');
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
      await expect(panel.locator('#scan-results')).toContainText('Required · Upload using the page file dialog');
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
      await panel.getByRole('button', { name: 'Attach resume' }).click();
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
      await panel.getByLabel(q, { exact: true }).fill('I tested replication and recovery.');
      await expect(page.locator('#answer')).toHaveValue('I tested replication and recovery.', { timeout: 5000 });
      await expect(panel.locator('#scan-results')).not.toContainText('Reuse scope');

      // Cross-document navigation invalidates previous session -> fresh Start Scan required.
      await page.goto(url + '/b');
      await expect(panel.locator('#start-scan-btn')).toBeVisible();
      await panel.locator('#start-scan-btn').click();

      await panel.getByLabel('Why this company?', { exact: true }).fill('Acme matches my interests.');
      await expect(page.locator('#company-answer')).toHaveValue('Acme matches my interests.', { timeout: 5000 });
      await expect(panel.getByRole('status')).toContainText('Filled Why this company?');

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
      await expect(panel.getByLabel('Why this company?', { exact: true })).toHaveValue('');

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
