import { launchTestExtension } from './ext-helper';
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { type UniversalExtractionResult } from '../../src/core/questions/question-model';

test.describe('universal', () => {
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
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

    const { context, cleanup } = await launchTestExtension({ grantLocalhost: false });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      expect(await worker.evaluate(async () => (await chrome.permissions.getAll()).origins)).toEqual([]);
      const page = await context.newPage();
      await page.goto(url);
      await page.waitForTimeout(400);

      // Zero automatic injection, popup, or badge during normal browsing.
      await expect(page.locator('[data-applypilot-indicator]')).toHaveCount(0);
      const installed = await page.evaluate(() =>
        Boolean((window as unknown as Record<string, unknown>).__applypilotUniversalInstalled)
      );
      expect(installed).toBe(false);
      const badge = await worker.evaluate(async () => {
        const tabs = await chrome.tabs.query({});
        const tab = tabs.find((t) => !t.url?.startsWith('chrome-extension://')) || tabs[0];
        return tab?.id !== undefined ? chrome.action.getBadgeText({ tabId: tab.id }) : '';
      });
      expect(badge).toBe('');

      // Opening panel and clicking Start Scan without toolbar activeTab grant shows honest permission banner.
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] }
        });
      });
      await panel.reload();
      await expect(panel.locator('.review-warning')).toBeVisible({ timeout: 5000 });
      await expect(panel.locator('.review-warning')).toContainText('Access to this tab has not been granted yet');
      // Without a visible URL, requesting wildcard access would be excessive.
      await expect(panel.locator('.review-warning button')).toBeHidden();
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#site-request')).toBeHidden();
      await expect(panel.locator('#site-access')).toHaveText('Use toolbar');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('universal extraction: Strategies A–F, Shadow DOM, limits, sensitive exclusions, dynamic updates & Stop Scan', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(UNIVERSAL_FIXTURE_HTML);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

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
              provenance: {
                name: { origin: 'user-reviewed' },
                email: { origin: 'user-reviewed' },
                location: { origin: 'user-reviewed' }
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

      const results = panel.locator('#scan-results');
      // Default consumer UI hides developer jargon, control types, Q-numbers, and scope controls.
      await expect(results).toContainText('Completed fields');
      await expect(results).not.toContainText('rating-scale');
      await expect(results).not.toContainText('checkbox-group');
      await expect(results).not.toContainText('Developer diagnostics');
      await expect(results).not.toContainText('Q1');
      // Automatic safe autofill fills verified fields immediately on Start Scan.
      await expect(page.locator('#u-city')).toHaveValue('Jabalpur', { timeout: 5000 });

      // Sensitive values must NEVER appear anywhere in UI or diagnostics.
      const bodyText = await results.innerText();
      expect(bodyText).not.toContain('super-secret-password');
      expect(bodyText).not.toContain('999111');
      expect(bodyText).not.toContain('tok-hidden-123');

      // Enable Developer mode in Profile → Settings to inspect diagnostics and text-first fallback.
      await panel.locator('#open-profile-btn').click();
      await panel.locator('#nav-settings').click();
      await panel.locator('#advanced-diagnostics-wrap > summary').click();
      await panel.locator('#setting-devmode').check();
      await panel.locator('#back-to-app-btn').click();

      await expect(results).toContainText('Describe your hardest technical project');
      await expect(results).toContainText('Preferred shift');
      await expect(results).toContainText('Comfort with distributed systems');
      await expect(results).toContainText('Languages you use');
      await expect(results).toContainText('Self-assessment matrix');
      await expect(results).toContainText('Earliest start date');
      await expect(results).toContainText('Preferred team');
      await expect(results).toContainText('Short bio');
      await expect(results).toContainText('Portfolio inside shadow DOM');

      await panel.locator('#diagnostics-panel > summary').click();
      const diagText = await panel.locator('#diagnostics-panel').innerText();
      expect(diagText).toContain('Open Shadow DOM');
      expect(diagText).toContain('Sensitive excluded');
      expect(diagText).toContain('explicit-association');
      expect(diagText).toContain('structural-association');
      expect(diagText).toContain('grouped-extraction');
      expect(diagText).toContain('text-fallback');
      expect(diagText).toContain('What motivates you to apply for this fellowship?');

      // Dynamic question appears while active.
      await page.evaluate(() => {
        document.getElementById('dynamic-slot')!.innerHTML =
          '<label>Dynamic bonus question<input type="text" id="dyn-q"></label>';
      });
      await expect(results).toContainText('Dynamic bonus question', { timeout: 5000 });

      // Stop Scan stops dynamic updates and clears results + badge.
      await panel.locator('#stop-scan-btn').click();
      await expect(results).toContainText('Stopped');
      await page.evaluate(() => {
        document.getElementById('dynamic-slot')!.innerHTML =
          '<label>After stop question<input type="text"></label>';
      });
      await page.waitForTimeout(600);
      await expect(results).not.toContainText('After stop question');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('Brave Browser compatibility smoke check (explicit Start Scan & universal extraction)', async () => {
    test.skip(
      !fs.existsSync('/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'),
      'Brave Browser not installed'
    );
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<h1>Unknown Site</h1><label for="q1">Why are you applying? *</label><textarea id="q1" required></textarea>'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

    const { context, cleanup } = await launchTestExtension({ brave: true, grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] }
        });
      });
      const page = await context.newPage();
      await page.goto(url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Why are you applying?', { timeout: 5000 });
      await expect(panel.locator('.ui-req-mark')).toHaveText('*');
      console.log(JSON.stringify({ browser: 'brave', passed: true }));
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

test.describe('logical questions', () => {
  function fixture(seed: number) {
    let state = seed;
    const token = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return `x${state.toString(36)}`;
    };
    const card = (inside: string) => {
      let wrapped = inside;
      for (let depth = 0; depth < 1 + (seed % 3); depth++) wrapped = `<div class="${token()}">${wrapped}</div>`;
      return wrapped;
    };
    const groupName = token();
    const option = (kind: 'radio' | 'checkbox', value: string, checked = false) => {
      const id = token();
      const input = `<input id="${id}" type="${kind}" ${kind === 'radio' ? `name="${groupName}"` : ''} value="${value}" ${checked ? 'checked' : ''}>`;
      return seed % 2 ? `<label for="${id}">${value}</label>${input}` : `<label>${input}${value}</label>`;
    };
    const joinId = token();
    const joinHeadingId = token();
    const joinHeading =
      seed % 4 === 0
        ? `<label for="${joinId}">What is your expected joining date?</label>`
        : seed % 4 === 1
          ? `<div id="${joinHeadingId}" role="heading">What is your expected joining date?</div>`
          : `<h3 id="${joinHeadingId}">What is your expected joining date?</h3>`;
    const joinInput = `<input id="${joinId}" type="text" placeholder="Your answer" ${seed % 4 === 1 ? `aria-labelledby="${joinHeadingId}"` : 'aria-label="Your answer"'} required>`;
    const groups = [
      card(
        `<h3>Preferred work arrangement?</h3><div>${option('radio', 'Remote', true)}${option('radio', 'Onsite')}<label><input type="radio" name="${groupName}" value="Other">Other<input type="text" placeholder="Other response" required></label></div>`
      ),
      card(`<h3>Do you require sponsorship?</h3><div>${option('radio', 'Yes')}${option('radio', 'No')}</div>`),
      card(
        `<div role="heading">Which tools have you used?</div><div>${option('checkbox', 'SQL', true)}${option('checkbox', 'Python')}<label><input type="checkbox" value="Other">Other<input type="text" placeholder="Other response"></label></div>`
      ),
      card(`${joinHeading}<div>${joinInput}</div><small>Enter a future date.</small>`),
      card(
        `<h3>Graduation date</h3><div><select aria-label="Month"><option value="">Select an option</option><option>01</option><option>02</option><option>03</option></select><select aria-label="Year"><option value="">Select an option</option><option>2025</option><option>2026</option><option>2027</option></select></div>`
      )
    ];
    const order = seed % 2 ? [...groups].reverse() : groups;
    return `<!doctype html><html><body><main><h1>Application</h1><form>${order.join('')}</form></main></body></html>`;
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

  for (const seed of [11, 29, 73, 101])
    test(`randomized logical question boundaries ${seed}`, async () => {
      const srv = await serverFor(fixture(seed));
      const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
      try {
        const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
        await worker.evaluate(async () =>
          chrome.storage.local.set({
            candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] },
            applypilotSettings: { autoFillEnabled: false, developerMode: false }
          })
        );
        const site = await context.newPage();
        await site.goto(srv.url);
        const panel = await context.newPage();
        await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
        await expect(panel.locator('#scan-results')).toContainText('Preferred work arrangement?');
        const result = await worker.evaluate(async (url) => {
          const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
          return (await chrome.tabs.sendMessage(tab!.id!, { type: 'applypilot:rescan' }))
            .result as UniversalExtractionResult;
        }, srv.url);
        const questions = result.questions;
        expect(questions).toHaveLength(5);
        const byText = (text: string) => questions.find((q) => q.originalText === text);
        expect(byText('Preferred work arrangement?')).toMatchObject({
          questionType: 'radio',
          options: ['Remote', 'Onsite', 'Other'],
          currentValue: 'Remote',
          answerState: 'has-value'
        });
        expect(byText('Preferred work arrangement?')?.subFields).toHaveLength(1);
        expect(byText('Do you require sponsorship?')).toMatchObject({
          questionType: 'radio',
          options: ['Yes', 'No'],
          answerState: 'empty'
        });
        expect(byText('Which tools have you used?')).toMatchObject({
          questionType: 'checkbox-group',
          options: ['SQL', 'Python', 'Other'],
          currentValue: 'SQL'
        });
        expect(byText('Which tools have you used?')?.subFields).toHaveLength(1);
        expect(byText('What is your expected joining date?')).toMatchObject({
          required: 'required',
          answerState: 'empty'
        });
        expect(byText('Graduation date')).toMatchObject({ questionType: 'composite-date' });
        expect(
          questions.some((q) =>
            ['Your answer', 'Other response', 'Remote', 'Onsite', 'SQL', 'Python'].includes(q.originalText)
          )
        ).toBe(false);
        expect(await panel.locator('#scan-results').innerText()).toContain('left');
      } finally {
        await context.close();
        cleanup();
        await srv.close();
      }
    });

  test('conditional auxiliary control stays with its choice while an independent follow-up remains separate', async () => {
    const html =
      '<!doctype html><html><body><main><h1>Application</h1><form><div class="a82"><h3>Which schedule can you work?</h3><div><label><input type="radio" name="schedule" value="Morning">Morning</label><label><input type="radio" name="schedule" value="Other" aria-controls="detail">Other</label></div><div id="detail"><input type="text" placeholder="Other response" required></div><h4>What is your backup schedule?</h4><div><input type="text" placeholder="Your answer"></div></div><div id="slot"></div></form></main></body></html>';
    const srv = await serverFor(html);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] },
          applypilotSettings: { autoFillEnabled: false, developerMode: false }
        })
      );
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Which schedule can you work?');
      const extract = () =>
        worker.evaluate(async (url) => {
          const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
          return (await chrome.tabs.sendMessage(tab!.id!, { type: 'applypilot:rescan' }))
            .result as UniversalExtractionResult;
        }, srv.url);
      let questions = (await extract()).questions;
      expect(questions.map((q) => q.originalText)).toEqual([
        'Which schedule can you work?',
        'What is your backup schedule?'
      ]);
      expect(questions[0].subFields).toHaveLength(1);
      await site.locator('input[value="Other"]').check();
      questions = (await extract()).questions;
      expect(questions[0].answerState).toBe('empty');
      await site.locator('#detail input').fill('Evenings');
      questions = (await extract()).questions;
      expect(questions[0].answerState).toBe('has-value');
      await site.locator('#slot').evaluate((el) => {
        el.innerHTML =
          '<div><h3>How soon can you begin?</h3><div><input type="text" placeholder="Your answer" required></div></div>';
      });
      await expect(panel.locator('#scan-results')).toContainText('How soon can you begin?');
      questions = (await extract()).questions;
      expect(questions).toHaveLength(3);
      expect(questions[2]).toMatchObject({
        originalText: 'How soon can you begin?',
        required: 'required',
        answerState: 'empty'
      });
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('matrix row ownership and completion require every logical row', async () => {
    const html = `<!doctype html><html><body><main><h1>Application</h1><form>
   <table id="single"><caption>Technical familiarity</caption><thead><tr><th>Question</th><th>Beginner</th><th>Advanced</th></tr></thead><tbody><tr><th scope="row">How familiar are you with TypeScript?</th><td><label><input type="radio" name="typescript" value="Beginner">Beginner</label></td><td><label><input type="radio" name="typescript" value="Advanced">Advanced</label></td></tr><tr><td colspan="3">Choose one level.</td></tr></tbody></table>
   <table id="matrix"><caption>Rate your experience</caption><thead><tr><th>Question</th><th>Beginner</th><th>Advanced</th></tr></thead><tbody><tr><th scope="row">Python</th><td><label><input type="radio" name="python" value="Beginner" checked>Beginner</label></td><td><label><input type="radio" name="python" value="Advanced">Advanced</label></td></tr><tr><th scope="row">SQL</th><td><label><input type="radio" name="sql" value="Beginner">Beginner</label></td><td><label><input type="radio" name="sql" value="Advanced">Advanced</label></td></tr></tbody></table>
   </form></main></body></html>`;
    const srv = await serverFor(html);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] },
          applypilotSettings: { autoFillEnabled: false, developerMode: false }
        })
      );
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Rate your experience');
      const extract = () =>
        worker.evaluate(async (url) => {
          const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
          return (await chrome.tabs.sendMessage(tab!.id!, { type: 'applypilot:rescan' }))
            .result as UniversalExtractionResult;
        }, srv.url);
      let result = await extract();
      expect(result.questions.some((q) => q.originalText === 'How familiar are you with TypeScript?')).toBe(true);
      const matrix = result.questions.find(
        (q) => q.questionType === 'matrix' && q.originalText === 'Rate your experience'
      );
      expect(matrix).toBeDefined();
      expect(matrix?.subFields?.map((s) => s.label)).toEqual(['Python', 'SQL']);
      expect(matrix?.answerState).toBe('empty');
      await site.locator('#matrix input[name="sql"][value="Advanced"]').check();
      result = await extract();
      expect(result.questions.find((q) => q.questionType === 'matrix')?.answerState).toBe('has-value');
      await expect(panel.locator('#completed-section')).toContainText('Rate your experience');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('seeded unseen matrix layouts retain exact questions, row values and distinct ownership', async () => {
    const seeds = [7, 19, 41, 97];
    const blocks = seeds.map((seed, index) => {
      const id = `matrix-${seed}`;
      const caption = `Rate tools in set ${seed}`;
      const levels = index % 2 ? ['Foundational', 'Expert'] : ['Beginner', 'Advanced'];
      const rows = index % 2 ? ['SQL', 'Python'] : ['Python', 'SQL'];
      const cell = (row: string, level: string, col: number) => {
        const inputId = `${id}-${row}-${col}`;
        const input = `<input id="${inputId}" type="radio" name="${id}-${row}" value="v${seed}-${col}" ${row === rows[0] && col === 0 ? 'checked' : ''}>`;
        return index % 2
          ? `<td><div class="w${seed}"><label for="${inputId}">${level}</label>${input}</div></td>`
          : `<td><label>${input}${level}</label></td>`;
      };
      return `<div class="outer${seed}"><table id="${id}"><caption>${caption}</caption><thead><tr><th>Question</th>${levels.map((l) => `<th>${l}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr><th scope="row">${row} ${seed}</th>${levels.map((level, col) => cell(row, level, col)).join('')}</tr>`).join('')}</tbody></table></div>`;
    });
    const srv = await serverFor(
      `<!doctype html><html><body><main><h1>Application</h1><form>${blocks.join('')}</form></main></body></html>`
    );
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] },
          applypilotSettings: { autoFillEnabled: false, developerMode: false }
        })
      );
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Rate tools in set 97');
      const result = await worker.evaluate(async (url) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
        return (await chrome.tabs.sendMessage(tab!.id!, { type: 'applypilot:rescan' }))
          .result as UniversalExtractionResult;
      }, srv.url);
      expect(result.questions).toHaveLength(4);
      for (const [index, seed] of seeds.entries()) {
        const q = result.questions.find((q) => q.originalText === `Rate tools in set ${seed}`);
        expect(q).toBeDefined();
        expect(q?.questionType).toBe('matrix');
        expect(q?.answerState).toBe('empty');
        expect(q?.subFields?.map((s) => s.label)).toEqual(
          index % 2 ? [`SQL ${seed}`, `Python ${seed}`] : [`Python ${seed}`, `SQL ${seed}`]
        );
        expect(q?.subFields?.[0].currentValue).toBe(index % 2 ? 'Foundational' : 'Beginner');
      }
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('composite date completes only after every component is answered', async () => {
    const html =
      '<!doctype html><html><body><main><h1>Application</h1><form><div class="date-group"><h3>Graduation date</h3><select aria-label="Month"><option value="">Choose month</option><option value="05" selected>May</option><option value="06">June</option></select><select aria-label="Year"><option value="">Choose year</option><option value="2026">2026</option><option value="2027">2027</option></select></div></form></main></body></html>';
    const srv = await serverFor(html);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] },
          applypilotSettings: { autoFillEnabled: false, developerMode: false }
        })
      );
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Graduation date');
      const extract = () =>
        worker.evaluate(async (url) => {
          const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
          return (await chrome.tabs.sendMessage(tab!.id!, { type: 'applypilot:rescan' }))
            .result as UniversalExtractionResult;
        }, srv.url);
      let questions = (await extract()).questions;
      expect(questions).toHaveLength(1);
      expect(questions[0]).toMatchObject({
        originalText: 'Graduation date',
        questionType: 'composite-date',
        answerState: 'empty'
      });
      await expect(panel.locator('#completed-section')).toHaveCount(0);
      await site.getByLabel('Year').selectOption('2026');
      questions = (await extract()).questions;
      expect(questions[0]).toMatchObject({ questionType: 'composite-date', answerState: 'has-value' });
      await expect(panel.locator('#completed-section')).toContainText('Graduation date');
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });

  test('adjacent Other detail belongs to its choice without swallowing a follow-up question', async () => {
    const html = `<!doctype html><html><body><main><h1>Application</h1><form>
   <div><h3>Which work mode do you prefer?</h3><div><label><input type="radio" name="work" value="Remote">Remote</label></div><div><label><input type="radio" name="work" value="Other">Other</label><input type="text" placeholder="Please specify" required></div></div>
   <div><h3>Which tools have you used?</h3><div><label><input type="checkbox" value="SQL">SQL</label></div><div><label><input type="checkbox" value="Other">Other</label><input type="text" placeholder="Other tool"></div></div>
   <div><h3>What else should we know?</h3><div><input type="text" placeholder="Your answer"></div></div>
   </form></main></body></html>`;
    const srv = await serverFor(html);
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] },
          applypilotSettings: { autoFillEnabled: false, developerMode: false }
        })
      );
      const site = await context.newPage();
      await site.goto(srv.url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Which work mode do you prefer?');
      const result = await worker.evaluate(async (url) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
        return (await chrome.tabs.sendMessage(tab!.id!, { type: 'applypilot:rescan' }))
          .result as UniversalExtractionResult;
      }, srv.url);
      expect(result.questions.map((q) => q.originalText)).toEqual([
        'Which work mode do you prefer?',
        'Which tools have you used?',
        'What else should we know?'
      ]);
      expect(result.questions[0].subFields).toHaveLength(1);
      expect(result.questions[1].subFields).toHaveLength(1);
      expect(result.questions[2].subFields).toBeUndefined();
    } finally {
      await context.close();
      cleanup();
      await srv.close();
    }
  });
});

