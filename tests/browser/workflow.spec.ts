import { test, expect } from '@playwright/test';
import http from 'node:http';
import { launchTestExtension } from './ext-helper';

function startServer(html: string): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(html);
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${addr.port}/`,
        close: () => new Promise<void>(r => server.close(() => r()))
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

test('one-click activation, compact 3-icon header, profile round-trip, expand & collapse lifecycle', async () => {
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

    // Exact header icon order: Profile, Expand, Collapse.
    const ids = await panel.locator('.header-actions button').evaluateAll(btns => btns.map(b => b.id));
    expect(ids).toEqual(['open-profile-btn', 'expand-workspace-btn', 'collapse-panel-btn']);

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

    // Expand opens ?view=full&tabId= in a new tab preserving workspace context.
    const [fullTab] = await Promise.all([
      context.waitForEvent('page'),
      panel.locator('#expand-workspace-btn').click()
    ]);
    await fullTab.waitForLoadState();
    expect(fullTab.url()).toContain('view=full');
    expect(fullTab.url()).toContain('tabId=');
    await expect(fullTab.locator('#expand-workspace-btn')).toHaveAttribute('aria-label', 'Restore side panel');
    await fullTab.close();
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
    await panel.locator('details', { hasText: /Optional questions/i }).locator('> summary').click();
    await panel.getByLabel('Preferred work mode').fill('Remote');
    await panel.locator('[data-field-key]').filter({ hasText: 'Preferred work mode' }).getByRole('button', { name: 'Fill', exact: true }).click();
    await expect(site.locator('#mode-cb')).toHaveText('Remote', { timeout: 5000 });

    const optDetails2 = panel.locator('details', { hasText: /Optional questions/i });
    if (await optDetails2.count()) await optDetails2.locator('> summary').click();
    await panel.getByLabel('Short note').fill('Excited to build great software.');
    await panel.locator('[data-field-key]').filter({ hasText: 'Short note' }).getByRole('button', { name: 'Fill', exact: true }).click();
    await expect(site.locator('#note-ce')).toHaveText('Excited to build great software.', { timeout: 5000 });

    // Click Continue while required field is empty -> validation error MUST surface without advancing!
    await panel.locator('#action-primary-btn').click();
    await expect(panel.locator('#scan-results')).toContainText(/Please fill in this field|Why are you interested is required/i, { timeout: 5000 });
    await expect(site.locator('#step-1')).toBeVisible();
    await expect(site.locator('#step-2')).toBeHidden();

    // Fill the invalid field and retry Continue -> advances to Step 2 and auto-scans + auto-fills Portfolio!
    await panel.getByLabel('Why are you interested?').fill('Strong engineering culture.');
    await panel.locator('[data-field-key]').filter({ hasText: 'Why are you interested?' }).getByRole('button', { name: 'Fill', exact: true }).click();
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
    await expect(panel.locator('#submitted-card')).toContainText('Application submitted successfully', { timeout: 6000 });
    await expect(panel.locator('#submitted-card')).toContainText('APP-2026-9841');

    // Compact local application history recorded (no passwords/raw HTML).
    const history = await worker.evaluate(async () => (await chrome.storage.local.get('applypilotHistory')).applypilotHistory);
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
    await expect(panel.locator('#unconfirmed-card')).toContainText('Submission status unconfirmed', { timeout: 6000 });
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
    await expect(panel.locator('#submitted-card')).toContainText('Application submitted successfully', { timeout: 6000 });
    console.log(JSON.stringify({ fixture: 'held-out-french-brave', passed: true }));
  } finally {
    await context.close();
    cleanup();
    await srv.close();
  }
});
