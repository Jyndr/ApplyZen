import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FixtureStorage } from './ext-helper';

const resume = [
  'Morgan Rivera', 'morgan@example.test', '+44 7700900123', 'London, United Kingdom',
  'EDUCATION', 'Example University 2025', 'SKILLS', 'TypeScript, PostgreSQL',
  'PROJECTS', 'RiverMap', 'RiverMap uses PostgreSQL for mapping.', 'https://github.com/morgan-example'
].join('\n');

async function fixture(upgrade = false) {
  const root = mkdtempSync(join(tmpdir(), 'applyzen-package-'));
  const dir = process.env.APPLYZEN_ZIP ? join(root, 'extension') : resolve('dist');
  const prior = upgrade && process.env.APPLYZEN_ZIP && process.env.APPLYZEN_PREVIOUS_ZIP;
  if (process.env.APPLYZEN_ZIP) execFileSync('unzip', ['-q', prior || process.env.APPLYZEN_ZIP, '-d', dir]);
  let browser: BrowserContext | undefined;
  const launch = async () => {
    await browser?.close();
    if (browser && prior) {
      // Replace only the unpacked extension in our temporary test directory.
      rmSync(dir, {recursive:true, force:true});
      execFileSync('unzip', ['-q', process.env.APPLYZEN_ZIP!, '-d', dir]);
    }
    const brave = process.env.APPLYZEN_BROWSER === 'brave';
    const context = browser = await chromium.launchPersistentContext(join(root, 'profile'), {
      ...(brave ? { executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' } :
        { channel: process.env.APPLYZEN_BROWSER === 'chrome' ? 'chrome' : 'chromium' }),
      headless: true, ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--enable-unsafe-extension-debugging']
    });
    test.info().annotations.push({type:'engine',description:context.browser()!.version()});
    const cdp = await context.browser()!.newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: dir });
    const worker = context.serviceWorkers().find(w => w.url().includes(id)) ||
      await context.waitForEvent('serviceworker', { predicate: w => w.url().includes(id), timeout: 8000 });
    await worker.evaluate(() => {
      // Never issue an unplanned external request after a process restart.
      globalThis.fetch = async () => { throw Error('Unexpected outbound request in test'); };
    });
    const url = 'chrome-extension://' + id + '/index.html';
    const candidate = () => worker.evaluate(async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate);
    async function activate(html: string, path = 'apply') {
      const site = await context.newPage();
      await site.route('http://127.0.0.1/**', route => route.fulfill({ contentType: 'text/html', body: html }));
      await site.goto('http://127.0.0.1/' + path);
      await site.bringToFront();
      const { targetInfos } = await cdp.send('Target.getTargets', {filter:[{type:'tab'}]});
      const targetInfo = targetInfos.find(t => t.url === site.url())!;
      await cdp.send('Extensions.triggerAction', { id, targetId: targetInfo.targetId });
      await expect.poll(() => worker.evaluate(async () => !!(await chrome.storage.session.get('applypilotActivation')).applypilotActivation)).toBeTruthy();
      return site;
    }
    return { context, worker, url, candidate, activate };
  };
  return { launch, dispose: async () => { await browser?.close(); rmSync(root, { recursive: true, force: true }); } };
}

// Only provider I/O is simulated. The worker still validates excerpts, processes and caches results.
async function mockResume(worker: Worker) {
  await worker.evaluate(async () => {
    await chrome.storage.local.set({
      applypilotAiVault: { provider: 'openai', model: 'fixture', apiKey: 'synthetic-only', revision: 'fixture' },
      applypilotSettings: { aiEnabled: true, pageAiConsent: false, aiFirst: true }
    });
    globalThis.fetch = async () => {
      const facts = [
        ['name', 'Morgan Rivera'], ['firstName', 'Morgan'], ['lastName', 'Rivera'],
        ['education.0.institution', 'Example University'], ['education.0.graduationYear', '2025'],
        ['skills.0', 'PostgreSQL'], ['projects.0.name', 'RiverMap'],
        ['projects.0.description', 'RiverMap uses PostgreSQL for mapping.']
      ].map(([path, value]) => ({ path, value, sourceExcerpt: value, uncertain: false }));
      return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text',
        text: JSON.stringify({ facts, warnings: [] }) }] }], usage: { input_tokens: 10, output_tokens: 10 } });
    };
  });
}

