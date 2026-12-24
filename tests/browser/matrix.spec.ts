import { candidate, data } from '../curated/materialize';
import { launchTestExtension } from './ext-helper';
import http from 'node:http';
import { expect, test } from '@playwright/test';
import { candidates } from '../benchmark/corpus';
import { formScenario } from '../benchmark/forms';

test.describe('curated', () => {
  const fixtures: Record<string, string> = {
    'AP-301': '<label for="random-82">Full name</label><input id="random-82" data-target>',
    'AP-302': '<label>Email *<input data-target required></label>',
    'AP-303': '<div><div>Email</div><div><input data-target></div></div>',
    'AP-304': '<table><tr><td>City</td><td><input data-target></td></tr></table>',
    'AP-306': '<input data-target aria-label="First name" placeholder="Last name">',
    'AP-308':
      '<label>Email<input data-target aria-describedby="help"></label><p id="help">Enter personal email</p>',
    'AP-309': '<input data-target autocomplete="family-name">',
    'AP-311': '<input id="field_9837" data-target data-expect-empty>',
    'AP-313':
      '<div><label>Candidate email<input data-target></label></div><div><label>Manager email<input id="mgr" data-untouched></label></div>',
    'AP-316': '<label><span>Given</span> <span>name</span><input data-target></label>',
    'AP-318': '<input data-target aria-label="LinkedIn URL">',
    'AP-321': '<div role="listitem"><div role="heading">Email</div><input data-target></div>',
    'AP-390':
      '<label style="display:none">Full name<input id="hp" data-untouched></label><label>Email<input data-target></label>'
  };
  for (const [id, html] of Object.entries(fixtures))
    test(`curated ${id}`, async () => {
      const spec = data.cases.find((c) => c.id === id)!;
      const server = http.createServer((_req, res) => {
        res.setHeader('content-type', 'text/html');
        res.end(
          `<h1>Internship application</h1><form>${html}</form><input type="hidden" id="unrelated" value="untouched">`
        );
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      const harness = await launchTestExtension({ grantLocalhost: true });
      try {
        const worker =
          harness.context.serviceWorkers()[0] || (await harness.context.waitForEvent('serviceworker'));
        await worker.evaluate(
          async (knowledge) =>
            chrome.storage.local.set({
              candidate: { version: 1, onboardingStarted: true, documents: [], projects: [], knowledge }
            }),
          candidate()
        );
        const site = await harness.context.newPage();
        await site.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}`);
        const panel = await harness.context.newPage();
        await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
        if (id === 'AP-390') {
          await expect(site.locator('[data-target]')).toHaveValue('mira@example.test', { timeout: 8000 });
        } else if (spec.expected_action === 'fill') {
          await expect(site.locator('[data-target]')).toHaveValue(spec.expected_value!, { timeout: 8000 });
        } else {
          await panel.waitForTimeout(600);
          await expect(site.locator('[data-target]')).toHaveValue('');
        }
        if (await site.locator('[data-untouched]').count()) {
          await expect(site.locator('[data-untouched]')).toHaveValue('');
        }
        await expect(site.locator('#unrelated')).toHaveValue('untouched');
      } finally {
        await harness.context.close();
        harness.cleanup();
        await new Promise<void>((r) => server.close(() => r()));
      }
    });
});

test.describe('generated', () => {
  // Explicit opt-in keeps 100 browser scenarios out of the quick regression command.
  const enabled = process.env.GENERATED_FORMS === '1';
  for (let index = 0; index < 100; index++) {
    const scenario = formScenario(index);
    test(`generated ${scenario.id}`, async () => {
      test.skip(!enabled, 'Run npm run test:generated');
      const server = http.createServer((_req, res) => {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(scenario.html);
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const harness = await launchTestExtension({ grantLocalhost: true });
      try {
        const worker =
          harness.context.serviceWorkers()[0] || (await harness.context.waitForEvent('serviceworker'));
        await worker.evaluate(async (knowledge) => {
          await chrome.storage.local.set({
            candidate: { version: 1, onboardingStarted: true, documents: [], projects: [], knowledge }
          });
        }, candidates()[0]);
        const site = await harness.context.newPage();
        await site.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
        const cdp = await harness.context.newCDPSession(site);
        await cdp.send('Performance.enable');
        const before = await cdp.send('Performance.getMetrics');
        const start = performance.now();
        const panel = await harness.context.newPage();
        await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
        await expect(site.locator('[data-oracle=name]')).toHaveValue(scenario.expected.name, { timeout: 8000 });
        if (['conditional', 'multistep'].includes(scenario.behavior))
          await site.getByRole('button', { name: 'Continue' }).click();
        await expect(site.locator('[data-oracle=email]')).toHaveValue(scenario.expected.email, { timeout: 8000 });
        const after = await cdp.send('Performance.getMetrics');
        const metric = (data: typeof after, name: string) =>
          data.metrics.find((m) => m.name === name)?.value ?? null;
        await test
          .info()
          .attach('measurement', {
            body: JSON.stringify({
              scenario: scenario.id,
              activationToFillMs: performance.now() - start,
              heapBefore: metric(before, 'JSHeapUsedSize'),
              heapAfter: metric(after, 'JSHeapUsedSize'),
              taskSecondsBefore: metric(before, 'TaskDuration'),
              taskSecondsAfter: metric(after, 'TaskDuration')
            }),
            contentType: 'application/json'
          });
      } finally {
        await harness.context.close();
        harness.cleanup();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  }
});
