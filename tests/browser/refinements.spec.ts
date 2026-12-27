import { expect, test, type Page, type Worker } from '@playwright/test';
import { launchTestExtension, seedResumeProvider, type FixtureStorage } from './ext-helper';

const resumeFile = {
  name: 'fixture.txt', mimeType: 'text/plain',
  buffer: Buffer.from('Taylor Example\ntaylor@example.test\nSKILLS\nRedis')
};

async function resumeFlow(mode: 'fast' | 'slow' | 'malformed' | 'timeout' | 'rejected',
  check: (page: Page, worker: Worker) => Promise<void>) {
  const { context, cleanup } = await launchTestExtension();
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await seedResumeProvider(worker);
    await worker.evaluate(mode => {
      const mock = (globalThis as any).provider = { mode, calls: 0, aborted: 0, release: () => {} };
      globalThis.fetch = async (_, init) => {
        mock.calls++;
        if (mock.mode === 'slow') await new Promise<void>((resolve, reject) => {
          mock.release = resolve;
          init!.signal!.addEventListener('abort', () => {
            mock.aborted++;
            reject(init!.signal!.reason);
          });
        });
        if (mock.mode === 'timeout') throw new DOMException('timeout', 'AbortError');
        if (mock.mode === 'rejected') return new Response('', {status: 403});
        const result = mock.mode === 'malformed' ? '{' : JSON.stringify({
          facts: [{path:'name', value:'Taylor Example', sourceExcerpt:'Taylor Example', uncertain:false}],
          warnings: []
        });
        return Response.json({status:'completed', output:[{content:[{type:'output_text', text:result}]}],
          usage:{input_tokens:20, output_tokens:8}});
      };
    }, mode);
    const panel = await context.newPage();
    await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
    await panel.locator('#document').waitFor({state:'attached'});
    await panel.evaluate(() => {
      const bar = document.querySelector('#processing progress')!;
      const stages: number[] = (window as any).stages = [];
      new MutationObserver(records => {
        for (const [index] of records.entries())
          stages.push(Number(records[index+1]?.oldValue ?? bar.getAttribute('value')));
      }).observe(bar, {attributes:true,attributeFilter:['value'],attributeOldValue:true});
    });
    await panel.locator('#document').setInputFiles(resumeFile);
    await check(panel, worker);
  } finally {
    await context.close();
    cleanup();
  }
}
const stages = (panel: Page) => panel.evaluate(() => (window as any).stages as number[]);
const calls = (worker: Worker) => worker.evaluate(() => (globalThis as any).provider.calls);

test('fast interpretation, review again, edited Learn and duplicate upload use one generation', async () => {
  await resumeFlow('fast', async (panel, worker) => {
    await expect(panel.locator('#review')).toContainText('100% · Profile ready');
    expect(await stages(panel)).toEqual([10,30,50,70,90,100]);
    await panel.getByRole('button',{name:'Learn',exact:true}).click();
    const dialog = panel.getByRole('dialog');
    await expect(dialog.locator('input, textarea, pre')).toHaveCount(0);
    await expect(dialog).not.toContainText('Taylor Example');
    await dialog.getByText('Review again').click();
    await panel.getByLabel('Full name',{exact:true}).fill('Taylor Edited');
    await panel.locator('#learn-profile').click();
    await dialog.getByText('Yes, learn my profile').click();
    await expect(dialog).toBeHidden();
    const state = await worker.evaluate(async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate);
    expect(state.knowledge.name).toBe('Taylor Edited');
    expect(state.knowledge.provenance.name).toMatchObject({origin:'user-reviewed',excerpt:'Taylor Example'});
    expect(await calls(worker)).toBe(1);
    await panel.locator('#open-profile-btn').click();
    await panel.locator('#nav-resumes').click();
    await panel.locator('#document').setInputFiles({...resumeFile,name:'duplicate.txt'});
    await expect(panel.locator('#status')).toContainText('Duplicate');
    expect(await calls(worker)).toBe(1);
  });
});

test('slow interpretation stays at 70, cancels the POST and retries without duplicate uploads', async () => {
  await resumeFlow('slow', async (panel, worker) => {
    await expect(panel.locator('#resume-stage')).toContainText('70%');
    await expect(panel.locator('#resume-elapsed')).toHaveText(/[1-9]\d*s elapsed/);
    await expect(panel.locator('#document')).toBeDisabled();
    await panel.locator('#document').dispatchEvent('change');
    expect(await calls(worker)).toBe(1);
    await panel.locator('#cancel-extraction').click();
    await expect(panel.locator('#status')).toContainText('cancelled');
    expect(await stages(panel)).toEqual([10,30,50,70]);
    expect(await worker.evaluate(() => (globalThis as any).provider.aborted)).toBe(1);
    await worker.evaluate(() => { (globalThis as any).provider.mode = 'fast'; });
    await panel.locator('#document').setInputFiles(resumeFile);
    await expect(panel.locator('#review')).toContainText('100%');
    expect(await calls(worker)).toBe(2);
    expect(await worker.evaluate(async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.documents.length)).toBe(1);
  });
});