const form = `<h1>Software engineer application</h1><form oninput="event.target.dataset.accepted=event.target.value">
  <label>Given name <span aria-hidden="true">*</span><input id="first" autocomplete="given-name"></label>
  <label for="last">Family name <span aria-hidden="true">*</span></label><input id="last">
  <label>Email<input type="email" required id="email"></label>
  <label>Country calling code<select id="dial"><option value="">Select</option><option>+44</option><option>+1</option></select></label>
  <label>Contact number<input type="tel" id="phone" required pattern="[0-9]{10}"></label>
  <label>University<input id="school"></label><label>Graduation year<input type="number" id="year"></label>
  <button type="submit">Submit application</button></form>`;

test('packaged resume review survives process restart and fills accepted controls after toolbar activation', async () => {
  const f = await fixture();
  try {
    const first = await f.launch();
    await mockResume(first.worker);
    const editor = await first.context.newPage();
    await editor.goto(first.url);
    await editor.locator('#document').setInputFiles({ name: 'synthetic.txt', mimeType: 'text/plain', buffer: Buffer.from(resume) });
    await expect(editor.locator('#learn-profile')).toBeVisible();
    expect((await first.candidate()).documents[0].pendingReview).toBe(true);
    await editor.locator('#learn-profile').click();
    if (process.env.APPLYZEN_CAPTURE_DIR) {
      await editor.setViewportSize({width:1280,height:800});
      await expect(editor.getByRole('dialog')).toBeVisible();
      await editor.screenshot({path:join(process.env.APPLYZEN_CAPTURE_DIR,'review.png'),animations:'disabled'});
    }
    await editor.getByRole('button', { name: 'Yes, learn my profile' }).click();
    await expect(editor.getByRole('dialog')).toBeHidden();
    const saved = await first.candidate();
    expect(saved.documents[0].pendingReview).toBe(false);
    expect.soft(Object.entries(saved.knowledge.provenance).filter(([,v]) => /^(ai-generated|resume-extracted)$/.test(v.origin)).map(([k]) => k)).toEqual([]);
    const next = await f.launch();
    expect((await next.candidate()).knowledge).toEqual(saved.knowledge);
    expect(await next.worker.evaluate(async () => (await chrome.storage.local.get<FixtureStorage>('applypilotAiVault')).applypilotAiVault?.apiKey === 'synthetic-only')).toBe(true);
    const site = await next.activate(form);
    // Execute in the isolated world with the real activeTab grant. Only
    // report the access decision, never return a credential to the page.
    expect(await next.worker.evaluate(async () => {
      const {applypilotActivation} = await chrome.storage.session.get<{applypilotActivation:{tabId:number}}>('applypilotActivation');
      const [access] = await chrome.scripting.executeScript({
        target:{tabId:applypilotActivation.tabId},
        func:async () => {
          try {
            await chrome.storage.local.get<FixtureStorage>('applypilotAiVault');
            return 'allowed';
          } catch { return 'denied'; }
        }
      });
      return access.result;
    })).toBe('denied');
    const panel = await next.context.newPage();
    await panel.goto(next.url);
    await expect(site.locator('#email')).toHaveValue('morgan@example.test');
    for (const [key, value] of Object.entries({first:'Morgan', last:'Rivera', email:'morgan@example.test', dial:'+44', phone:'7700900123', school:'Example University', year:'2025'})) {
      await expect.soft(site.locator('#'+key)).toHaveValue(value, {timeout:1200});
      await expect.soft(site.locator('#'+key)).toHaveAttribute('data-accepted', value, {timeout:300});
    }
    expect(await site.locator('form').evaluate(el => (el as HTMLFormElement).checkValidity())).toBe(true);
    if (process.env.APPLYZEN_CAPTURE_DIR) {
      const tabId = await next.worker.evaluate(async () =>
        (await chrome.storage.session.get<{applypilotActivation:{tabId:number}}>('applypilotActivation')).applypilotActivation.tabId);
      const full = await next.context.newPage();
      await full.setViewportSize({width:1280,height:800});
      await full.goto(next.url + '?view=full&activate=1&tabId=' + tabId);
      await full.locator('#scan-results summary').filter({hasText:'Completed fields'}).first().click();
      await full.screenshot({path:join(process.env.APPLYZEN_CAPTURE_DIR,'workspace.png'),animations:'disabled'});
      await full.close();
    }
    await panel.locator('#open-profile-btn').click();
    await expect(panel.locator('#profile summary small, #learn-profile')).toHaveCount(0);
  } finally { await f.dispose(); }
});

