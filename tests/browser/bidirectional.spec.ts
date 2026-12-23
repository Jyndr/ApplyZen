import { test, expect } from '@playwright/test';
import http from 'node:http';
import { launchTestExtension } from './ext-helper';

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
      education: [{ institution: 'Central University', degree: 'B.S.', specialization: 'CS', startYear: '2022', graduationYear: '2026', grade: '3.9', notes: '' }],
      experience: [],
      skills: ['TypeScript', 'React'],
      achievements: [],
      preferences: { workMode: ['Remote'], relocation: 'Yes', workAuthorization: 'Authorized', noticePeriod: 'Immediate' },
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
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`,
    close: () => new Promise<void>(r => server.close(() => r()))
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
    await worker.evaluate(async p => {
      await chrome.storage.local.set({ candidate: p, applypilotSettings: { autoFillEnabled: true, developerMode: false } });
    }, profile());

    const site = await context.newPage();
    await site.goto(srv.url);
    // Attach an existing file directly on the page before opening the side panel.
    await site.locator('#cv').setInputFiles({ name: 'taylor-cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });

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
    if (!(await completed.evaluate(el => (el as HTMLDetailsElement).open))) await completed.locator('> summary').click();
    await expect(completed).toContainText('Backend, Frontend');

    // 6. Website -> Side panel manual fill removes question from unresolved without manual Rescan
    await expect(panel.getByLabel('Short headline')).toBeVisible();
    await site.locator('#headline').fill('Systems Engineer');
    await expect(panel.locator('.ui-q-card', { hasText: 'Short headline' })).toHaveCount(0, { timeout: 5000 });
    if (!(await completed.evaluate(el => (el as HTMLDetailsElement).open))) await completed.locator('> summary').click();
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
