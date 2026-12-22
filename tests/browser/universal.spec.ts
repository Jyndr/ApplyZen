import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { launchTestExtension } from './ext-helper';

const UNIVERSAL_FIXTURE_HTML = `<!doctype html>
<html lang="en">
<head><title>Custom Unknown Form — No ATS</title></head>
<body>
  <main>
    <section>
      <h2>About you</h2>
      <!-- Strategy A: explicit label-for + aria-describedby + word limit -->
      <div>
        <label for="u-name">Full legal name *</label>
        <input id="u-name" type="text" required aria-describedby="name-help">
        <small id="name-help">Enter your name exactly as on official ID.</small>
      </div>

      <!-- Strategy B: sibling wrapper label without for= -->
      <div class="field-wrap">
        <div class="lbl-text">Personal email (optional)</div>
        <div class="input-box"><input id="u-email" type="email"></div>
      </div>

      <!-- Strategy C: spatial label positioned directly above input with zero semantic links -->
      <div style="margin-top:20px; position:relative;">
        <div style="font-weight:600; margin-bottom:4px;">Current city</div>
        <div><input id="u-city" type="text" style="width:240px; height:32px;"></div>
      </div>

      <!-- Strategy A: textarea with explicit word limit -->
      <div style="margin-top:16px;">
        <label for="u-essay">Describe your hardest technical project</label>
        <textarea id="u-essay" maxlength="1000" aria-describedby="essay-hint"></textarea>
        <p id="essay-hint">Keep your answer concise — max 250 words.</p>
      </div>

      <!-- Strategy D: native radio group -->
      <fieldset>
        <legend>Preferred shift *</legend>
        <label><input type="radio" name="shift" value="Day"> Day</label>
        <label><input type="radio" name="shift" value="Night"> Night</label>
      </fieldset>

      <!-- Strategy D: rating scale -->
      <fieldset>
        <legend>Comfort with distributed systems</legend>
        <label><input type="radio" name="rating" value="1"> 1</label>
        <label><input type="radio" name="rating" value="2"> 2</label>
        <label><input type="radio" name="rating" value="3"> 3</label>
        <label><input type="radio" name="rating" value="4"> 4</label>
        <label><input type="radio" name="rating" value="5"> 5</label>
      </fieldset>

      <!-- Strategy D: multi-checkbox group -->
      <fieldset>
        <legend>Languages you use</legend>
        <label><input type="checkbox" value="TypeScript"> TypeScript</label>
        <label><input type="checkbox" value="Python"> Python</label>
        <label><input type="checkbox" value="Go"> Go</label>
      </fieldset>

      <!-- Strategy D: matrix / grid question -->
      <div>
        <label id="mat-lbl">Self-assessment matrix</label>
        <table aria-labelledby="mat-lbl">
          <tr><th>Topic</th><th>Beginner</th><th>Intermediate</th><th>Advanced</th></tr>
          <tr>
            <th>SQL</th>
            <td><input type="radio" name="m-sql" value="Beginner"></td>
            <td><input type="radio" name="m-sql" value="Intermediate"></td>
            <td><input type="radio" name="m-sql" value="Advanced"></td>
          </tr>
          <tr>
            <th>Docker</th>
            <td><input type="radio" name="m-docker" value="Beginner"></td>
            <td><input type="radio" name="m-docker" value="Intermediate"></td>
            <td><input type="radio" name="m-docker" value="Advanced"></td>
          </tr>
        </table>
      </div>

      <!-- Strategy D: composite date inputs -->
      <fieldset class="date-group">
        <legend>Earliest start date</legend>
        <input type="number" aria-label="Month" min="1" max="12">
        <input type="number" aria-label="Year" min="2024" max="2030">
      </fieldset>

      <!-- Custom unadapted combobox & contenteditable (must be retained, never dropped!) -->
      <div>
        <label id="custom-cb-lbl">Preferred team</label>
        <div role="combobox" aria-labelledby="custom-cb-lbl" tabindex="0">Choose team</div>
      </div>
      <div>
        <label id="ce-lbl">Short bio</label>
        <div contenteditable="true" aria-labelledby="ce-lbl" style="min-height:40px; border:1px solid #ccc;"></div>
      </div>

      <!-- Unresolved control (no label, no aria, no nearby text) -->
      <div style="margin-top:16px;"><input type="text" id="orphan-input"></div>

      <!-- Open Shadow DOM control -->
      <div id="shadow-host"></div>

      <!-- Repeated experience blocks (must NOT merge away!) -->
      <div class="repeat-block" data-repeat-index="0">
        <h3>Experience</h3>
        <label>Company<input type="text" id="exp1-co"></label>
      </div>
      <div class="repeat-block" data-repeat-index="1">
        <h3>Experience</h3>
        <label>Company<input type="text" id="exp2-co"></label>
      </div>

      <!-- Sensitive fields (MUST be excluded completely, never leaked in diagnostics!) -->
      <input type="password" id="secret-pw" value="super-secret-password">
      <input type="text" name="otp" autocomplete="one-time-code" value="999111">
      <input type="hidden" name="csrf_token" value="tok-hidden-123">

      <!-- Strategy E: text-first fallback prompt with no control -->
      <p>What motivates you to apply for this fellowship?</p>
    </section>

    <div id="dynamic-slot"></div>
  </main>
  <script>
    const host = document.getElementById('shadow-host');
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<label>Portfolio inside shadow DOM<input type="url" id="sd-port"></label>';
  </script>
</body>
</html>`;

