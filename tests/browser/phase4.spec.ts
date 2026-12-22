import { test, expect } from '@playwright/test';
import http from 'node:http';
import { launchTestExtension } from './ext-helper';

test('Phase 4: persistent cross-application reuse, stale review and same-URL revocation', async () => {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end('<h1>Engineer at Acme</h1><form><label>Full name<input id="name"></label><label>Resume<input type="file"></label><label>Describe distributed systems experience<textarea id="answer"></textarea></label><label>Why this company?<textarea id="company-answer"></textarea></label></form>');
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    await worker.evaluate(async () =>
      chrome.storage.local.set({
        candidate: {
          version: 1,
          onboardingStarted: true,
          knowledge: { name: 'Test Person', projects: [{ name: 'Store', description: 'replication fault tolerance' }] },
          documents: [],
          projects: []
        }
      })
    );
    const page = await context.newPage();
    await page.goto(url + '/a');
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await panel.getByRole('button', { name: 'This application', exact: true }).click();
    await panel.locator('#start-scan-btn').click();

    const q = 'Describe distributed systems experience';
    await panel.getByLabel('Answer ' + q, { exact: true }).fill('I tested replication and recovery.');
    await panel.getByLabel('Reuse scope ' + q, { exact: true }).selectOption('technical');
    await panel.getByRole('button', { name: 'Save & Autofill ' + q, exact: true }).click();
    await expect(page.locator('#answer')).toHaveValue('I tested replication and recovery.');

    // Cross-document navigation invalidates previous session -> fresh Start Scan required.
    await page.goto(url + '/b');
    await expect(panel.locator('#start-scan-btn')).toBeVisible();
    await panel.locator('#start-scan-btn').click();
    await expect(panel.getByLabel('Answer ' + q, { exact: true })).toHaveValue('I tested replication and recovery.');

    await panel.getByLabel('Answer Why this company?', { exact: true }).fill('Acme matches my interests.');
    await panel.getByRole('button', { name: 'Save & Autofill Why this company?', exact: true }).click();
    await expect(page.locator('#company-answer')).toHaveValue('Acme matches my interests.');

    await panel.getByLabel('Autofill new fields during this application').check();
    const old = await worker.evaluate(async url => {
      const tabs = await chrome.tabs.query({ url: url + '/*' });
      return (await chrome.tabs.sendMessage(tabs[0].id!, { type: 'applypilot:rescan' })).result;
    }, url);
    await page.evaluate(() => {
      document.querySelector('h1')!.textContent = 'Designer at Other';
      (document.querySelector('#company-answer') as HTMLTextAreaElement).value = '';
    });
    const staleFill = await worker.evaluate(async ({ url, old }) => {
      const tabs = await chrome.tabs.query({ url: url + '/*' });
      return chrome.tabs.sendMessage(tabs[0].id!, {
        type: 'applypilot:fill',
        applicationSession: old.application.session,
        items: [{ key: old.detectedFields.find((f: { label: string }) => f.label === 'Why this company?').key, type: 'textarea', value: 'Wrong company' }]
      });
    }, { url, old });
    expect(staleFill.ok).toBe(false);
    await expect(page.locator('#company-answer')).toHaveValue('');
    await expect(panel.getByLabel('Autofill new fields during this application')).not.toBeChecked();
    await expect(panel.getByLabel('Answer Why this company?', { exact: true })).toHaveValue('');

    await worker.evaluate(async () => {
      const { candidate } = await chrome.storage.local.get('candidate');
      const s = candidate as { knowledge: { projects: Array<{ description: string }> } };
      s.knowledge.projects[0].description = 'Changed source';
      await chrome.storage.local.set({ candidate: s });
    });
    await expect(panel.locator('#scan-results')).toContainText('review');
    await expect(panel.getByLabel('Answer ' + q, { exact: true })).toHaveValue('');
  } finally {
    await context.close();
    cleanup();
    await new Promise<void>(r => server.close(() => r()));
  }
});