for (const [mode, error] of [['malformed','malformed'], ['timeout','timed out'], ['rejected','rejected']] as const) {
  test('resume ' + mode + ' leaves a recoverable local draft below 100%', async () => {
    await resumeFlow(mode, async (panel, worker) => {
      await expect(panel.getByText('Retry AI extraction')).toBeVisible();
      await expect(panel.locator('#status')).toContainText(error);
      expect(await stages(panel)).toEqual([10,30,50,70]);
      expect(await calls(worker)).toBe(1);
    });
  });
}

test('stale profile preparation stops at 90 and reuses the validated interpretation', async () => {
  await resumeFlow('slow', async (panel, worker) => {
    await expect.poll(() => calls(worker)).toBe(1);
    await worker.evaluate(async () => {
      const {candidate} = await chrome.storage.local.get<FixtureStorage>('candidate');
      await chrome.storage.local.set({candidate:{...candidate,updatedAt:'2030-01-02T00:00:00Z'}});
      (globalThis as any).provider.release();
    });
    await expect(panel.locator('#status')).toContainText('profile changed');
    expect(await stages(panel)).toEqual([10,30,50,70,90]);
    await panel.reload();
    await panel.locator('#document').setInputFiles(resumeFile);
    await expect(panel.locator('#review')).toContainText('100%');
    expect(await calls(worker)).toBe(1);
  });
});

async function application(html: string, check: (page: Page, panel: Page, worker: Worker) => Promise<void>) {
  const {context,cleanup} = await launchTestExtension({grantLocalhost:true});
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(async () => {
      await chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{
        name:'Taylor Example',phone:'+44 7700900123',provenance:{phone:{origin:'user-reviewed'}}}},
        applypilotSettings:{aiEnabled:true,pageAiConsent:true}});
      await chrome.storage.session.set({applypilotAiSession:{provider:'openai',model:'fixture',key:'synthetic-session',
        revision:'fixture-v1',sessionOnly:true}});
      (globalThis as any).provider = {calls:0};
      globalThis.fetch = async () => { (globalThis as any).provider.calls++; throw Error('Unexpected generation'); };
    });
    const page = await context.newPage();
    await page.route('http://127.0.0.1/**', route => route.fulfill({
      contentType:'text/html',body:'<!doctype html><h1>Engineer application</h1>'+html
    }));
    await page.goto('http://127.0.0.1/apply');
    const panel = await context.newPage();
    await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
    await expect(page.locator('#name')).toHaveValue('Taylor Example');
    await check(page,panel,worker);
  } finally {await context.close(); cleanup();}
}

test('WhatsApp contacts fill locally, membership and consent stay manual in logical containers', async () => {
  await application(`<form><label>Full name<input id="name"></label>
    <div role="listitem"><div role="heading">Phone Number (WhatsApp)</div><input id="contact" type="tel"></div>
    <label>WhatsApp Contact Number<input type="tel" pattern="[0-9]{10}" id="digits"></label>
    <label>Mobile Number Registered on WhatsApp<input id="mobile"></label>
    <label>Joining WhatsApp is Mandatory<input id="joining"></label>
    <label>Have you joined our WhatsApp group?<select id="member"><option value="">Choose</option><option>Yes</option><option>No</option></select></label>
    <label>Do you consent to being contacted through WhatsApp?<input type="checkbox" id="consent"></label>
    <label>WhatsApp number<input aria-describedby="desc" id="context"></label><p id="desc">Confirm you joined the group</p>
  </form>`, async (site,panel,worker) => {
    await expect(site.locator('#contact')).toHaveValue('+44 7700900123');
    await expect(site.locator('#digits')).toHaveValue('7700900123');
    await expect(site.locator('#mobile')).toHaveValue('+44 7700900123');
    await expect(site.locator('#consent')).not.toBeChecked();
    for (const id of ['joining','member','context']) await expect(site.locator('#'+id)).toHaveValue('');
    await panel.getByRole('button',{name:/Joining WhatsApp/}).click();
    await expect(site.locator('#joining')).toBeFocused();
    await site.fill('#joining','I will review this separately.');
    await expect(panel.locator('#completed-section')).toContainText('I will review this separately.');
    await site.fill('#contact','+44 7700900789');
    await panel.locator('#rescan-btn').click();
    await expect(panel.locator('#completed-section')).toContainText('+44 7700900789');
    await expect(site.locator('#contact')).toHaveValue('+44 7700900789');
    expect(await calls(worker)).toBe(0);
  });
});

