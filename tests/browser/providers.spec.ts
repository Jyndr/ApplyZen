import { type FixtureStorage, launchTestExtension, seedResumeProvider } from './ext-helper';
import http from 'node:http';
import { expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { type UniversalQuestion } from '../../src/core/questions/question-model';
import { PDFDocument } from 'pdf-lib';

test.describe('ai byok', () => {
  test('first run validates a provider, retries extraction, approves evidence and reuses unchanged originals', async () => {
    const { context, cleanup } = await launchTestExtension({ grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(() => {
        let listRequests = 0;
        const calls: string[] = [];
        (globalThis as any).__resumeCalls = calls;
        globalThis.fetch = async (input, init) => {
          if (String(input).endsWith('/models')) {
            if (!listRequests++) return Response.json({}, { status: 401 });
            return Response.json({ data: [{ id: 'gpt-test' }] });
          }
          const body = JSON.parse(String(init?.body));
          const resume = body.text.format.name === 'applyzen_resume';
          if (resume) calls.push(JSON.parse(body.input).resumeText);
          const result = resume ? {
            facts: [
              { path: 'name', value: 'Sorevan Patel', sourceExcerpt: calls.length === 1 ? 'Absent' : 'Sorevan Patel', uncertain: false },
              { path: 'education.0.institution', value: 'Example University', sourceExcerpt: 'Example University', uncertain: false },
              { path: 'education.0.graduationYear', value: '2024', sourceExcerpt: 'Example University 2024', uncertain: true }
            ], warnings: []
          } : { ok: true };
          return Response.json({
            status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(result) }] }],
            usage: { input_tokens: 60, output_tokens: 25 }
          });
        };
      });
      const panel = await context.newPage();
      await panel.setViewportSize({ width: 360, height: 720 });
      await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html?panel=upload');
      await expect(panel.getByRole('heading', { name: 'Connect your AI provider' })).toBeVisible();
      await expect(panel.locator('#document')).toBeHidden();
      await expect(panel.locator('#setup-continue')).toBeDisabled();
      expect(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await panel.getByRole('button', { name: 'OpenAI', exact: true }).click();
      await panel.locator('#ai-api-key').fill('invalid-synthetic');
      await panel.locator('#ai-validate').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('rejected');
      await expect(panel.locator('#setup-continue')).toBeDisabled();
      await panel.locator('#ai-api-key').fill('valid-synthetic');
      await panel.locator('#ai-validate').click();
      await expect(panel.locator('#ai-model option')).toHaveCount(2);
      await expect(panel.locator('#setup-continue')).toBeDisabled();
      await panel.locator('#ai-model').selectOption('gpt-test');
      await panel.locator('#ai-save').click();
      await panel.locator('#setup-continue').click();
      const source = 'Sorevan Patel\nfixture@example.test\nEDUCATION\nExample University 2024\nSKILLS\nTypeScript';
      const upload = (text: string, name = 'original.txt') =>
        panel.locator('#document').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
      await upload(source);
      const candidate = () => worker.evaluate(async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate);
      await expect(panel.getByRole('button', { name: 'Retry AI extraction' })).toBeVisible();
      expect((await candidate()).documents[0]).toMatchObject({ pendingReview: true, interpretationFailed: true });
      await panel.getByRole('button', { name: 'Retry AI extraction' }).click();
      await expect(panel.locator('#status')).toContainText('Review the extracted facts');
      await expect(panel.getByText('Sources and individual approvals')).toHaveCount(0);
      await expect(panel.getByLabel('Full name', {exact:true})).toHaveValue('Sorevan Patel');
      await panel.locator('#learn-profile').click();
      await panel.getByRole('button', { name: 'Yes, learn my profile' }).click();
      await expect(panel.locator('#start-scan-btn')).toBeVisible();
      const saved = await candidate();
      expect(saved.documents).toHaveLength(1);
      expect(saved.knowledge.education).toHaveLength(1);
      expect(saved.knowledge.provenance.name).toMatchObject({
        origin: 'user-reviewed', method: 'parser', sourceHash: saved.documents[0].hash
      });
      expect(saved.knowledge.provenance['education.0.graduationYear']).toMatchObject({
        origin: 'ai-generated', uncertain: true
      });
      await panel.reload();
      await panel.locator('#open-profile-btn').click();
      await panel.locator('#nav-resumes').click();
      await upload(source, 'renamed.txt');
      await expect(panel.locator('#status')).toContainText('Duplicate');
      await panel.locator('#nav-resumes').click();
      await upload(source + '\nReact');
      await expect(panel.locator('#status')).toContainText('Review the extracted facts');
      const documents = (await candidate()).documents;
      expect(documents).toHaveLength(2);
      expect(documents[0].hash).not.toBe(documents[1].hash);
      const calls = await worker.evaluate(() => (globalThis as any).__resumeCalls as string[]);
      expect(calls).toHaveLength(3);
      expect(calls.join('')).not.toContain('fixture@example.test');
      const local = await worker.evaluate(() => chrome.storage.local.get<FixtureStorage>(null));
      expect(local.applypilotSettings.pageAiConsent).toBe(false);
      expect(Object.keys(local.applypilotResumeIntelligence)).toHaveLength(2);
      const { applypilotAiVault: _vault, ...nonCredentialStorage } = local;
      expect(JSON.stringify(nonCredentialStorage)).not.toContain('valid-synthetic');
      expect(local.applypilotAiVault.apiKey).toBe('valid-synthetic');
      const usage = Object.values(local.applyzenProviderUsage);
      expect(usage.reduce((n, r) => n + r.posts, 0)).toBe(3);
      expect(usage.reduce((n, r) => n + r.extractionHits, 0)).toBe(1);
      expect(usage.reduce((n, r) => n + r.inputTokens, 0)).toBe(180);
      expect(JSON.stringify(usage)).not.toContain('Sorevan');
      const originals = await panel.evaluate(async () => {
        const db = await new Promise<IDBDatabase>(resolve => {
          const req = indexedDB.open('applypilot-files');
          req.onsuccess = () => resolve(req.result);
        });
        const files = await new Promise<File[]>(resolve => {
          const req = db.transaction('resumes').objectStore('resumes').getAll();
          req.onsuccess = () => resolve(req.result);
        });
        db.close();
        return Promise.all(files.map(async file => [file.name, await file.text()]));
      });
      expect(originals).toEqual(expect.arrayContaining([['original.txt', source], ['original.txt', source + '\nReact']]));
    } finally {
      await context.close();
      cleanup();
    }
  });

  test('BYOK settings validate, encrypt, unlock, change model and remove a selected provider', async () => {
    const { context, cleanup } = await launchTestExtension({ grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] }
        });
        globalThis.fetch = async (input, init) => {
          const url = String(input);
          if (url.endsWith('/models'))
            return new Response(JSON.stringify({ data: [{ id: 'gpt-test' }, { id: 'gpt-next' }] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            });
          if (url.endsWith('/responses'))
            return new Response(
              JSON.stringify({
                status: 'completed',
                output: [{ content: [{ type: 'output_text', text: '{"ok":true}' }] }],
                usage: { input_tokens: 4, output_tokens: 2 }
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          throw Error(`Unexpected provider URL ${url}`);
        };
      });
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html?panel=profile`);
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('No provider configured');
      await panel.evaluate(() => {
        chrome.permissions.request = async () => {
          throw Error('Unexpected permission request for already authorized provider');
        };
      });
      await expect(panel.locator('#ai-storage')).toHaveCount(0);
      await panel.locator('#ai-provider').selectOption('openai');
      await expect(panel.locator('#provider-access')).toHaveText('Granted');
      // Simulate revocation between visits while retaining the real browser grant for the adapter test.
      await panel.evaluate(() => {
        const contains = chrome.permissions.contains.bind(chrome.permissions);
        chrome.permissions.contains = async (permission) =>
          permission.origins?.includes('https://api.openai.com/*') ? false : contains(permission);
      });
      await panel.locator('#nav-profile').click();
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#provider-access')).toHaveText('Not granted');
      await panel.reload();
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('No provider configured');
      await panel.evaluate(() => {
        chrome.permissions.request = async () => {
          throw Error('Unexpected permission request for already authorized provider');
        };
      });
      await expect(panel.locator('#ai-storage')).toHaveCount(0);
      await panel.locator('#ai-provider').selectOption('openai');
      await panel.locator('#ai-api-key').fill('private-browser-key');
      await panel.locator('#ai-validate').click();
      await expect(panel.locator('#ai-model option')).toHaveCount(3);
      await panel.locator('#ai-model').selectOption('gpt-test');
      await expect(panel.locator('#secret-field')).toBeHidden();
      await panel.locator('#ai-consent-confirm').check();
      await panel.locator('#ai-save').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('OpenAI · gpt-test · ready');
      const vault = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('applypilotAiVault')).applypilotAiVault
      );
      expect(vault.provider).toBe('openai');
      expect(vault.model).toBe('gpt-test');
      await expect(panel.locator('#secret-field')).toBeHidden();
      await expect(panel.locator('#ai-api-key')).toHaveValue('');
      await expect(panel.locator('#provider-access')).toHaveText('Granted');
      await panel.locator('#ai-model').selectOption('gpt-next');
      await panel.locator('#ai-save').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('OpenAI · gpt-next · ready');
      // Clearing session storage simulates a browser restart — key remains ready with no unlock prompt!
      await worker.evaluate(() => chrome.storage.session.remove('applypilotAiSession'));
      await panel.reload();
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('OpenAI · gpt-next · ready');
      await expect(panel.locator('#ai-unlock')).toBeHidden();
      // Exported profile JSON never contains the saved API key.
      await panel.getByText('Data & privacy', { exact: true }).click();
      const dlPromise = panel.waitForEvent('download');
      await panel.locator('#export').click();
      const dlFile = await dlPromise;
      const exported = await (await import('node:fs/promises')).readFile((await dlFile.path())!, 'utf8');
      expect(exported).not.toContain('private-browser-key');
      panel.once('dialog', (d) => d.accept());
      await panel.locator('#ai-remove').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('No provider configured');
      expect(
        await worker.evaluate(async () => (await chrome.storage.local.get<FixtureStorage>('applypilotAiVault')).applypilotAiVault)
      ).toBeUndefined();
    } finally {
      await context.close();
      cleanup();
    }
  });

  test('website content cannot invoke the credential-bearing background AI API', async () => {
    const site = http.createServer((_req, res) => res.end('<h1>Application</h1>'));
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${(site.address() as { port: number }).port}/`);
      const tab = page.context().pages();
      expect(tab).toContain(page);
      const url = page.url();
      const chromeTab = await worker.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0], url);
      const injected = await worker.evaluate(
        async (id) =>
          chrome.scripting.executeScript({
            target: { tabId: id },
            func: () => chrome.runtime.sendMessage({ type: 'applypilot:ai:status' })
          }),
        chromeTab.id!
      );
      expect(injected[0].result).toMatchObject({ ok: false });
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => site.close(() => r()));
    }
  });

  test('migrates a legacy encrypted API key on one final unlock and stays ready across full browser restarts', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { chromium } = await import('@playwright/test');
    const { sealKey } = await import('../../src/ai/credential-manager');
    const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'applyzen-persist-ext-'));
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'applyzen-persist-prof-'));
    fs.cpSync(path.resolve('dist'), extDir, { recursive: true });
    const manifestPath = path.join(extDir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.host_permissions = ['https://api.openai.com/*'];
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    const browserName = process.env.APPLYZEN_BROWSER;
    const brave = browserName === 'brave';
    const useCdp = browserName === 'chrome' || browserName === 'edge';
    const launch = async () => {
      const ctx = await chromium.launchPersistentContext(profileDir, {
        ...(brave ? { executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' } : { channel: useCdp ? 'chrome' : 'chromium' }),
        headless: true,
        ...(useCdp ? { ignoreDefaultArgs: ['--disable-extensions'] } : {}),
        args: useCdp
          ? ['--enable-unsafe-extension-debugging']
          : [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`]
      });
      if (useCdp) {
        const cdp = await ctx.browser()!.newBrowserCDPSession();
        await cdp.send('Extensions.loadUnpacked', { path: extDir });
      }
      return ctx;
    };
    const encryptedKey = await sealKey('legacy-restart-key-1234', 'legacy-password-123');
    try {
      // Launch 1: seed legacy encrypted vault and verify one-time migration prompt.
      let ctx = await launch();
      let worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
      await worker.evaluate(async (enc) => {
        await chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] },
          applypilotSettings: { aiEnabled: true, pageAiConsent: true, aiConsentProvider: 'openai' },
          applypilotAiVault: { provider: 'openai', model: 'gpt-test', revision: 'mig-r1', encryptedKey: enc }
        });
        globalThis.fetch = async () =>
          Response.json({ data: [{ id: 'gpt-test' }] });
      }, encryptedKey);
      let panel = await ctx.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html?panel=settings`);
      await expect(panel.locator('#ai-unlock')).toBeVisible();
      await panel.locator('#ai-unlock-secret').fill('wrong-password-123');
      await panel.locator('#ai-unlock').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('incorrect');
      await panel.locator('#ai-unlock-secret').fill('legacy-password-123');
      await panel.locator('#ai-unlock').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('ready. You will not need to enter a password again.');
      const migrated = await worker.evaluate(
        async () => (await chrome.storage.local.get<any>('applypilotAiVault')).applypilotAiVault
      );
      expect(migrated.apiKey).toBe('legacy-restart-key-1234');
      expect(migrated.encryptedKey).toBeUndefined();
      await ctx.close();

      // Launch 2: full browser restart — key stays ready with NO password prompt.
      ctx = await launch();
      worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
      panel = await ctx.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html?panel=settings`);
      await expect(panel.locator('#ai-connection-status')).toContainText('OpenAI · gpt-test · ready');
      await expect(panel.locator('#ai-unlock')).toBeHidden();
      await expect(panel.locator('#secret-field')).toBeHidden();
      const status = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'applypilot:ai:status' }));
      expect(status).toMatchObject({ ok: true, data: { configured: true, unlocked: true, hasVault: false } });
      await ctx.close();
    } finally {
      fs.rmSync(extDir, { recursive: true, force: true });
      fs.rmSync(profileDir, { recursive: true, force: true });
    }
  });

  test('switches explicitly from Gemini to OpenRouter and replaces the active credential', async () => {
    const { context, cleanup } = await launchTestExtension({ grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] }
        });
        (globalThis as any).__providerHosts = [];
        globalThis.fetch = async (input, init) => {
          const url = String(input);
          (globalThis as any).__providerHosts.push(new URL(url).host);
          if (url.includes('generativelanguage.googleapis.com') && url.includes('/models?'))
            return new Response(
              JSON.stringify({
                models: [{ name: 'models/gemini-test', supportedGenerationMethods: ['generateContent'] }]
              }),
              { status: 200 }
            );
          if (url.includes('generativelanguage.googleapis.com'))
            return new Response(
              JSON.stringify({
                candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }]
              }),
              { status: 200 }
            );
          if (url.endsWith('/models/user'))
            return new Response(
              JSON.stringify({
                data: [
                  {
                    id: 'vendor/model',
                    supported_parameters: ['structured_outputs'],
                    architecture: { output_modalities: ['text'] }
                  }
                ]
              }),
              { status: 200 }
            );
          if (url.endsWith('/chat/completions'))
            return new Response(
              JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }] }),
              { status: 200 }
            );
          throw Error('Unexpected provider URL');
        };
      });
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html?panel=profile`);
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#ai-storage')).toHaveCount(0);
      await panel.locator('#ai-provider').selectOption('gemini');
      await panel.locator('#ai-api-key').fill('synthetic-gemini-key');
      await panel.locator('#ai-validate').click();
      await expect(panel.locator('#ai-model option')).toHaveCount(2);
      await panel.locator('#ai-model').selectOption('gemini-test');
      await panel.locator('#ai-consent-confirm').check();
      await panel.locator('#ai-save').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('Google Gemini · gemini-test · ready');
      await panel.locator('#ai-provider').selectOption('openrouter');
      await panel.locator('#ai-api-key').fill('synthetic-router-key');
      await panel.locator('#ai-validate').click();
      await expect(panel.locator('#ai-model option')).toHaveCount(2);
      await panel.locator('#ai-model').selectOption('vendor/model');
      await panel.locator('#ai-consent-confirm').check();
      await panel.locator('#ai-save').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('OpenRouter · vendor/model · ready');
      const stored = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('applypilotAiVault')).applypilotAiVault
      );
      expect(stored.provider).toBe('openrouter');
      expect(stored.model).toBe('vendor/model');
      const hosts = await worker.evaluate(() => (globalThis as any).__providerHosts);
      expect(hosts).toContain('generativelanguage.googleapis.com');
      expect(hosts).toContain('openrouter.ai');
    } finally {
      await context.close();
      cleanup();
    }
  });

  test('shows Gemini billing guidance, recommends available nondeprecated models and preserves manual selection', async () => {
    const { context, cleanup } = await launchTestExtension({ grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(() => {
        globalThis.fetch = async (input) => {
          const url = String(input);
          if (url.includes('generativelanguage.googleapis.com') && url.includes('/models?'))
            return new Response(
              JSON.stringify({
                models: [
                  { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
                  { name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', supportedGenerationMethods: ['generateContent'] },
                  { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
                  { name: 'models/gemini-3.1-pro', displayName: 'Gemini 3.1 Pro', supportedGenerationMethods: ['generateContent'] }
                ]
              }),
              { status: 200 }
            );
          if (url.includes('generativelanguage.googleapis.com') && url.includes(':generateContent'))
            return new Response(
              JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }] }),
              { status: 200 }
            );
          if (url.includes('openrouter.ai/api/v1/models/user'))
            return new Response(
              JSON.stringify({
                data: [
                  { id: 'vendor/paid', name: 'Paid Model', context_length: 64000, pricing: { prompt: '0.001', completion: '0.002' }, supported_parameters: ['structured_outputs'], architecture: { output_modalities: ['text'] } },
                  { id: 'vendor/free', name: 'Free Model', context_length: 64000, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['structured_outputs'], architecture: { output_modalities: ['text'] } },
                  { id: 'openrouter/free', name: 'Free Models Router', context_length: 128000, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['structured_outputs'], architecture: { output_modalities: ['text'] } }
                ]
              }),
              { status: 200 }
            );
          if (url.includes('api.openai.com/v1/models'))
            return new Response(
              JSON.stringify({ data: [{ id: 'gpt-5.4-nano' }, { id: 'gpt-5.4-mini' }] }),
              { status: 200 }
            );
          throw Error('Unexpected provider URL: ' + url);
        };
      });
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);

      // Gemini recommends a lightweight model for use with a billed project.
      await panel.locator('#provider-choices button[data-provider="gemini"]').click();
      await panel.locator('#ai-api-key').fill('synthetic-gemini-free-key');
      await panel.locator('#ai-validate').click();
      await expect(panel.locator('#ai-model')).toHaveValue('gemini-3.5-flash-lite');
      await expect(panel.locator('#ai-model')).toContainText('Recommended · Gemini API · use paid billing');
      await expect(panel.locator('#key-hint')).toContainText('billing-enabled Gemini API project');
      await expect(panel.locator('#ai-model')).not.toContainText('Gemini 2.5 Flash');
      await panel.locator('#more-models').click();
      await expect(panel.locator('#ai-model')).toContainText('Deprecated by provider');

      // Manual paid choice is preserved when toggling expanded list and when saving.
      await panel.locator('#ai-model').selectOption('gemini-3.1-pro');
      await panel.locator('#more-models').click();
      await expect(panel.locator('#ai-model')).toHaveValue('gemini-3.1-pro');
      await panel.locator('#ai-consent-confirm').check();
      await panel.locator('#ai-save').click();
      await expect(panel.locator('#ai-connection-status')).toContainText('gemini-3.1-pro');

      // OpenRouter auto-preselects openrouter/free (NOT paid model).
      await panel.locator('#provider-choices button[data-provider="openrouter"]').click();
      await panel.locator('#ai-api-key').fill('synthetic-openrouter-free-key');
      await panel.locator('#ai-validate').click();
      await expect(panel.locator('#ai-model')).toHaveValue('openrouter/free');
      await expect(panel.locator('#ai-model')).toContainText('Free tier · auto-routes free models');
      await expect(panel.locator('#ai-model')).toContainText('Paid · optional upgrade');

      // OpenAI clearly states no ongoing free API tier and labels models Paid API.
      await panel.locator('#provider-choices button[data-provider="openai"]').click();
      await expect(panel.locator('#key-hint')).toContainText('No ongoing free API tier');
      await panel.locator('#ai-api-key').fill('synthetic-openai-key');
      await panel.locator('#ai-validate').click();
      await expect(panel.locator('#ai-model')).toHaveValue('gpt-5.4-nano');
      await expect(panel.locator('#ai-model')).toContainText('Paid API');
    } finally {
      await context.close();
      cleanup();
    }
  });
});