test('manifest stays inactive-by-default with activeTab/scripting and blocks ungranted Start Scan cleanly', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('dist/manifest.json'), 'utf8'));
  expect(manifest.content_scripts).toBeUndefined();
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.permissions).toContain('activeTab');
  expect(manifest.permissions).toContain('scripting');
  expect(manifest.optional_host_permissions).toEqual(['http://*/*', 'https://*/*']);

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(UNIVERSAL_FIXTURE_HTML);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

  const { context, cleanup } = await launchTestExtension({ grantLocalhost: false });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForTimeout(400);

    // Zero automatic injection, popup, or badge during normal browsing.
    await expect(page.locator('[data-applypilot-indicator]')).toHaveCount(0);
    const installed = await page.evaluate(() => Boolean((window as unknown as Record<string, unknown>).__applypilotUniversalInstalled));
    expect(installed).toBe(false);
    const badge = await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find(t => !t.url?.startsWith('chrome-extension://')) || tabs[0];
      return tab?.id !== undefined ? chrome.action.getBadgeText({ tabId: tab.id }) : '';
    });
    expect(badge).toBe('');

    // Opening panel and clicking Start Scan without toolbar activeTab grant shows honest permission banner.
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await worker.evaluate(async () => {
      await chrome.storage.local.set({ candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] } });
    });
    await panel.reload();
    await panel.getByRole('button', { name: 'This application', exact: true }).click();
    await expect(panel.locator('#start-scan-btn')).toBeVisible();
    await panel.locator('#start-scan-btn').click();
    await expect(panel.locator('.review-warning')).toBeVisible();
    await expect(panel.locator('.review-warning')).toContainText('Access to this tab has not been granted yet');
  } finally {
    await context.close();
    cleanup();
    await new Promise<void>(r => server.close(() => r()));
  }
});