test('manual identity survives one-click learning, reopening the panel and a new application after restart', async () => {
  const f = await fixture();
  try {
    const {context,worker,activate,url} = await f.launch();
    await worker.evaluate(async () => chrome.storage.local.set({ candidate:{ version:1, onboardingStarted:true } }));
    const site = await activate(`<h1>Developer application</h1><form onsubmit="event.preventDefault();document.body.innerHTML='<h1>Application submitted</h1><p>Thank you for applying.</p>'">
      <label for="given">First name <span aria-hidden="true">*</span></label><input id="given">
      <label>Surname<input id="surname"></label><label>Mobile number<input id="mobile" type="tel"></label>
      <button type="submit">Submit application</button></form>`);
    const panel = await context.newPage();
    await panel.goto(url);
    await expect(panel.locator('#scanner-root')).toContainText('First name');
    await expect(panel.locator('details').filter({hasText:'Optional questions'})).not.toContainText('First name');
    await site.fill('#given','Mina');
    await site.fill('#surname','Porter');
    await site.fill('#mobile','7700900123');
    await site.getByRole('button').click();
    const card = panel.locator('#submitted-card');
    await expect(card).toContainText('Mobile number');
    if (process.env.APPLYZEN_CAPTURE_DIR) {
      await panel.setViewportSize({width:1280,height:800});
      await panel.screenshot({path:join(process.env.APPLYZEN_CAPTURE_DIR,'learning.png'),animations:'disabled'});
    }
    // A real chrome.storage.local quota error should retain the pending values.
    // The receipt and history writes can finish between the size read and set.
    await expect(async () => {
      await worker.evaluate(async () => {
        const store = chrome.storage.local;
        const space = store.QUOTA_BYTES - await store.getBytesInUse(null);
        await store.set({padding:'x'.repeat(space-150)});
      });
    }).toPass({timeout: 3000});
    await card.getByRole('button',{name:'Yes, remember'}).click();
    await expect(card.getByRole('alert')).toContainText(/storage/i);
    await expect(card.getByLabel('Answer to First name')).toHaveValue('Mina');
    await worker.evaluate(async () => chrome.storage.local.remove('padding'));
    await card.getByRole('button',{name:'Yes, remember'}).click();
    await expect(panel.locator('#start-scan-btn')).toBeVisible();
    await expect(card).toHaveCount(0);
    expect(await worker.evaluate(async () => Object.keys((await chrome.storage.local.get<FixtureStorage>('approvedAnswers')).approvedAnswers).length)).toBe(3);
    await panel.reload();
    await panel.waitForTimeout(900);
    await expect.soft(panel.locator('#start-scan-btn')).toBeVisible({timeout:1000});
    await site.goto('http://127.0.0.1/another');
    await site.setContent(form);
    await panel.locator('#start-scan-btn').click();
    await expect(site.locator('#first')).toHaveValue('Mina');
    await expect(site.locator('#last')).toHaveValue('Porter');
    await expect(site.locator('#phone')).toHaveValue('7700900123');
    const next = await f.launch();
    const other = await next.activate(form,'second');
    const second = await next.context.newPage();
    await second.goto(next.url);
    await expect.soft(other.locator('#first')).toHaveValue('Mina');
    await expect.soft(other.locator('#last')).toHaveValue('Porter');
    await expect(other.locator('#phone')).toHaveValue('7700900123');
  } finally { await f.dispose(); }
});