test.describe('Precision and constraints', () => {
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
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    return {
      url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`,
      close: () => new Promise<void>((r) => server.close(() => r()))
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
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, diagnostics: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async (profile) => {
        await chrome.storage.local.set({
          candidate: profile,
          applypilotSettings: { autoFillEnabled: true, developerMode: true }
        });
      }, verifiedProfile());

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
      const result = await worker.evaluate(async (url) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
        return (await chrome.tabs.sendMessage(tab!.id!, { type: 'applypilot:rescan' }))
          .result as UniversalExtractionResult;
      }, srv.url);

      const questions = result.questions;
      const byText = (re: RegExp) => questions.filter((q) => re.test(q.originalText));

      // Checkbox group must be ONE required logical question with maxSelect=3, NOT individual optional options!
      const core = byText(/core areas of interest/i);
      expect(core).toHaveLength(1);
      expect(core[0].questionType).toBe('checkbox-group');
      expect(core[0].required).toBe('required');
      expect(core[0].limits.maxSelect).toBe(3);
      expect(core[0].options).toEqual(['Systems', 'Frontend', 'Data', 'ML', 'Security']);
      expect(
        questions.some((q) => ['Systems', 'Frontend', 'Data', 'ML', 'Security'].includes(q.originalText))
      ).toBe(false);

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
      await site.locator('#dynamic-slot').evaluate((el) => {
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
});