test('universal extraction: Strategies A–F, Shadow DOM, limits, sensitive exclusions, dynamic updates & Stop Scan', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(UNIVERSAL_FIXTURE_HTML);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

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
            name: 'Ada Lovelace',
            email: 'ada@example.test',
            phone: '',
            location: { country: 'India', state: 'MP', city: 'Jabalpur', postalCode: '', street: '' },
            links: [],
            skills: [],
            education: [],
            experience: [],
            projects: [],
            achievements: [],
            preferences: {},
            provenance: { name: { origin: 'user-reviewed' }, email: { origin: 'user-reviewed' }, location: { origin: 'user-reviewed' } },
            legacy: {}
          }
        }
      });
    });

    const page = await context.newPage();
    await page.goto(url);
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await panel.getByRole('button', { name: 'This application', exact: true }).click();
    await panel.locator('#start-scan-btn').click();

    const results = panel.locator('#scan-results');
    await expect(results).toContainText('Full legal name');
    await expect(results).toContainText('Personal email');
    await expect(results).toContainText('Optional');
    await expect(results).toContainText('Current city');
    await expect(results).toContainText('Describe your hardest technical project');
    await expect(results).toContainText('max 250 words');
    await expect(results).toContainText('Preferred shift');
    await expect(results).toContainText('Comfort with distributed systems');
    await expect(results).toContainText('rating-scale');
    await expect(results).toContainText('Languages you use');
    await expect(results).toContainText('checkbox-group');
    await expect(results).toContainText('Self-assessment matrix');
    await expect(results).toContainText('matrix');
    await expect(results).toContainText('Earliest start date');
    await expect(results).toContainText('composite-date');
    await expect(results).toContainText('Preferred team');
    await expect(results).toContainText('Short bio');
    await expect(results).toContainText('contenteditable');
    await expect(results).toContainText('Portfolio inside shadow DOM');
    await expect(results).toContainText('Experience #1');
    await expect(results).toContainText('Experience #2');
    await expect(results).toContainText('Unresolved');

    // Text-first fallback sits in its separate section.
    await expect(results).toContainText('Possible text prompts without controls');
    await panel.getByText(/Possible text prompts without controls/).click();
    await expect(results).toContainText('What motivates you to apply for this fellowship?');

    // Sensitive values must NEVER appear anywhere in UI or diagnostics.
    const bodyText = await results.innerText();
    expect(bodyText).not.toContain('super-secret-password');
    expect(bodyText).not.toContain('999111');
    expect(bodyText).not.toContain('tok-hidden-123');

    // Developer diagnostics summary verification.
    await panel.locator('#diagnostics-panel > summary').click();
    const diagText = await panel.locator('#diagnostics-panel').innerText();
    expect(diagText).toContain('Open Shadow DOM roots');
    expect(diagText).toContain('Sensitive controls excluded');
    expect(diagText).toContain('explicit-association');
    expect(diagText).toContain('structural-association');
    expect(diagText).toContain('grouped-extraction');
    expect(diagText).toContain('text-fallback');

    // Dynamic question appears while active.
    await page.evaluate(() => {
      document.getElementById('dynamic-slot')!.innerHTML = '<label>Dynamic bonus question<input type="text" id="dyn-q"></label>';
    });
    await expect(results).toContainText('Dynamic bonus question', { timeout: 5000 });

    // Autofill still works optionally for supported fields even on unknown domain.
    await panel.locator('#autofill-btn').click();
    await expect(page.locator('#u-city')).toHaveValue('Jabalpur');

    // Stop Scan stops dynamic updates and clears results + badge.
    await panel.locator('#stop-scan-btn').click();
    await expect(results).toContainText('Scan stopped');
    await page.evaluate(() => {
      document.getElementById('dynamic-slot')!.innerHTML = '<label>After stop question<input type="text"></label>';
    });
    await page.waitForTimeout(600);
    await expect(results).not.toContainText('After stop question');
  } finally {
    await context.close();
    cleanup();
    await new Promise<void>(r => server.close(() => r()));
  }
});

test('Brave Browser compatibility smoke check (explicit Start Scan & universal extraction)', async () => {
  test.skip(!fs.existsSync('/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'), 'Brave Browser not installed');
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<h1>Unknown Site</h1><label for="q1">Why are you applying? *</label><textarea id="q1" required></textarea>');
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

  const { context, cleanup } = await launchTestExtension({ brave: true, grantLocalhost: true });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    await worker.evaluate(async () => {
      await chrome.storage.local.set({ candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] } });
    });
    const page = await context.newPage();
    await page.goto(url);
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await panel.getByRole('button', { name: 'This application', exact: true }).click();
    await panel.locator('#start-scan-btn').click();
    await expect(panel.locator('#scan-results')).toContainText('Why are you applying?');
    await expect(panel.locator('#scan-results')).toContainText('Required');
    console.log(JSON.stringify({ browser: 'brave', passed: true }));
  } finally {
    await context.close();
    cleanup();
    await new Promise<void>(r => server.close(() => r()));
  }
});