test.describe('Page assistance', () => {
  async function mockConfiguredOpenai(context: BrowserContext, worker: Worker) {
    await worker.evaluate(() => {
      (globalThis as any).__aiRequests = [];
      globalThis.fetch = async (input, init) => {
        const url = String(input);
        if (url.endsWith('/models'))
          return new Response(JSON.stringify({ data: [{ id: 'gpt-test' }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        if (!url.endsWith('/responses')) throw Error(`Unexpected provider URL ${url}`);
        const body = JSON.parse(String(init?.body)),
          kind = body.text.format.name,
          payload = JSON.parse(body.input);
        (globalThis as any).__aiRequests.push({ kind, payload });
        const interpretation = {
          intent: 'Describe verified work',
          requiredInformation: ['approved evidence'],
          jobDependent: false,
          expectedFormat: 'paragraph',
          constraints: []
        };
        const answer = (r: any, sharedEvidence: any[] = []) => {
          const ev = [
            ...(r.evidence || []),
            ...(r.evidenceIds || []).map((id: string) => sharedEvidence.find((e) => e.id === id)).filter(Boolean)
          ];
          return {
            questionId: r.question.id,
            interpretation,
            proposedAnswer: /challenges?/i.test(r.question.text)
              ? 'I built a distributed cache using Redis and solved recovery challenges.'
              : 'I built a distributed cache using Redis.',
            supportingEvidenceIds: ev.length ? [ev[0].id] : [],
            unsupportedClaims: [],
            uncertainClaims: [],
            clarificationRequired: false
          };
        };
        const value =
          kind === 'applyzen_connection'
            ? { ok: true }
            : kind === 'applyzen_resume'
              ? {
                  facts: [{ path: 'skills.0', value: 'RareToolX', sourceExcerpt: 'RareToolX', uncertain: false }],
                  warnings: []
                }
              : kind === 'applyzen_batch'
                ? { results: payload.questions.map((q: any) => answer(q, payload.evidence || [])) }
                : answer(payload);
        return new Response(
          JSON.stringify({
            status: 'completed',
            output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }],
            usage: { input_tokens: 75, output_tokens: 30 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };
    });
    const config = await context.newPage();
    await config.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const saved = await config.evaluate(async () => {
      const response = await chrome.runtime.sendMessage({
        type: 'applypilot:ai:save',
        provider: 'openai',
        model: 'gpt-test',
        key: 'synthetic-key',
        secret: 'synthetic-unlock-secret'
      });
      await chrome.storage.local.set({
        applypilotSettings: {
          autoFillEnabled: true,
          autoFillAiAnswers: false,
          developerMode: false,
          aiEnabled: true,
          pageAiConsent: true
        }
      });
      return response;
    });
    expect(saved).toMatchObject({ ok: true });
    await config.close();
  }

  test('StackCart fills verified facts and separates grounded suggestions, missing facts and validation errors', async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(`<h1>Software Engineer at StackCart</h1><form>
        <label>Which position are you applying for?<select id="position"><option value="">Choose</option><option>Software Engineer</option><option>Designer</option></select></label>
        <fieldset><legend>Do you have prior experience?</legend>
          <label><input type="radio" name="prior" value="Yes">Yes</label>
          <label><input type="radio" name="prior" value="No">No</label></fieldset>
        <label>Preferred work type<select id="mode"><option value="">Choose</option><option>Work from home</option><option>Hybrid</option></select></label>
        <label>How soon can you join?<select id="join"><option value="">Choose</option><option>Immediately</option><option>30 days</option></select></label>
        <label>Are you currently working somewhere?<select id="current"><option value="">Choose</option><option>Yes</option><option>No</option></select></label>
        <label>What makes you a good fit for this role?<textarea id="fit"></textarea></label>
        <label>Describe your other project<textarea id="invalid"></textarea></label>
      </form>`);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            documents: [],
            projects: [],
            knowledge: {
              preferences: { workMode: ['Remote'], noticePeriod: 'Immediate' },
              experience: [{ company: 'Beta', role: 'Intern', endDate: '2025-05' }],
              projects: [
                {
                  name: 'StreamCache',
                  description: 'Distributed Redis cache service.',
                  repository: 'https://github.com/example/stream'
                }
              ],
              education: [{ institution: 'Example College', degree: 'B.Tech' }],
              skills: ['Redis', 'TypeScript'],
              provenance: {
                'projects.0': { origin: 'user-reviewed' },
                'experience.0': { origin: 'user-provided' },
                preferences: { origin: 'user-provided' }
              }
            }
          }
        })
      );
      await mockConfiguredOpenai(context, worker);
      await worker.evaluate(() => {
        (globalThis as any).__aiRequests = [];
        globalThis.fetch = async (_input, init) => {
          const payload = JSON.parse(JSON.parse(String(init?.body)).input);
          const results = payload.questions
            .map(({ question: q, correctionHint }: any) => {
              const corrected = q.id === 'q7' && !!correctionHint;
              const missing = q.text.startsWith('Are you currently');
              const fit = q.text.includes('good fit');
              const prior = q.text.includes('prior experience');
              const position = q.text.includes('position');
              const mode = q.text.includes('work type');
              const join = q.text.includes('how soon') || q.text.toLowerCase().includes('how soon');
              const proposedAnswer = corrected ? 'StreamCache is a distributed Redis cache service.' : missing
                ? ''
                : position
                  ? 'Software Engineer'
                  : prior
                    ? 'Yes'
                    : mode
                      ? 'Work from home'
                      : join
                        ? 'Immediately'
                        : 'I have hands-on experience building backend systems. I could use that experience to help keep your services responsive. I won a hackathon for StreamCache.';
              const supportingEvidenceIds = missing
                ? []
                : [
                    position
                      ? 'application:context'
                      : prior
                        ? 'experience.0'
                        : mode
                          ? 'preferences.workMode'
                          : join
                            ? 'preferences.noticePeriod'
                            : fit
                              ? ' Projects[0] '
                              : corrected ? 'projects.0' : 'projects.99'
                  ];
              return {
                questionId: q.id,
                interpretation: {
                  intent: 'Answer',
                  requiredInformation: missing ? ['Current employment status'] : [],
                  jobDependent: fit || position,
                  expectedFormat: 'text',
                  constraints: []
                },
                proposedAnswer,
                supportingEvidenceIds,
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: missing
              };
            })
            .reverse();
          (globalThis as any).__aiRequests.push(
            payload.questions.map((r: any) => ({
              id: r.question.id,
              evidence: [...(r.evidenceIds || []), ...(r.evidence || []).map((e: any) => e.id)]
            }))
          );
          return Response.json({
            status: 'completed',
            output: [{ content: [{ type: 'output_text', text: JSON.stringify({ results }) }] }],
            usage: { input_tokens: 90, output_tokens: 50 }
          });
        };
      });
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Current employment status', { timeout: 9000 });
      const batches = await worker.evaluate(() => (globalThis as any).__aiRequests);
      expect(batches).toHaveLength(2);
      expect(batches[1].map((r: { id: string }) => r.id)).toEqual(['q7']);
      expect(batches[0].map((row: { id: string }) => row.id)).toEqual(['q5', 'q6', 'q7']);
      expect(batches[0][1].evidence).toContain('projects.0');
      await expect(page.locator('#position')).toHaveValue('Software Engineer');
      await expect(page.locator('[name=prior]:checked')).toHaveValue('Yes');
      await expect(page.locator('#mode')).toHaveValue('Work from home');
      await expect(page.locator('#join')).toHaveValue('Immediately');
      await expect(page.locator('#fit')).toHaveValue('');
      await expect(panel.locator('#scan-results')).toContainText(
        'Needs your input · Current employment status'
      );
      await expect(panel.locator('#scan-results')).not.toContainText(
        'AI response cites unknown evidence'
      );
      await expect(panel.locator('.ai-review-item')).toHaveCount(2);
      const review = panel.locator('.ai-review-item').filter({ hasText: 'good fit' });
      await expect(review.locator('.ai-preview')).toHaveText(
        'I have hands-on experience building backend systems. I could use that experience to help keep your services responsive.'
      );
      await expect(review.locator('details p')).toBeHidden();
      await review.getByText('Supporting evidence (1)').click();
      await expect(review.locator('details p')).toBeVisible();
      await expect(review.locator('details p')).toContainText('StreamCache');
      await expect(review).not.toContainText('github.com');
      await expect(review).not.toContainText('Example College');
      await expect(page.locator('#fit')).toHaveValue('');
      for (let i = 0; i < 2; i++) {
        await panel.getByRole('button', { name: 'Fill on website', exact: true }).first().click();
        await expect(panel.locator('.ai-review-item')).toHaveCount(1-i);
      }
      await expect(page.locator('#position')).toHaveValue('Software Engineer');
      await expect(page.locator('[name=prior]:checked')).toHaveValue('Yes');
      await expect(page.locator('#mode')).toHaveValue('Work from home');
      await expect(page.locator('#join')).toHaveValue('Immediately');
      await expect(page.locator('#fit')).toHaveValue(
        'I have hands-on experience building backend systems. I could use that experience to help keep your services responsive.'
      );
      await expect(page.locator('#current')).toHaveValue('');
      await expect(page.locator('#invalid')).toHaveValue('StreamCache is a distributed Redis cache service.');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('AI suggestion waits for review, uses bounded evidence, and preserves deterministic assistance', async () => {
    const site = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<h1>Engineer at Acme</h1><form><label>Full name<input id="name"></label><label>Describe your distributed systems project<textarea id="story"></textarea></label></form>'
      );
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true, diagnostics: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              name: 'Test Person',
              projects: [
                { name: 'Cache', description: 'I built a distributed cache using Redis.' },
                { name: 'Secret', description: 'unreviewed secret claim' }
              ],
              provenance: {
                'projects.0': { origin: 'user-provided' },
                'projects.1': { origin: 'resume-extracted' }
              }
            },
            documents: [],
            projects: []
          }
        })
      );
      await mockConfiguredOpenai(context, worker);
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${(site.address() as { port: number }).port}/`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(page.locator('#name')).toHaveValue('Test Person', { timeout: 6000 });
      await expect(page.locator('#story')).toHaveValue('');
      await expect(panel.getByRole('button', { name: 'Fill on website' })).toBeVisible({ timeout: 6000 });
      await expect(page.locator('#story')).toHaveValue('');
      const requests = await worker.evaluate(() => (globalThis as any).__aiRequests);
      const assist = requests.find((r: any) => r.kind === 'applyzen_batch');
      const sent = assist.payload.questions[0];
      expect((sent.evidence || []).length + (sent.evidenceIds || []).length).toBeLessThanOrEqual(5);
      expect(JSON.stringify(assist)).toContain('distributed cache');
      expect(JSON.stringify(assist)).not.toContain('unreviewed secret claim');
      await panel.getByRole('button', { name: 'Fill on website' }).click();
      await expect(page.locator('#story')).toHaveValue('I built a distributed cache using Redis.', {
        timeout: 6000
      });
      const metrics = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('applypilotAiMetrics')).applypilotAiMetrics
      );
      expect(
        Object.values(metrics).some((m: any) => m.calls === 1 && m.inputTokens === 75 && m.provider === 'openai')
      ).toBe(true);
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => site.close(() => r()));
    }
  });

  test('generic profile save leaves resume-extracted claims unreviewed', async () => {
    const { context, cleanup } = await launchTestExtension();
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              name: 'Test Person',
              email: 'test@example.com',
              projects: [{ name: 'Cache', description: 'Unreviewed project' }],
              provenance: { 'projects.0': { origin: 'resume-extracted', sourceId: 'doc-1' } }
            },
            documents: [],
            projects: []
          }
        })
      );
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html?panel=profile`);
      await expect(panel.locator('#save-profile-btn')).toBeVisible();
      await panel.locator('#save-profile-btn').click();
      await expect
        .poll(async () =>
          worker.evaluate(
            async () =>
              (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.knowledge.provenance['projects.0'].origin
          )
        )
        .toBe('resume-extracted');
    } finally {
      await context.close();
      cleanup();
    }
  });

  test('AI resume interpretation remains unreviewed after generic profile save', async () => {
    const { context, cleanup } = await launchTestExtension({ grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await mockConfiguredOpenai(context, worker);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await panel
        .getByLabel('Import document')
        .setInputFiles({
          name: 'resume.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('Alex Example\nPROJECTS\nBuilt a local cache with RareToolX')
        });
      await expect(panel.locator('#status')).toContainText('Review the extracted facts');
      await panel.locator('#learn-profile').click();
      await expect(panel.getByRole('dialog')).toContainText('Have you reviewed your profile?');
      await expect(panel.getByRole('dialog')).not.toContainText('RareToolX');
      await expect(panel.getByRole('dialog').locator('input')).toHaveCount(0);
      await panel.getByRole('button', { name: 'Review again' }).click();
      await panel.locator('#save-profile-btn').click();
      await expect(panel.getByRole('status')).toContainText('Profile saved locally');
      await expect
        .poll(async () =>
          worker.evaluate(async () => {
            const k = (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate?.knowledge;
            if (!k) return null;
            return {
              skill: k.skills.includes('RareToolX'),
              origin: k.provenance['skills.0']?.origin,
              excerpt: k.provenance['skills.0']?.excerpt
            };
          })
        )
        .toEqual({ skill: true, origin: 'ai-generated', excerpt: 'RareToolX' });
    } finally {
      await context.close();
      cleanup();
    }
  });

  test('two eligible questions use one automatic provider request and still require review', async () => {
    const site = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<h1>Engineer at Acme</h1><form><label>Describe your distributed cache project<textarea id="first"></textarea></label><label>Explain your distributed cache challenges<textarea id="second"></textarea></label></form>'
      );
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              projects: [
                {
                  name: 'Cache',
                  description: 'I built a distributed cache using Redis and solved recovery challenges.'
                }
              ],
              provenance: { 'projects.0': { origin: 'user-provided' } }
            },
            documents: [],
            projects: []
          }
        })
      );
      await mockConfiguredOpenai(context, worker);
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${(site.address() as { port: number }).port}/`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.getByRole('button', { name: 'Fill on website' })).toHaveCount(2, { timeout: 6000 });
      const requests = await worker.evaluate(() => (globalThis as any).__aiRequests);
      expect(requests.filter((r: any) => r.kind === 'applyzen_batch')).toHaveLength(1);
      expect(requests.find((r: any) => r.kind === 'applyzen_batch').payload.questions).toHaveLength(2);
      await expect(page.locator('#first')).toHaveValue('');
      await expect(page.locator('#second')).toHaveValue('');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => site.close(() => r()));
    }
  });

  test('same-URL steps generate once each and revisiting a step reuses its page result', async () => {
    const html = `<h1>Engineer application</h1><form><section id="step1"><label>Describe your cache project<textarea id="first"></textarea></label><button type="button" id="next">Next</button></section><section id="step2" hidden><label>Explain your cache challenges<textarea id="second"></textarea></label><button type="button" id="back">Previous</button><button type="button" id="submit">Submit</button></section></form><script>next.onclick=()=>{step1.hidden=true;step2.hidden=false};back.onclick=()=>{step2.hidden=true;step1.hidden=false}</script>`;
    const site = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(html);
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              projects: [
                {
                  name: 'Cache',
                  description: 'I built a distributed cache using Redis and solved recovery challenges.'
                }
              ],
              provenance: { 'projects.0': { origin: 'user-provided' } }
            },
            documents: [],
            projects: []
          }
        })
      );
      await mockConfiguredOpenai(context, worker);
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${(site.address() as { port: number }).port}/`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect
        .poll(async () =>
          worker.evaluate(
            () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
          )
        )
        .toBe(1);
      const firstDraft = panel.locator('#ai-review-section .ai-preview').first();
      await expect(firstDraft).toContainText('distributed cache');
      const initial = await firstDraft.textContent();
      await panel.reload();
      await expect(firstDraft).toHaveText(initial!);
      await expect(panel.locator('#ai-review-section textarea')).toHaveCount(0);
      await panel.locator('#rescan-btn').click();
      await expect
        .poll(async () =>
          worker.evaluate(
            () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
          )
        )
        .toBe(1);
      await page.locator('#next').click();
      await expect
        .poll(
          async () =>
            worker.evaluate(
              () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
            ),
          { timeout: 6000 }
        )
        .toBe(2);
      await page.locator('#back').click();
      await panel.locator('#rescan-btn').click();
      await expect
        .poll(async () =>
          worker.evaluate(
            () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
          )
        )
        .toBe(2);
      await expect
        .poll(async () =>
          worker.evaluate(
            async () =>
              (
                (await chrome.storage.local.get<FixtureStorage>('applypilotApplicationSessions'))
                  .applypilotApplicationSessions?.[0]?.pages || []
              ).length
          )
        )
        .toBe(2);
      const recorded = await worker.evaluate(
        async () =>
          (await chrome.storage.local.get<FixtureStorage>('applypilotApplicationSessions')).applypilotApplicationSessions?.[0]
            ?.pages || []
      );
      expect(recorded.map((p: any) => p.aiAttempts)).toEqual([1, 1]);
      await panel.reload();
      await expect(panel.getByRole('button', { name: 'Fill on website' })).toBeVisible({ timeout: 6000 });
      expect(
        await worker.evaluate(
          () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
        )
      ).toBe(2);
      await page.reload();
      await expect(panel.getByRole('button', { name: 'Fill on website' })).toBeVisible({ timeout: 6000 });
      expect(
        await worker.evaluate(
          () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
        )
      ).toBe(2);
      await expect(page.locator('#submit')).toBeHidden();
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => site.close(() => r()));
    }
  });

  for (const count of [5, 10])
    test(`${count} unresolved browser questions produce one provider generation`, async () => {
      const questions = Array.from(
        { length: count },
        (_, i) => `<label>Describe your cache project challenge ${i + 1}<textarea id="q${i}"></textarea></label>`
      ).join('');
      const site = http.createServer((_req, res) => {
        res.setHeader('content-type', 'text/html');
        res.end(`<h1>Engineer application</h1><form>${questions}</form>`);
      });
      await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
      const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
      try {
        const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
        await worker.evaluate(async () =>
          chrome.storage.local.set({
            candidate: {
              version: 1,
              onboardingStarted: true,
              knowledge: {
                projects: [
                  {
                    name: 'Cache',
                    description: 'I built a distributed cache using Redis and solved recovery challenges.'
                  }
                ],
                provenance: { 'projects.0': { origin: 'user-provided' } }
              },
              documents: [],
              projects: []
            }
          })
        );
        await mockConfiguredOpenai(context, worker);
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${(site.address() as { port: number }).port}/`);
        const panel = await context.newPage();
        await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
        await expect(panel.getByRole('button', { name: 'Fill on website' })).toHaveCount(count, { timeout: 10000 });
        const requests = await worker.evaluate(() =>
          (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch')
        );
        expect(requests).toHaveLength(1);
        expect(requests[0].payload.questions).toHaveLength(count);
        await panel.locator('#rescan-btn').click();
        expect(
          await worker.evaluate(
            () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
          )
        ).toBe(1);
        for (let i = 0; i < count; i++) await expect(page.locator(`#q${i}`)).toHaveValue('');
      } finally {
        await context.close();
        cleanup();
        await new Promise<void>((r) => site.close(() => r()));
      }
    });

  test('verified contact and college fields fill without a generation request', async () => {
    const site = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<h1>Student application</h1><form><label>Full name<input id="name"></label><label>Email<input id="email" type="email"></label><label>Mobile number<input id="mobile" type="tel"></label><label>Clg name<input id="college"></label><label>Graduation year<input id="year"></label></form>'
      );
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              name: 'Test Person',
              email: 'test@example.test',
              phone: '+91 9876543210',
              education: [{ institution: 'Example Engineering College', graduationYear: '2026' }],
              provenance: {
                name: { origin: 'user-provided' },
                email: { origin: 'user-provided' },
                phone: { origin: 'user-provided' },
                education: { origin: 'user-reviewed' }
              }
            },
            documents: [],
            projects: []
          }
        })
      );
      await mockConfiguredOpenai(context, worker);
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${(site.address() as { port: number }).port}/`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(page.locator('#name')).toHaveValue('Test Person');
      await expect(page.locator('#email')).toHaveValue('test@example.test');
      await expect(page.locator('#mobile')).toHaveValue('+91 9876543210');
      // Under AI-first mode, non-PII education fields receive AI reasoning and wait for approval;
      // direct contact PII stays local and never leaves the browser.
      await expect(page.locator('#college')).toHaveValue('Example Engineering College');
      await expect(page.locator('#year')).toHaveValue('2026');
      await expect(panel.locator('#ai-page-status')).toContainText('No eligible');
      expect(await worker.evaluate(() => (globalThis as any).__aiRequests.filter((r: any) =>
        r.kind === 'applyzen_batch'))).toHaveLength(0);
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => site.close(() => r()));
    }
  });

  test('user navigation to a different URL keeps one application session and generates for the new step', async () => {
    const site = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        req.url === '/step2'
          ? '<h1>Engineer application</h1><form><label>Explain your cache challenges<textarea id="second"></textarea></label><button type="button" id="submit">Submit application</button></form>'
          : '<h1>Engineer application</h1><form><label>Describe your cache project<textarea id="first"></textarea></label><button type="button" id="next" onclick="location.href=\'/step2\'">Next</button></form>'
      );
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              projects: [
                {
                  name: 'Cache',
                  description: 'I built a distributed cache using Redis and solved recovery challenges.'
                }
              ],
              provenance: { 'projects.0': { origin: 'user-provided' } }
            },
            documents: [],
            projects: []
          }
        })
      );
      await mockConfiguredOpenai(context, worker);
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${(site.address() as { port: number }).port}/apply`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect
        .poll(async () =>
          worker.evaluate(
            () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
          )
        )
        .toBe(1);
      await page.locator('#next').click();
      await expect(page).toHaveURL(/\/step2$/);
      await expect
        .poll(
          async () =>
            worker.evaluate(
              () => (globalThis as any).__aiRequests.filter((r: any) => r.kind === 'applyzen_batch').length
            ),
          { timeout: 7000 }
        )
        .toBe(2);
      await expect
        .poll(async () =>
          worker.evaluate(
            async () =>
              (
                (await chrome.storage.local.get<FixtureStorage>('applypilotApplicationSessions'))
                  .applypilotApplicationSessions?.[0]?.pages || []
              ).length
          )
        )
        .toBe(2);
      await expect(page.locator('#submit')).toBeVisible();
      await expect(page.locator('#second')).toHaveValue('');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => site.close(() => r()));
    }
  });
});