test('in-place recovery preserves the saved original, credentials, history and unrelated records', async () => {
  const f = await fixture(true);
  try {
    const first = await f.launch();
    await mockResume(first.worker);
    const editor = await first.context.newPage();
    await editor.goto(first.url);
    await editor.locator('#document').setInputFiles({name:'recovery.txt', mimeType:'text/plain', buffer:Buffer.from(resume)});
    await editor.locator('#learn-profile').click();
    await editor.getByRole('button', { name: /^(?:Confirm and continue|Yes, learn my profile)$/ }).click();
    await expect(editor.getByRole('dialog')).toBeHidden();
    const prior = await first.candidate();
    // Recreate the partially reviewed state even on a same-version reinstall.
    prior.knowledge.provenance.firstName.origin = 'ai-generated';
    prior.knowledge.provenance.lastName.origin = 'ai-generated';
    prior.knowledge.provenance['projects.0'].origin = 'ai-generated';
    prior.knowledge.provenance['projects.0.name'].origin = 'user-reviewed';
    prior.knowledge.provenance['projects.0.description'].origin = 'user-reviewed';
    prior.knowledge.preferences = {workMode:['Hybrid']};
    prior.projects = [{id:'r',approvedAt:new Date().toISOString(), report:{title:'Saved report',repository:'https://example.test/r'}}] as any;
    await first.worker.evaluate(async candidate => {
      await chrome.storage.local.set({candidate, applypilotHistory:[{id:'history-id'}],
        approvedAnswers:{legacy:{scope:'legacy',value:'Saved',question:'Custom answer',savedAt:'2026-01-01'}}});
    },prior);
    const next = await f.launch();
    const panel = await next.context.newPage();
    await panel.goto(next.url+'?panel=profile');
    await panel.locator('#learn-profile').click();
    await expect(panel.locator('dialog')).not.toContainText('Morgan');
    await expect(panel.locator('dialog [data-path^="projects."]')).toHaveCount(0);
    await panel.getByRole('button',{name:'Yes, learn my profile'}).click();
    await expect(panel.locator('#start-scan-btn')).toBeVisible();
    await panel.reload();
    await expect(panel.locator('#learn-profile')).toHaveCount(0);
    const after = await next.candidate();
    expect(after.documents).toEqual(prior.documents);
    expect(after.projects).toEqual(prior.projects);
    expect(after.knowledge.preferences).toEqual(prior.knowledge.preferences);
    expect(after.knowledge.provenance.firstName.origin).toBe('ai-generated-and-user-approved');
    expect(await next.worker.evaluate(async id => {
      const r = await chrome.storage.local.get<FixtureStorage>(['applypilotHistory','approvedAnswers','applypilotAiVault']);
      const db = await new Promise<IDBDatabase>((resolve,reject) => {
        const req = indexedDB.open('applypilot-files'); req.onsuccess = () => resolve(req.result); req.onerror = reject;
      });
      const bytes = await new Promise<Blob>((resolve,reject) => {
        const req = db.transaction('resumes').objectStore('resumes').get(id);
        req.onsuccess = () => resolve(req.result); req.onerror = reject;
      });
      db.close();
      return [r.applypilotHistory[0].id,r.approvedAnswers.legacy.value,r.applypilotAiVault.model,await bytes.text()];
    },after.documents[0].id)).toEqual(['history-id','Saved','fixture',resume]);
    await panel.close();
    const site = await next.activate(form);
    const scan = await next.context.newPage();
    await scan.goto(next.url);
    await expect(site.locator('#first')).toHaveValue('Morgan');
    await expect(site.locator('#last')).toHaveValue('Rivera');
  } finally { await f.dispose(); }
});