for (const mode of ['reset','spa','late','route']) {
  test('submission '+mode+' preserves final edits and records a single receipt', async () => {
    const delay = mode === 'late' ? 5100 : 600;
    await application(`<form id="application">
      <label>Full name<input id="name" required></label>
      <label>Phone Number (WhatsApp)<input id="wa" required></label>
      <button>Submit application</button>
    </form>
    <div role="status" id="receipt"></div>
    <script>
      const form = document.querySelector('form');
      form.onsubmit = e => {
        e.preventDefault();
        form.reset();
        document.querySelector('#name').setAttribute('aria-invalid','true');
        if ('${mode}'==='spa' || '${mode}'==='route') {
          form.remove();
          history.pushState({}, '', '/confirmation');
        }
        setTimeout(() => {
          const text = '${mode}'==='route' ? 'Confirmation ID: R12345' : 'Application submitted successfully! We will contact you soon.';
          document.querySelector('#receipt').textContent=text;
          const copy = document.createElement('p');
          copy.textContent=text;
          document.body.append(copy);
        }, ${delay});
      };
    </script>`, async (site,panel,worker) => {
      await expect(site.locator('#wa')).toHaveValue('+44 7700900123');
      await site.fill('#wa','+44 7700900456');
      await site.getByRole('button').click();
      await expect(panel.locator('#submission-pending')).toBeVisible();
      if (mode === 'late') await expect(panel.locator('#unconfirmed-card')).toBeVisible({timeout:5000});
      const success = panel.locator('#submitted-card');
      await expect(success).toContainText('Confirmed by website');
      await expect(success).toContainText('Phone Number (WhatsApp)');
      await expect(panel.locator('#action-primary-btn, #rescan-btn, .is-invalid')).toHaveCount(0);
      await expect(panel.locator('#scan-results')).not.toContainText(/Fix the highlighted|Needs attention|Submit on website/);
      const read = () => worker.evaluate(() => chrome.storage.local.get<FixtureStorage>(['applypilotApplicationSessions','applypilotHistory','approvedAnswers']));
      await expect.poll(async () => (await read()).applypilotApplicationSessions[0].submissionState).toBe('submitted');
      const state = await read();
      expect(state.applypilotHistory).toHaveLength(1);
      expect(state.applypilotApplicationSessions).toHaveLength(1);
      expect(state.applypilotApplicationSessions[0].pages[0].questions.find(q=>q.text.includes('WhatsApp'))).toMatchObject({
        filledValue:'+44 7700900456', userEditedAnswer:'+44 7700900456'
      });
      await success.getByText('Yes, remember').click();
      await expect(success).toHaveCount(0);
      expect(Object.values((await read()).approvedAnswers).map(a=>a.value)).toEqual(['+44 7700900456']);
      if (mode==='reset') {
        await site.evaluate(() => document.body.append(document.createElement('p')));
        await expect(site.locator('#name')).toHaveValue('');
        await expect(site.locator('#wa')).toHaveValue('');
      }
      expect(await calls(worker)).toBe(0);
    });
  });
}

test('stale receipts, future instructions and unrelated status updates do not confirm submission', async () => {
  await application(`<div role="status">Application submitted successfully!</div>
    <form><label>Full name<input id="name" required></label><button>Submit application</button></form>
    <div id="notice" role="status"></div>
    <script>
      document.querySelector('form').onsubmit = e => {
        e.preventDefault();
        document.querySelector('#notice').textContent = 'If your application is submitted successfully we will email you.';
        setTimeout(() => document.querySelector('#notice').textContent = 'Feedback successfully submitted.', 350);
      };
    </script>`, async (site, panel, worker) => {
    await site.getByRole('button').click();
    await expect(panel.locator('#submission-pending')).toBeVisible();
    await expect(panel.locator('#unconfirmed-card')).toBeVisible({ timeout: 6000 });
    await expect(panel.locator('#submitted-card')).toHaveCount(0);
    const history = await worker.evaluate(async () =>
      (await chrome.storage.local.get<FixtureStorage>('applypilotHistory')).applypilotHistory);
    expect(history || []).toHaveLength(0);
    expect(await calls(worker)).toBe(0);
  });
});

test('a new accessible receipt inside an open shadow root overrides stale invalid controls', async () => {
  await application(`<form><label>Full name<input id="name" required></label><button>Submit application</button></form>
    <aside></aside>
    <script>
      const root = document.querySelector('aside').attachShadow({ mode: 'open' });
      const live = document.createElement('div');
      live.setAttribute('role', 'status');
      live.style.minHeight = '1px';
      root.append(live);
      document.querySelector('form').onsubmit = e => {
        e.preventDefault();
        e.target.reset();
        document.querySelector('#name').setAttribute('aria-invalid', 'true');
        setTimeout(() => live.setAttribute('aria-label', 'Application submitted successfully!'), 500);
      };
    </script>`, async (site, panel, worker) => {
    await site.getByRole('button').click();
    await expect(panel.locator('#submission-pending')).toBeVisible();
    const history = () => worker.evaluate(async () =>
      (await chrome.storage.local.get<FixtureStorage>('applypilotHistory')).applypilotHistory);
    await expect.poll(history).toHaveLength(1);
    await expect(panel.locator('#submission-pending, .is-invalid, #action-primary-btn')).toHaveCount(0);
    expect(await calls(worker)).toBe(0);
  });
});