test.describe('internship', () => {
  function fixture(seed: number, custom: boolean, second: boolean) {
    let state = seed;
    const id = () => 'z' + (state = (Math.imul(state, 1664525) + 1013904223) >>> 0).toString(36);
    function wrap(content: string) {
      for (let i = 0, n = 1 + (state % 3); i < n; i++) content = `<div class="${id()}">${content}</div>`;
      return content;
    }
    const text = (question: string, type = 'text') =>
      wrap(
        `<label>${question}${type === 'textarea' ? '<textarea required maxlength="220"></textarea>' : `<input type="${type}" required id="${id()}">`}</label>`
      );
    const group = (title: string, opts: string[], multiple = false) => {
      const type = multiple ? 'checkbox' : 'radio',
        name = id(),
        heading = id(),
        desc = id();
      const choices = opts.map((opt) => {
        const value = opt === 'Other' ? '__other_option__' : opt;
        const choice = custom
          ? `<div role="${type}" data-value="${value}" aria-checked="false" aria-label="${value}" tabindex="0">${opt}</div>`
          : `<label><input ${multiple ? '' : 'required'} type="${type}" name="${name}" value="${value}">${opt}</label>`;
        return wrap(choice + (opt === 'Other' ? wrap('<input aria-label="Other response">') : ''));
      });
      const help = multiple
        ? `<p id="${desc}">Select exactly three options from the skills you use most.</p>`
        : '';
      return custom
        ? wrap(
            `<section role="listitem"><div id="${heading}" role="heading">${title} *</div>${help}<div role="${multiple ? 'group' : 'radiogroup'}" aria-required="true" aria-labelledby="${heading}" ${multiple ? `aria-describedby="${desc}"` : ''}>${choices.join('')}</div></section>`
          )
        : wrap(`<fieldset><legend>${title} *</legend>${help}${choices.join('')}</fieldset>`);
    };
    const first =
      text('Name') +
      text('Email ID', 'email') +
      text('Mobile Number', 'tel') +
      text('College / University') +
      '<button type="button" aria-label="Next">Next →</button>';
    const next =
      group('Expected Graduation Year', ['2027', '2028', 'Other']) +
      group('Top three skills', ['SQL', 'Go', 'Python', 'React'], true) +
      text('GitHub Profile', 'url') +
      text('DSA coding profile', 'url') +
      text('LinkedIn Profile', 'url') +
      text('Describe an AI project and share a link', 'textarea') +
      text('Recommend a research paper on language models', 'textarea') +
      group('How do you rank in your cohort?', ['Top 10%', 'Top 25%', 'Other']) +
      (custom
        ? '<section role="listitem"><h3 role="heading">Upload PDF resume *</h3><button type="button">Add file</button></section>'
        : '<label>Upload PDF resume<input type="file" required accept="application/pdf" data-max-size="1048576"></label>') +
      '<button type="button" aria-label="Back">Back</button><button type="button">Submit application</button>';
    return `<!doctype html><meta charset="utf-8"><main><h1>Engineering internship</h1><div id="jobDescription">Use Python and SQL for AI experiments.</div><form id="${id()}">${second ? next : first}</form></main>
   <script>
   window.submissions=0;
   const render=(html)=>document.querySelector('form').innerHTML=html;
   document.onclick=event=>{
    const el=event.target,role=el.getAttribute('role');
    if(role==='radio'||role==='checkbox'){
     const checked=el.getAttribute('aria-checked')==='true';
     if(role==='radio')el.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]').forEach(r=>r.setAttribute('aria-checked','false'));
     el.setAttribute('aria-checked', String(!checked));
    }
    if(el.getAttribute('aria-label')==='Next'){
     if(${custom}){history.pushState({},'', '/apply/next');render(${JSON.stringify(next)})}
     else location.assign('/apply/next')
    }
    if(el.getAttribute('aria-label')==='Back')history.back();
    if(el.textContent==='Submit application'){window.submissions++;document.body.innerHTML='<main><h1>Application submitted</h1><p>Thank you for applying</p></main>'}
   };
   window.onpopstate=()=>render(location.pathname.endsWith('/next')?${JSON.stringify(next)}:${JSON.stringify(first)});
   </script>`;
  }

  async function mock(worker: Worker) {
    await worker.evaluate(() => {
      (globalThis as any).batches = [];
      globalThis.fetch = async (input, init) => {
        if (String(input).endsWith('/models')) return Response.json({ data: [{ id: 'gpt-test' }] });
        const body = JSON.parse(String(init?.body)),
          payload = JSON.parse(body.input);
        let result: any = { ok: true };
        if (body.text.format.name === 'applyzen_batch') {
          (globalThis as any).batches.push(payload);
          const results = payload.questions.map(({ question: q, evidence: inline, evidenceIds }: any) => {
            const evidence = [
              ...(inline || []),
              ...(evidenceIds || [])
                .map((id: string) => (payload.evidence || []).find((e: any) => e.id === id))
                .filter(Boolean)
            ];
            const skill = q.text.includes('skills'),
              ranking = q.text.includes('cohort'),
              general = q.text.includes('paper');
            const ids = skill
              ? evidence.filter((e: any) => e.text !== 'React').map((e: any) => e.id)
              : general || ranking
                ? []
                : evidence.filter((e: any) => e.id.startsWith('projects.')).map((e: any) => e.id);
            return {
              questionId: q.id,
              interpretation: {
                intent: 'Respond',
                requiredInformation: ranking ? ['Candidate ranking'] : [],
                jobDependent: false,
                expectedFormat: 'text',
                constraints: []
              },
              proposedAnswer: ranking
                ? ''
                : skill
                  ? 'sql,  GO; python'
                  : general
                    ? 'Attention Is All You Need introduces transformer models.'
                    : 'Vision AI detects labels. https://example.test/vision',
              supportingEvidenceIds: ids,
              unsupportedClaims: [],
              uncertainClaims: [],
              clarificationRequired: ranking
            };
          });
          result = { results: results.reverse() };
        }
        return Response.json({
          status: 'completed',
          output: [{ content: [{ type: 'output_text', text: JSON.stringify(result) }] }],
          usage: { input_tokens: 90, output_tokens: 50 }
        });
      };
    });
  }

  async function restart(panel: Page) {
    const cdp = await panel.context().newCDPSession(panel);
    let version = '';
    cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      for (const v of versions)
        if (v.scriptURL.endsWith('/background.js') && v.runningStatus === 'running') version = v.versionId;
    });
    await cdp.send('ServiceWorker.enable');
    await expect.poll(() => version).not.toBe('');
    await cdp.send('ServiceWorker.stopWorker', { versionId: version });
    await cdp.detach();
    return panel.evaluate(() => chrome.runtime.sendMessage({ type: 'applypilot:ai:status' }));
  }

  for (const custom of [false, true])
    test(
      'internship workflow ' + (custom ? 'ARIA SPA with protected upload' : 'native cross-document'),
      async () => {
        const server = http.createServer((req, res) => {
          res.setHeader('content-type', 'text/html');
          res.end(fixture(custom ? 901 : 457, custom, req.url === '/apply/next'));
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
        try {
          const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
          await seedResumeProvider(worker);
          const ext = 'chrome-extension://' + new URL(worker.url()).host + '/index.html';
          const panel = await context.newPage();
          await panel.setViewportSize({ width: 380, height: 820 });
          await panel.goto(ext + '?panel=profile');
          const pdf = await PDFDocument.create();
          pdf.addPage().drawText('Synthetic Candidate');
          const bytes = Buffer.from(await pdf.save());
          await panel
            .getByLabel('Import document')
            .setInputFiles({ name: 'original.pdf', mimeType: 'application/pdf', buffer: bytes });
          await panel.locator('#save-profile-btn').click();
          await expect(panel.locator('#status')).toContainText('saved locally');
          await panel.evaluate(async () => {
            const raw = (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate as any;
            const knowledge = {
              name: 'Taylor Example',
              email: 'taylor@example.test',
              phone: '+1 234 567 8901',
              education: [{ institution: 'Synthetic College', graduationYear: '2028' }],
              links: [
                { type: 'GitHub', url: 'https://github.com/tester' },
                { type: 'Coding profile', url: 'https://example.test/coding' },
                { type: 'LinkedIn', url: 'https://linkedin.com/in/tester' }
              ],
              skills: ['SQL', 'Go', 'Python', 'React'],
              projects: [
                {
                  name: 'Vision AI',
                  description: 'Vision AI detects labels.',
                  liveDemo: 'https://example.test/vision'
                }
              ],
              provenance: Object.fromEntries(
                [
                  'name',
                  'email',
                  'phone',
                  'education.0',
                  'links.0',
                  'links.1',
                  'links.2',
                  'skills',
                  'projects.0'
                ].map((k) => [k, { origin: 'user-reviewed', sourceId: raw.documents[0].id }])
              )
            };
            await chrome.storage.local.set({
              candidate: { ...raw, knowledge },
              applypilotSettings: {
                autoFillEnabled: true,
                autoFillAiAnswers: false,
                developerMode: true,
                aiEnabled: true,
                aiFirst: false,
                pageAiConsent: true
              }
            });
          });
          await mock(worker);
          expect(
            await panel.evaluate(() =>
              chrome.runtime.sendMessage({
                type: 'applypilot:ai:save',
                provider: 'openai',
                key: 'local-test-only',
                model: 'gpt-test'
              })
            )
          ).toMatchObject({ ok: true, data: { unlocked: true, hasVault: false } });
          expect(
            await panel.evaluate(async () =>
              Object.hasOwn(await chrome.storage.local.get<FixtureStorage>('applypilotAiVault'), 'applypilotAiVault')
            )
          ).toBe(true);
          const site = await context.newPage();
          await site.goto('http://127.0.0.1:' + (server.address() as { port: number }).port + '/apply');
          const tabId = await worker.evaluate(
            async (url) => (await chrome.tabs.query({ url }))[0].id!,
            site.url()
          );
          const url = ext + '?tabId=' + tabId;
          await panel.goto(url);
          const read = () =>
            panel.evaluate(
              async (id) =>
                (await chrome.tabs.sendMessage(id, { type: 'applypilot:rescan' })).result
                  .questions as UniversalQuestion[],
              tabId
            );
          await expect
            .poll(() =>
              site.locator('input').evaluateAll((nodes) => nodes.map((n) => (n as HTMLInputElement).value))
            )
            .toEqual(['Taylor Example', 'taylor@example.test', '+1 234 567 8901', 'Synthetic College']);
          await expect(panel.locator('#ai-page-status')).toContainText('No eligible');
          expect(await read()).toHaveLength(4);
          expect(await worker.evaluate(() => (globalThis as any).batches.length)).toBe(0);
          const session = () =>
            panel.evaluate(
              async () =>
                ((await chrome.storage.session.get('applypilotSessionMeta')).applypilotSessionMeta as any)
                  .sessionId
            );
          const original = await session();
          expect(await restart(panel)).toMatchObject({ ok: true, data: { unlocked: true, hasVault: false } });
          const active = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
          await mock(active);
          const batches = () => active.evaluate(() => (globalThis as any).batches);
          await site.getByRole('button', { name: 'Next' }).click();
          await expect(panel.locator('#scan-results')).toContainText('cohort');
          const questions = await read();
          expect(questions.map((q) => q.originalText)).toHaveLength(9);
          expect(questions.filter((q) => q.required === 'required').map((q) => q.originalText)).toHaveLength(9);
          expect(questions.filter((q) => q.questionType === 'radio').map((q) => q.subFields?.length)).toEqual([
            1, 1
          ]);
          expect(questions.find((q) => q.questionType === 'checkbox-group')).toMatchObject({
            originalText: 'Top three skills',
            multiple: true,
            limits: { exactSelect: 3 }
          });
          expect(JSON.stringify(questions.map((q) => q.options))).not.toContain('__other_option__');
          await expect
            .poll(() =>
              site
                .locator('input[type=url]')
                .evaluateAll((nodes) => nodes.map((n) => (n as HTMLInputElement).value))
            )
            .toEqual([
              'https://github.com/tester',
              'https://example.test/coding',
              'https://linkedin.com/in/tester'
            ]);
          const checked = () =>
            site
              .locator(custom ? '[role=radio][aria-checked=true]' : 'input[type=radio]:checked')
              .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-value') || n.getAttribute('value')));
          await expect.poll(checked).toEqual(['2028']);
          await expect(panel.locator('#ai-page-status')).toContainText('Suggestions ready', { timeout: 9000 });
          const [batch] = await batches();
          expect(batch.questions.map((r: any) => r.question.text)).toHaveLength(4);
          expect(batch.questions[0].question.description).toContain('exactly three');
          expect(batch.jobRequirements).toContain('SQL');
          expect(batch.questions.every((q: any) => !q.jobRequirements)).toBe(true);
          expect(JSON.stringify(batch)).not.toContain('taylor@example.test');
          await expect(panel.locator('.ai-review-item')).toHaveCount(3);
          await expect(panel.locator('#scan-results')).toContainText('Candidate ranking');
          await expect(panel.locator('#scan-results')).not.toContainText('__other_option__');
          await expect(site.locator('textarea').first()).toHaveValue('');
          await panel.screenshot({ path: test.info().outputPath('review.png'), fullPage: true });
          expect(await panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(380);
          if (custom) {
            await expect(panel.locator('#scan-results')).toContainText('No associated file input or drop area was found');
            const dl = panel.waitForEvent('download');
            await panel.getByRole('button', { name: 'Download', exact: true }).click();
            expect((await dl).suggestedFilename()).toBe('original.pdf');
          } else {
            expect(
              await site
                .locator('input[type=file]')
                .evaluate(async (el: HTMLInputElement) =>
                  Array.from(new Uint8Array(await el.files![0].arrayBuffer()))
                )
            ).toEqual([...bytes]);
          }
          await panel.locator('#rescan-btn').click();
          await site.evaluate(() => {
            const p = document.createElement('p');
            p.textContent = 'Saved';
            document.body.append(p);
          });
          await panel.reload();
          await expect(panel.locator('.ai-review-item')).toHaveCount(3);
          expect(await session()).toBe(original);
          await site.getByRole('button', { name: 'Back' }).click();
          await expect(site).toHaveURL(/\/apply$/);
          await expect(site.getByLabel('Email ID')).toHaveValue('taylor@example.test');
          // Wait for the panel to finish restoring each step before interacting with its review controls.
          await expect(panel.locator('#ai-page-status')).toContainText('No eligible');
          await expect(panel.locator('.ai-review-item')).toHaveCount(0);
          await site.getByRole('button', { name: 'Next' }).click();
          await expect(panel.locator('#ai-page-status')).toContainText('Suggestions ready');
          await expect(panel.locator('.ai-review-item')).toHaveCount(3);
          await expect.poll(checked).toEqual(['2028']);
          expect(await session()).toBe(original);
          const paper = panel.locator('.ai-review-item').filter({ hasText: 'research paper' });
          await expect(paper.locator('input, textarea')).toHaveCount(0);
          for (let i = 0; i < 2; i++) {
            await panel.locator('.ai-review-item').filter({hasNotText:'research paper'}).first()
              .getByText('Fill on website', {exact:true}).click();
            await expect(panel.locator('.ai-review-item')).toHaveCount(2-i);
          }
          await expect(site.locator('textarea').first()).not.toHaveValue('');
          await site.locator('textarea').first().fill('Vision AI detects labels. https://example.test/vision (demo)');
          await expect(site.locator('textarea').first()).toHaveValue(/demo/);
          await expect(
            site.locator(custom ? '[role=checkbox][aria-checked=true]' : 'input[type=checkbox]:checked')
          ).toHaveCount(3);
          await expect(site.locator('textarea').last()).toHaveValue('');
          await paper.getByText('Fill on website', { exact: true }).click();
          await expect(site.locator('textarea').last()).toHaveValue(/Attention/);
          expect(await checked()).toEqual(['2028']);
          expect(await batches()).toHaveLength(1);
          expect(await site.evaluate(() => (window as any).submissions)).toBe(0);
          await site.getByRole('button', { name: 'Submit application' }).click();
          await expect(panel.locator('#scan-results')).toContainText(/submitted/i);
          await expect
            .poll(() =>
              panel.evaluate(
                async () =>
                  ((await chrome.storage.local.get('applypilotHistory')).applypilotHistory as any[])?.[0]?.status
              )
            )
            .toBe('verified');
        } finally {
          await context.close();
          cleanup();
          await new Promise<void>((r) => server.close(() => r()));
        }
      }
    );

  test('one profile confirmation re-plans the active application and preserves edits across reload', async () => {
    const server = http.createServer((_req, res) =>
      res.end(
        '<!doctype html><form><label>Full Name<input></label><label>Email ID<input></label><label>Contact Number<input></label><label>Clg<input></label><label>Graduation Year<input></label><label>GitHub<input></label></form>'
      )
    );
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        const provenance = Object.fromEntries(
          ['name', 'email', 'phone', 'education.0', 'links.0'].map((key) => [
            key,
            { origin: 'resume-extracted', sourceId: 'imported' }
          ])
        );
        const knowledge = {
          name: 'Example Student',
          email: 'test@example.test',
          phone: '5550000000',
          links: [{ type: 'GitHub', url: 'https://github.com/example' }],
          education: [{ institution: 'Draft college', graduationYear: '2028' }],
          provenance
        };
        await chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, knowledge, projects: [], documents: [] }
        });
      });
      const site = await context.newPage();
      await site.goto('http://127.0.0.1:' + (server.address() as { port: number }).port + '/');
      const panel = await context.newPage();
      await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
      await expect(panel.locator('#ai-page-status')).toContainText('AI disabled');
      await expect(site.getByLabel('Full Name')).toHaveValue('');
      await panel.locator('#review-imports').click();
      await panel.locator('[data-section="education"]').locator('> summary').click();
      await panel
        .locator('[data-section="education"]')
        .getByRole('button', { name: 'Edit', exact: true })
        .first()
        .click();
      await panel.getByLabel('Institution', { exact: true }).fill('Correct College');
      await panel.locator('#save-profile-btn').click();
      await expect(site.getByLabel('Clg')).toHaveValue('Correct College');
      await expect(site.getByLabel('Graduation Year')).toHaveValue('');
      await panel.locator('#learn-profile').click();
      await expect(panel.locator('.import-review')).toContainText('Have you reviewed your profile?');
      await expect(panel.locator('.import-review input')).toHaveCount(0);
      await panel.getByText('Yes, learn my profile', { exact: true }).click();
      await expect
        .poll(() => site.locator('input').evaluateAll((nodes) => nodes.map((n) => (n as HTMLInputElement).value)))
        .toEqual([
          'Example Student',
          'test@example.test',
          '5550000000',
          'Correct College',
          '2028',
          'https://github.com/example'
        ]);
      await expect(panel.locator('#review-imports')).toBeHidden();
      expect(
        await worker.evaluate(
          async () => ((await chrome.storage.local.get<FixtureStorage>('candidate')).candidate as any).knowledge.provenance.name
        )
      ).toMatchObject({ origin: 'user-reviewed', sourceId: 'imported' });
      await site.reload();
      await expect(site.getByLabel('Full Name')).toHaveValue('Example Student');
      await site.getByLabel('Email ID').fill('website@example.test');
      await panel.locator('#rescan-btn').click();
      await expect(panel.locator('#completed-section')).toContainText('website@example.test');
      await expect(site.getByLabel('Email ID')).toHaveValue('website@example.test');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('visible AI gates, worker restart, single failed POST, explicit retry and rejection', async () => {
    const server = http.createServer((_req, res) =>
      res.end(
        '<!doctype html><form><label>Recommend a research paper<textarea></textarea></label><label>Describe your disability<textarea></textarea></label></form>'
      )
    );
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true, diagnostics: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(() =>
        chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] },
          applypilotSettings: { aiEnabled: true, autoFillAiAnswers: false, developerMode: true }
        })
      );
      const site = await context.newPage();
      await site.goto('http://127.0.0.1:' + (server.address() as { port: number }).port + '/');
      const panel = await context.newPage();
      await panel.setViewportSize({ width: 360, height: 800 });
      await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
      const status = panel.locator('#ai-page-status');
      await expect(status).toContainText('Provider not configured');
      await mock(worker);
      await panel.evaluate(() =>
        chrome.runtime.sendMessage({
          type: 'applypilot:ai:save',
          provider: 'openai',
          key: 'test-placeholder',
          model: 'gpt-test'
        })
      );
      await expect(status).toContainText('Consent required');
      expect(await restart(panel)).toMatchObject({ ok: true, data: { unlocked: true, hasVault: false } });
      const active = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await active.evaluate(() => chrome.storage.session.remove('applypilotAiSession'));
      // Persistent key stays ready after session clear / browser restart — no unlock screen!
      await expect(status).toContainText('Consent required');
      await panel.locator('#nav-settings').click();
      await panel.reload();
      await panel.locator('#nav-settings').click();
      await expect(panel.locator('#ai-unlock')).toBeHidden();
      await expect(panel.locator('#ai-connection-status')).toContainText('ready');
      await panel.screenshot({ path: test.info().outputPath('settings.png'), fullPage: true });
      await mock(active);
      await expect(status).toContainText('Consent required');
      await active.evaluate(() => {
        const success = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          if (!String(input).endsWith('/responses')) return success(input, init);
          (globalThis as any).posts = ((globalThis as any).posts || 0) + 1;
          return (globalThis as any).posts === 1
            ? new Response('private error', { status: 500 })
            : success(input, init);
        };
      });
      await panel.locator('#ai-consent-confirm').check();
      await panel.locator('#ai-save').click();
      await panel.locator('#back-to-app-btn').click();
      await expect(status).toContainText('Provider request failed');
      await expect(panel.locator('#scan-results')).not.toContainText('private error');
      await panel.locator('#rescan-btn').click();
      await panel.waitForTimeout(850);
      expect(await active.evaluate(() => (globalThis as any).posts)).toBe(1);
      await panel.getByText('Retry AI for this page', { exact: true }).click();
      await expect(status).toContainText('Suggestions ready');
      expect(await active.evaluate(() => (globalThis as any).posts)).toBe(2);
      expect(await active.evaluate(() => (globalThis as any).batches[0].questions.length)).toBe(1);
      await expect(panel.locator('#diagnostics-panel')).toContainText('Sensitive or personal factual question');
      await panel.getByText('Reject', { exact: true }).click();
      await expect(panel.locator('.ai-review-item')).toHaveCount(0);
      await expect(site.locator('textarea').first()).toHaveValue('');
      const restricted = await active.evaluate(async (url) => {
        const tab = (await chrome.tabs.query({ url }))[0];
        return (
          await chrome.scripting.executeScript({
            target: { tabId: tab.id! },
            func: async () => {
              try {
                return !(await chrome.storage.session.get('applypilotAiSession')).applypilotAiSession;
              } catch {
                return true;
              }
            }
          })
        )[0].result;
      }, site.url());
      expect(restricted).toBe(true);
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('first application request saves smart resume intelligence once and subsequent applications reuse it without resending the resume', async () => {
    const server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      const role = req.url === '/job2' ? 'Backend Systems Engineer at Beta' : 'Platform Engineer at Alpha';
      res.end(
        `<!doctype html><h1>${role}</h1><div id="jobDescription">Build distributed Redis caches and queues.</div><form><label>Describe your distributed Redis cache project<textarea id="proj"></textarea></label></form>`
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, grantAiProviders: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      const ext = 'chrome-extension://' + new URL(worker.url()).host + '/index.html';
      await worker.evaluate(() => {
        (globalThis as any).__resumeBatches = [];
        globalThis.fetch = async (input, init) => {
          if (String(input).endsWith('/models')) return Response.json({ data: [{ id: 'gpt-test' }] });
          const body = JSON.parse(String(init?.body));
          const payload = JSON.parse(body.input);
          const hasResumeSchema = Boolean(body.text?.format?.schema?.properties?.resumeIntelligence);
          if (body.text?.format?.name === 'applyzen_resume') {
            (globalThis as any).__resumePayload = payload;
            return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text',
              text: JSON.stringify({ facts: [{ path: 'projects.0.name', value: 'StreamCache',
                sourceExcerpt: 'StreamCache | Built a distributed Redis cache with 42% lower latency in 2025.',
                uncertain: false }], warnings: [] }) }] }], usage: { input_tokens: 40, output_tokens: 20 } });
          }
          if (body.text?.format?.name === 'applyzen_batch') {
            (globalThis as any).__resumeBatches.push({ payload, hasResumeSchema });
            const q = payload.questions[0];
            const out = {
              results: [
                {
                  questionId: q.question.id,
                  interpretation: {
                    intent: 'Describe project',
                    requiredInformation: ['project'],
                    jobDependent: true,
                    expectedFormat: 'paragraph',
                    constraints: []
                  },
                  proposedAnswer: 'Built a distributed Redis cache with 42% lower latency in 2025.',
                  supportingEvidenceIds: [hasResumeSchema ? 'resume-intel:projects.0.name' : 'resume-intel:projects.0'],
                  unsupportedClaims: [],
                  uncertainClaims: [],
                  clarificationRequired: false
                }
              ],
              ...(hasResumeSchema
                ? {
                    resumeIntelligence: {
                      facts: [
                        {
                          path: 'projects.0.name',
                          value: 'StreamCache',
                          sourceExcerpt: 'StreamCache | Built a distributed Redis cache with 42% lower latency in 2025.',
                          uncertain: false
                        }
                      ],
                      warnings: []
                    }
                  }
                : {})
            };
            return Response.json({
              status: 'completed',
              output: [{ content: [{ type: 'output_text', text: JSON.stringify(out) }] }],
              usage: { input_tokens: 120, output_tokens: 55 }
            });
          }
          return Response.json({
            status: 'completed',
            output: [{ content: [{ type: 'output_text', text: '{"ok":true}' }] }],
            usage: { input_tokens: 5, output_tokens: 2 }
          });
        };
      });

      const panel = await context.newPage();
      await panel.goto(ext);
      expect(
        await panel.evaluate(() =>
          chrome.runtime.sendMessage({
            type: 'applypilot:ai:save',
            provider: 'openai',
            key: 'synthetic-key',
            model: 'gpt-test',
            sessionOnly: true
          })
        )
      ).toMatchObject({ ok: true });
      await panel.evaluate(() =>
        chrome.storage.local.set({
          applypilotSettings: {
            autoFillEnabled: true,
            autoFillAiAnswers: false,
            developerMode: true,
            aiEnabled: true,
            pageAiConsent: true,
            maxAiRequestsPerApplication: 4
          }
        })
      );

      await panel.reload();
      // Interpret the original once before the first application.
      const resumeText =
        'Jordan Example\njordan@example.test\nPROJECTS\nStreamCache | Built a distributed Redis cache with 42% lower latency in 2025.';
      await panel.getByLabel('Import document').setInputFiles({
        name: 'jordan-resume.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(resumeText)
      });
      await panel.locator('#save-profile-btn').click();
      await expect(panel.locator('#status')).toContainText('saved locally');
      expect(await worker.evaluate(() => (globalThis as any).__resumeBatches.length)).toBe(0);
      const interpreted = await worker.evaluate(() => (globalThis as any).__resumePayload);
      expect(interpreted.resumeText).toContain('StreamCache');
      expect(interpreted.resumeText).not.toContain('jordan@example.test');
      const savedDocHash = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.documents[0].hash as string
      );
      const beforeKnowledge = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.knowledge
      );

      // Step 2: First application sends minimized resume text + generates smart intelligence + answers in ONE request.
      const port = (server.address() as { port: number }).port;
      const job1 = await context.newPage();
      await job1.goto(`http://127.0.0.1:${port}/job1`);
      const job1Tab = await worker.evaluate(
        async (url) => (await chrome.tabs.query({ url }))[0].id!,
        job1.url()
      );
      await panel.goto(`${ext}?tabId=${job1Tab}`);
      await expect(panel.getByRole('button', { name: 'Fill on website' })).toBeVisible({ timeout: 8000 });
      await expect(job1.locator('#proj')).toHaveValue('');

      const firstBatch = await worker.evaluate(() => (globalThis as any).__resumeBatches[0]);
      expect(firstBatch.hasResumeSchema).toBe(false);
      expect(firstBatch.payload.resumeText).toBeUndefined();
      await expect(panel.locator('.ai-review-item')).toContainText('42% lower latency');

      const storedIntel = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('applypilotResumeIntelligence')).applypilotResumeIntelligence
      );
      expect(storedIntel[savedDocHash]?.result?.facts?.[0]?.value).toBe('StreamCache');

      // Verified candidate knowledge must not be mutated automatically.
      const afterKnowledge = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.knowledge
      );
      expect(afterKnowledge).toEqual(beforeKnowledge);

      // Reload panel on job1 — suggestion must persist with zero duplicate AI requests.
      await panel.reload();
      await expect(panel.getByRole('button', { name: 'Fill on website' })).toBeVisible({ timeout: 8000 });
      expect(await worker.evaluate(() => (globalThis as any).__resumeBatches.length)).toBe(1);

      // Step 3: Subsequent application reuses saved intelligence and does NOT resend resumeText.
      const job2 = await context.newPage();
      await job2.goto(`http://127.0.0.1:${port}/job2`);
      const job2Tab = await worker.evaluate(
        async (url) => (await chrome.tabs.query({ url }))[0].id!,
        job2.url()
      );
      await panel.goto(`${ext}?tabId=${job2Tab}`);
      await expect(panel.getByRole('button', { name: 'Fill on website' })).toBeVisible({ timeout: 8000 });
      const batches = await worker.evaluate(() => (globalThis as any).__resumeBatches);
      expect(batches).toHaveLength(2);
      expect(batches[1].hasResumeSchema).toBe(false);
      expect(batches[1].payload.resumeText).toBeUndefined();
      expect(JSON.stringify(batches[1].payload)).toContain('resume-intel:projects.0');
      expect(JSON.stringify(batches[1].payload)).toContain('StreamCache');
      expect(JSON.stringify(batches[1].payload)).not.toContain('jordan@example.test');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('restarting scan clears stale stopped status message', async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end('<h1>Engineer application</h1><form><label>Full name<input id="name"></label></form>');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(() =>
        chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [], knowledge: { name: 'Alex' } }
        })
      );
      const site = await context.newPage();
      await site.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#stop-scan-btn')).toBeVisible({ timeout: 6000 });
      await panel.locator('#stop-scan-btn').click();
      await expect(panel.locator('#status')).toContainText('Stopped. ApplyZen is inactive on this page.');
      await panel.locator('#start-scan-btn').click();
      await expect(panel.locator('#stop-scan-btn')).toBeVisible({ timeout: 6000 });
      await expect(panel.locator('#status')).not.toContainText('Stopped. ApplyZen is inactive on this page.');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