test('a bare cover letter prompt receives approved evidence after import, while salary stays local', async () => {
  const f = await fixture();
  try {
    const initial = await f.launch();
    await mockResume(initial.worker);
    const page = await initial.context.newPage();
    await page.goto(initial.url);
    await page.locator('#document').setInputFiles({name:'profile.txt', mimeType:'text/plain', buffer:Buffer.from(resume)});
    await page.locator('#learn-profile').click();
    await page.getByRole('button',{name:'Yes, learn my profile'}).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.close();
    const {context, worker, url, activate} = await f.launch();
    await worker.evaluate(async () => {
      await chrome.storage.local.set({applypilotSettings:{aiEnabled:true,aiFirst:true,pageAiConsent:true,aiConsentProvider:'openai'}});
      (globalThis as any).requests = [];
      globalThis.fetch = async (_input,init) => {
        const body = JSON.parse(String(init?.body));
        const payload = JSON.parse(body.input);
        (globalThis as any).requests.push(payload);
        const results = payload.questions.map((entry:any) => {
          const supported = entry.evidence?.some((e:any) => e.id === 'projects.0' && e.text.includes('RiverMap'));
          return {
            questionId:entry.question.id,
            interpretation:{intent:'cover letter',requiredInformation:[],jobDependent:true,expectedFormat:'paragraph',constraints:[]},
            proposedAnswer:supported ? (entry.correctionHint ?
              'I am excited to apply for the software engineer role because I enjoy turning data into useful tools. I would bring a practical perspective on how software can make geographic information easier to use.\n\nRiverMap uses PostgreSQL for mapping. I would bring that project background to discussions about how people find and interpret the information they need.\n\nI look forward to discussing how I could contribute to your engineering team.' :
              'I would bring my project background to this role. RiverMap uses PostgreSQL for mapping.') : '',
            answerType:supported ? 'contextual-narrative' : 'unresolved', supportingEvidenceIds:supported ? ['projects.0'] : [],
            provenance:supported ? 'evidence-backed' : 'unresolved',confidence:supported ? 'high' : 'low',
            inferenceExplanation:'',unresolvedReason:supported ? '' : 'Missing candidate background',
            unsupportedClaims:[],uncertainClaims:[],clarificationRequired:!supported
          };
        });
        return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}],
          usage:{input_tokens:20,output_tokens:10}});
      };
    });
    const site = await activate(`<h1>Software engineer application</h1>
      <form onsubmit="event.preventDefault();document.body.innerHTML='<h1>Application submitted</h1><p>Thank you for applying.</p>'">
      <label>Given name<input id="first" required></label>
      <label>Family name<input id="last" required></label>
      <label>WhatsApp number<input type="tel" id="wa"></label>
      <label>Cover letter<textarea id="cover"></textarea></label>
      <label>Expected salary<input id="salary"></label>
      <button type="submit">Submit application</button></form>`);
    const panel = await context.newPage();
    await panel.goto(url);
    const requests = () => worker.evaluate(() => JSON.stringify((globalThis as any).requests));
    await expect.poll(requests,{timeout:8000}).toContain('Cover letter');
    expect(await requests()).toContain('RiverMap');
    expect(await requests()).not.toMatch(/morgan@example|7700900123|Expected salary|Morgan Rivera|synthetic-only/i);
    await expect(site.locator('#cover')).toHaveValue(/RiverMap uses PostgreSQL/, {timeout:6000});
    const letter = await site.locator('#cover').inputValue();
    expect(letter).toContain('software engineer');
    expect(letter.split('\n\n')).toHaveLength(3);
    expect(letter).toMatch(/contribute to your engineering team\.$/);
    expect(JSON.parse(await requests())).toHaveLength(2);
    await expect(panel.getByText(/Review AI drafts on the website/)).toBeVisible();
    await expect(site.locator('#salary')).toHaveValue('');
    await expect(site.locator('#first')).toHaveValue('Morgan');
    await expect(site.locator('#last')).toHaveValue('Rivera');
    await expect(site.locator('#wa')).toHaveValue('+44 7700900123');
    await site.fill('#wa','+44 7700900567');
    await site.getByRole('button',{name:'Submit application'}).click();
    const card = panel.locator('#submitted-card');
    await expect(card).toContainText('WhatsApp number');
    await expect(card).not.toContainText(/Expected salary|Cover letter/);
    await card.getByRole('button',{name:'Yes, remember'}).click();
    await expect(panel.locator('#start-scan-btn')).toBeVisible();
    await expect(card).toHaveCount(0);
    const next = await f.launch();
    const second = await next.activate(`<h1>Another application</h1><form>
      <label>WhatsApp mobile number<input required type="tel" id="saved"></label>
      <label>First name<input required id="known"></label></form>`, 'another');
    await (await next.context.newPage()).goto(next.url);
    await expect(second.locator('#saved')).toHaveValue('+44 7700900567');
    await expect(second.locator('#known')).toHaveValue('Morgan');
  } finally { await f.dispose(); }
});

test('confirmed WhatsApp, mixed conflicts, page defaults, skip and no-change submissions', async () => {
  const f = await fixture();
  try {
    const {context,worker,activate,url} = await f.launch();
    await worker.evaluate(async () => chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,
      knowledge:{name:'Avery Rivera',phone:'+44 7700900123',location:{country:'United Kingdom',city:'London'},
        provenance:{name:{origin:'user-reviewed'},phone:{origin:'user-reviewed'},'location.city':{origin:'user-reviewed'}}}}}));
    const html = `<h1>Developer application</h1>
      <form onsubmit="event.preventDefault();document.body.innerHTML='<h1>Application submitted</h1><p>Thank you for applying.</p>'">
        <label>First name<input required id="given"></label>
        <label>Current city<input id="city"></label>
        <label>WhatsApp phone number<input type="tel" required id="wa"></label>
        <label>Joining date<input type="date" id="joining"></label>
        <label>Portfolio URL<input type="url" id="portfolio"></label>
        <button type="submit">Submit application</button>
      </form>`;
    const site = await activate(html);
    const panel = await context.newPage();
    await panel.goto(url);
    await expect(site.locator('#given')).toHaveValue('Avery');
    await expect(site.locator('#wa')).toHaveValue('+44 7700900123');
    await expect(panel.getByRole('button',{name:/Use .* for WhatsApp/})).toHaveCount(0);
    await site.fill('#wa','+44 7700900567');
    await expect(panel.locator('#scan-results')).toContainText('Completed fields');
    await site.fill('#given','AVERY');
    await site.fill('#city','Bristol');
    await site.locator('#joining').evaluate((el: HTMLInputElement) => {
      el.value = '2030-02-12';
      el.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await site.getByRole('button').click();
    const card = panel.locator('#submitted-card');
    await expect(card).toContainText('WhatsApp phone number');
    await expect(card).toContainText('Different from saved');
    await expect(card).not.toContainText(/First name|Joining date/);
    await card.getByLabel('Remember Current city').check();
    await card.getByRole('button',{name:'Yes, remember'}).click();
    await expect(panel.locator('#start-scan-btn')).toBeVisible();
    expect((await worker.evaluate(async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.knowledge.location.city))).toBe('London');
    const records = () => worker.evaluate(async () => Object.values((await chrome.storage.local.get<FixtureStorage>('approvedAnswers')).approvedAnswers || {}).map((a:any) => a.question));
    expect(await records()).toEqual(['WhatsApp phone number']);
    for (const path of ['skip','same']) {
      await site.goto('http://127.0.0.1/' + path);
      await panel.locator('#start-scan-btn').click();
      await expect(site.locator('#wa')).toHaveValue('+44 7700900567');
      if (path === 'skip') await site.fill('#portfolio','https://portfolio.example.test/');
      await site.getByRole('button').click();
      await expect(card).toContainText('Application submitted successfully');
      if (path === 'skip') {
        await card.getByRole('button',{name:'Skip learning'}).click();
        await expect(card).toHaveCount(0);
      }
      await expect(panel.locator('#start-scan-btn')).toBeVisible();
      await expect(panel.locator('.ui-submission-learning')).toHaveCount(0);
      expect(await records()).toEqual(['WhatsApp phone number']);
    }
  } finally { await f.dispose(); }
});

test('verified international phone learned on one site supplies separate controls after restart', async () => {
  const f = await fixture();
  try {
    const {context,worker,activate,url} = await f.launch();
    await worker.evaluate(async () => chrome.storage.local.set({candidate:{version:1,onboardingStarted:true}}));
    const site = await activate(`<h1>Apply for role</h1><form onsubmit="event.preventDefault();document.body.innerHTML='<h1>Application submitted</h1><p>Thank you for applying.</p>'">
      <label>Telephone<input type="tel" required id="mobile"></label>
      <label>Full name<input id="name"></label><button type="submit">Submit application</button></form>`);
    const panel = await context.newPage();
    await panel.goto(url);
    await expect(panel.locator('#scan-results')).toContainText('Telephone');
    await site.fill('#mobile','+44 7700900123');
    await site.fill('#name','Morgan Rivera');
    await site.getByRole('button').click();
    await panel.getByRole('button',{name:'Yes, remember'}).click();
    await expect(panel.locator('#start-scan-btn')).toBeVisible();
    const next = await f.launch();
    const other = await next.activate(form,'different');
    await (await next.context.newPage()).goto(next.url);
    await expect(other.locator('#dial')).toHaveValue('+44');
    await expect(other.locator('#phone')).toHaveValue('7700900123');
    await expect(other.locator('#first')).toHaveValue('Morgan');
    await expect(other.locator('#last')).toHaveValue('Rivera');
  } finally { await f.dispose(); }
});

test('a controlled React form retains framework state, custom selections and delayed fields on the next step', async () => {
  const f = await fixture();
  try {
    const {context,worker,activate,url} = await f.launch();
    await worker.evaluate(async () => chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,
      knowledge:{name:'Kai Moreno',email:'kai@example.test',preferences:{workMode:['Hybrid']},
        provenance:{name:{origin:'user-reviewed'},email:{origin:'user-reviewed'},preferences:{origin:'user-provided'}}}}}));
    const site = await activate('<main><h1>Designer application</h1><div id="root"></div></main>');
    const { build } = await import('esbuild');
    const bundle = await build({
      bundle:true, write:false, define:{'process.env.NODE_ENV':'"production"'},
      stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
        import React,{useState} from 'react';
        import {createRoot} from 'react-dom/client';
        function Form() {
          const [name,setName]=useState(''),[mode,setMode]=useState(''),[next,show]=useState(false),[email,setEmail]=useState('');
          return <form onSubmit={e=>e.preventDefault()}>
            {!next ? <section>
              <label>Full name<input value={name} onChange={e=>setName(e.target.value)} required/></label>
              <div role="listbox" aria-label="Preferred work mode">{['Remote','Hybrid'].map(v=>
                <div key={v} role="option" aria-selected={mode===v} onClick={()=>setMode(v)}>{v}</div>)}</div>
              <button type="button" onClick={()=>setTimeout(()=>show(true),140)}>Next</button>
            </section> : <section>
              <label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
              <label>Existing note<input readOnly value="Keep this"/></label>
              <label><input type="checkbox" required/> I agree to the privacy policy</label>
              <button type="submit">Submit application</button>
            </section>}
            <output>{[name,mode,email].join('|')}</output>
          </form>
        }
        createRoot(document.getElementById('root')).render(<Form/>);`}
    });
    await site.addScriptTag({content:bundle.outputFiles[0].text});
    await expect(site.getByLabel('Full name')).toBeVisible();
    const panel = await context.newPage();
    await panel.goto(url);
    await expect(site.locator('output')).toHaveText('Kai Moreno|Hybrid|');
    await site.getByRole('button',{name:'Next'}).click();
    await expect(site.locator('output')).toHaveText('Kai Moreno|Hybrid|kai@example.test');
    await expect(site.getByLabel('Existing note')).toHaveValue('Keep this');
    await expect(site.getByRole('checkbox')).not.toBeChecked();
  } finally { await f.dispose(); }
});

test('reopens a cached extraction offline without a second upload or disturbing an approved fact', async () => {
  const f = await fixture();
  try {
    const first = await f.launch();
    await mockResume(first.worker);
    const editor = await first.context.newPage();
    await editor.goto(first.url);
    await editor.locator('#document').setInputFiles({name:'local.txt',mimeType:'text/plain',buffer:Buffer.from(resume)});
    await editor.locator('#learn-profile').click();
    await editor.getByRole('button',{name:'Yes, learn my profile'}).click();
    await expect(editor.getByRole('dialog')).toBeHidden();
    const saved = await first.candidate();
    await first.worker.evaluate(async () => {
      const {candidate} = await chrome.storage.local.get<FixtureStorage>('candidate');
      delete candidate.knowledge.firstName;
      delete candidate.knowledge.provenance.firstName;
      await chrome.storage.local.set({candidate});
      await chrome.storage.local.remove('applypilotAiVault');
    });
    const next = await f.launch();
    const panel = await next.context.newPage();
    await panel.goto(next.url+'?panel=upload');
    await panel.locator('#documents summary').first().click();
    await panel.getByRole('button',{name:'Review saved extraction'}).click();
    await panel.locator('#learn-profile').click();
    await expect(panel.locator('dialog input[type=checkbox]')).toHaveCount(0);
    await expect(panel.getByLabel('First name', {exact:true})).toHaveValue('Morgan');
    await panel.getByRole('button',{name:'Yes, learn my profile'}).click();
    await expect(panel.getByRole('dialog')).toBeHidden();
    const after = await next.candidate();
    expect(after.knowledge).toEqual(saved.knowledge);
    expect(after.documents).toHaveLength(1);
  } finally { await f.dispose(); }
});

// Exercise the browser-owned panel itself. No extension page is opened as a tab.
test('native side panel completes learning with a single pointer click after toolbar activation', async () => {
  const f = await fixture();
  try {
    const {context,worker,activate,url} = await f.launch();
    await worker.evaluate(async () => chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,
      knowledge:{name:'Tara Bell',provenance:{name:{origin:'user-reviewed'}}}}}));
    const site = await activate(`<h1>Engineering application</h1>
      <form onsubmit="event.preventDefault();document.body.innerHTML='<h1>Application submitted</h1><p>Thank you for applying.</p>'">
        <label>Given name<input required id="given"></label>
        <label>Family name<input required id="family"></label>
        <label>Mobile number<input required id="mobile" type="tel"></label>
        <button type="submit">Submit application</button>
      </form>`);
    await expect.poll(() => worker.evaluate(async () =>
      (await chrome.runtime.getContexts({contextTypes:[chrome.runtime.ContextType.SIDE_PANEL]})).length)).toBe(1);
    await expect(site.locator('#given')).toHaveValue('Tara');
    await expect(site.locator('#family')).toHaveValue('Bell');
    await site.fill('#mobile','7700900123');
    await site.getByRole('button').click();
    const session = await context.newCDPSession(site);
    const target = (await session.send('Target.getTargets')).targetInfos.find(t => t.url === url);
    expect(target).toBeDefined();
    const {sessionId} = await session.send('Target.attachToTarget', {targetId:target!.targetId});
    let sequence = 0;
    function panelCommand(method: string, params: Record<string,unknown>) {
      const id = ++sequence;
      return new Promise<any>((resolve,reject) => {
        const listener = (event: {sessionId:string;message:string}) => {
          if (event.sessionId !== sessionId) return;
          const reply = JSON.parse(event.message);
          if (reply.id !== id) return;
          session.off('Target.receivedMessageFromTarget',listener);
          if (reply.error || reply.result?.exceptionDetails) reject(Error('Panel command failed: ' + method));
          else resolve(reply.result);
        };
        session.on('Target.receivedMessageFromTarget',listener);
        session.send('Target.sendMessageToTarget', {sessionId,message:JSON.stringify({id,method,params})}).catch(reject);
      });
    }
    const read = async (expression:string) =>
      (await panelCommand('Runtime.evaluate',{expression,returnByValue:true})).result.value;
    const locate = () => read(`(() => {
      const card=document.querySelector('#submitted-card');
      const button=Array.from(card?.querySelectorAll('button')||[]).find(b=>b.innerText==='Yes, remember');
      if (!button || button.disabled || !card.innerText.includes('Mobile number')) return null;
      const r=button.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
      return button.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
    })()`);
    await expect.poll(locate).toBeTruthy();
    const point = await locate();
    for (const type of ['mousePressed','mouseReleased'])
      await panelCommand('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    const home = () => read(`!document.querySelector('#submitted-card') && !!document.querySelector('#start-scan-btn')?.getClientRects().length`);
    await expect.poll(home).toBe(true);
    await site.waitForTimeout(1200);
    expect(await home()).toBe(true);
    expect(await worker.evaluate(async () => {
      const {approvedAnswers} = await chrome.storage.local.get<FixtureStorage>('approvedAnswers');
      return Object.values(approvedAnswers).map(a=>a.value);
    })).toEqual(['7700900123']);
  } finally { await f.dispose(); }
});
