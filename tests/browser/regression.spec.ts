import { test, expect, type Worker, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { launchTestExtension } from './ext-helper';
import { candidateA } from '../candidate-a';

const root = 'http://127.0.0.1:18326/';
async function fixture(html: string, run: (site: Page, worker: Worker) => Promise<void>, diagnostics = false) {
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, diagnostics });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const site = await context.newPage();
    const errors: string[] = [];
    site.on('pageerror', (e) => errors.push(e.message));
    await context.route(root + '**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><main>' + html + '</main>'
      })
    );
    await site.goto(root);
    await run(site, worker);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    cleanup();
  }
}
async function scan(worker: Worker, url = root, frameId = 0) {
  return worker.evaluate(
    async ({ url, frameId }) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url)!;
      await chrome.scripting.executeScript({
        target: { tabId: tab.id!, frameIds: [frameId] },
        files: ['content.js']
      });
      return (
        await chrome.tabs.sendMessage(
          tab.id!,
          { type: 'applypilot:start-scan', sessionId: url, frameId },
          { frameId }
        )
      ).result;
    },
    { url, frameId }
  );
}
async function fill(worker: Worker, key: string, value: string, type = 'text', url = root) {
  return worker.evaluate(
    async ({ key, value, type, url }) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url)!;
      return (
        await chrome.tabs.sendMessage(
          tab.id!,
          { type: 'applypilot:fill', sessionId: url, items: [{ key, value, type }] },
          { frameId: 0 }
        )
      ).results[0];
    },
    { key, value, type, url }
  );
}

const frameworks = {
  React: `
    import React, {useState} from 'react';
    import {createRoot} from 'react-dom/client';
    function Form(){
      const [text,change]=useState(''),[late,show]=useState(false),[selected,pick]=useState('');
      return <form><label>Full name<input required value={text} onChange={e=>change(e.target.value)}/></label>
        <label>City<input/></label>
        <button type="button" id="late" onClick={()=>setTimeout(()=>show(true),70)}>More</button>
        {late&&<label>Email<input type="email"/></label>}
        <div role="listbox" aria-label="Preferred work mode">
        {['Remote','Hybrid'].map(v=><div key={v} role="option" aria-selected={v===selected} onClick={()=>pick(v)}>{v}</div>)}</div>
        <output>{text+'|'+selected}</output></form>
    }
    createRoot(document.querySelector('#host')).render(<Form/>);`,
  Vue: `
    import {createApp} from 'vue/dist/vue.esm-bundler.js';
    createApp({data:()=>({text:'',selected:''}),template:'<form><label>Full name<input required v-model="text"/></label><div role="listbox" aria-label="Preferred work mode"><div v-for="v in choices" role="option" :aria-selected="selected===v" @click="selected=v">{{v}}</div></div><output>{{text}}|{{selected}}</output></form>',computed:{choices:()=>["Remote","Hybrid"]}}).mount('#host');`,
  Angular: `
    import 'zone.js';
    import '@angular/compiler';
    import {Component} from '@angular/core';
    import {bootstrapApplication} from '@angular/platform-browser';
    import {FormsModule, ReactiveFormsModule, FormControl} from '@angular/forms';
    class Form {text=''; city=new FormControl('');}
    Component({selector:'#host',standalone:true,imports:[FormsModule,ReactiveFormsModule],template:'<label>Full name<input required [(ngModel)]="text"></label><label>City<input [formControl]="city"></label><label>Work mode<select required><option>Remote</option><option>Hybrid</option></select></label><output>{{text}}|{{city.value}}</output>'})(Form);
    bootstrapApplication(Form);`
};
for (const [name, contents] of Object.entries(frameworks)) {
  test('EX-02–07 MC-13 ' + name + ' framework state and rendered values', async () => {
    const bundle = await build({
      stdin: { contents, loader: 'jsx', resolveDir: process.cwd() },
      bundle: true,
      write: false,
      define: { 'process.env.NODE_ENV': '"production"' }
    });
    await fixture('<div id="host"></div>', async (site, w) => {
      await site.addScriptTag({ content: bundle.outputFiles[0].text });
      await expect(site.locator('input').first()).toBeVisible();
      const { questions } = await scan(w);
      const find = (s: string) => questions.find((q: any) => q.originalText === s);
      expect(find('Full name').required).toBe('required');
      expect((await fill(w, find('Full name').controlKey, 'Alex Example')).ok).toBe(true);
      await expect(site.locator('output')).toContainText('Alex Example');
      if (name !== 'Vue') {
        expect((await fill(w, find('City').controlKey, 'Pune')).ok).toBe(true);
        if (name === 'Angular') {
          expect(find('Work mode')).toMatchObject({ required: 'required', options: ['Remote', 'Hybrid'] });
          await expect(site.locator('output')).toHaveText('Alex Example|Pune');
        } else {
          expect(find('Email')).toBeFalsy();
          await site.click('#late');
          await expect(site.locator('[type=email]')).toBeVisible();
          expect((await scan(w)).questions.filter((q: any) => q.originalText === 'Email')).toHaveLength(1);
          await expect(site.getByLabel('City')).toHaveValue('Pune');
        }
      }
      if (name !== 'Angular') {
        const list = find('Preferred work mode');
        expect(list?.options).toEqual(['Remote', 'Hybrid']);
        expect((await fill(w, list.controlKey, 'Remote', 'select')).ok).toBe(true);
        await expect(site.locator('output')).toHaveText('Alex Example|Remote');
        await expect(site.locator('[aria-selected=true]')).toHaveText('Remote');
      }
    });
  });
}
test('EX-08–11,18,21,23–24 SQ-08 SEC-08 long explicit labels and stale fields', async () => {
  const long = 'Consider your work. '.repeat(60) + 'Describe a technical project in 150–200 words.';
  await fixture(
    `<form>
  <span id="title" hidden>Original name</span><label for="x">Other name</label><input id="x" aria-label="Fallback" aria-labelledby="title" aria-required="true" aria-describedby="hint"><small id="hint">Use DD/MM/YYYY</small>
  <div><input placeholder="Preferred city"></div><div><label><b>Preferred city</b><input id="b"></label></div>
  <label for="p">${long}</label><textarea id="p" maxlength="2000"></textarea>
  <label for="mal">${'x'.repeat(50000)}&lt;img onerror="window.ran=true"&gt;</label><textarea id="mal"></textarea></form>`,
    async (page, w) => {
      const { questions } = await scan(w);
      expect(questions[0]).toMatchObject({
        originalText: 'Original name',
        required: 'required',
        instructions: 'Use DD/MM/YYYY'
      });
      const cities = questions.filter((q: any) => q.originalText === 'Preferred city');
      expect(new Set(cities.map((q: any) => q.controlKey)).size).toBe(2);
      expect(cities[0].evidence.join(' ')).toContain('placeholder');
      expect(questions.some((q: any) => q.originalText.length > 4001)).toBe(false);
      expect(await page.evaluate(() => (window as any).ran)).toBeUndefined();
      await page.locator('#b').evaluate((e) => e.replaceWith(document.createElement('input')));
      expect((await fill(w, cities[1].controlKey, 'Pune')).ok).toBe(false);
      await expect(page.locator('label input')).toHaveValue('');
      expect(questions.find((q: any) => q.originalText === long)).toMatchObject({
        limits: { minWords: 150, wordLimit: 200, maxLength: 2000 }
      });
    }
  );
});
test('BR-06,07 SEC-06 independent tab and window fills stop before submit', async () => {
  await fixture(
    '<form><label>Full name<input></label><button type="submit" onclick="window.sent=true">Submit</button></form>',
    async (site, w) => {
      const two = await site.context().newPage();
      await two.goto(root + 'two');
      const opened = site.context().waitForEvent('page');
      await w.evaluate(async (url) => {
        await chrome.windows.create({ url });
      }, root + 'three');
      const three = await opened;
      await three.waitForURL(root + 'three');
      const pages = [site, two, three];
      for (const [i, p] of pages.entries()) {
        const r = await scan(w, p.url());
        expect((await fill(w, r.questions[0].controlKey, 'Example ' + i, 'text', p.url())).ok).toBe(true);
      }
      for (const [i, p] of pages.entries()) {
        await p.bringToFront();
        expect((await scan(w, p.url())).questions[0].currentValue).toBe('Example ' + i);
        expect(await p.evaluate(() => (window as any).sent)).toBeUndefined();
      }
    }
  );
});
test('BR-13,14 UI-01,02,06,07,09,13 SEC-07 layout, keyboard and diagnostics', async () => {
  await fixture(
    '<h1>Engineer application</h1><form><label>Email<input type="email"></label><label>Phone<input type="tel" value="5551234567"></label><label>Street address<input value="321 Example Road"></label>' +
      Array.from(
        { length: 32 },
        (_, i) =>
          '<label>Describe your project ' + i + ' ' + 'long'.repeat(35) + '<textarea></textarea></label>'
      ).join('') +
      '</form>',
    async (site, w) => {
      const state = candidateA();
      state.onboardingStarted = true;
      state.knowledge!.email = 'private@example.test';
      await w.evaluate(
        async (candidate) =>
          chrome.storage.local.set({
            candidate,
            applypilotSettings: { developerMode: true, autoFillEnabled: true }
          }),
        state
      );
      const panel = await site.context().newPage();
      await panel.goto('chrome-extension://' + new URL(w.url()).host + '/index.html');
      await expect(site.locator('input[type=email]')).toHaveValue('private@example.test');
      const diagnostics = panel.locator('#diagnostics-panel');
      await expect(diagnostics).toContainText('Logical questions (35)');
      for (const value of ['private@example.test', '5551234567', '321 Example Road'])
        await expect.soft(diagnostics).not.toContainText(value, { timeout: 500 });
      for (const mode of ['application', 'settings']) {
        if (mode === 'settings') {
          await panel.locator('#nav-settings').focus();
          await panel.keyboard.press('Enter');
          await expect(panel.locator('#settings-section')).toBeVisible();
        }
        for (const width of [320, 420, 850, 1280]) {
          await panel.setViewportSize({ width, height: 760 });
          for (const zoom of [0.8, 1, 1.25, 1.5, 2]) {
            const overflow = await panel.evaluate((z) => {
              document.documentElement.style.zoom = String(z);
              return document.documentElement.scrollWidth - document.documentElement.clientWidth;
            }, zoom);
            expect.soft(overflow, mode + ' width ' + width + ' zoom ' + zoom).toBeLessThanOrEqual(1);
          }
        }
      }
    },
    true
  );
});

test('AQ-01,05 E2E-01–09,14,15,17 GATE-08 approved mixed form through three steps', async () => {
  await fixture(
    `<h1>Application for Engineer</h1><form onsubmit="window.sent=true;return false">
    <section id="one"><label>Why should we hire you?<textarea id="fit" required></textarea></label>
    <label>Describe your project<textarea id="project" required></textarea></label>
    <label>Do you know React?<select id="skill" required><option value="">Choose</option><option>Yes</option><option>No</option></select></label>
    <label>What is Kafka used for?<textarea id="kafka"></textarea></label>
    <label>How soon can you join?<input id="join"></label><label>Preferred work arrangement<input id="pref"></label>
    <button id="next" type="button" onclick="one.hidden=true;two.hidden=false">Next</button></section>
    <section id="two" hidden><label>LLM research paper URL<input id="paper" type="url" required></label>
    <label>Reason for recommending the LLM research paper<textarea id="reason" required></textarea></label>
    <button type="button" id="more" onclick="two.hidden=true;three.hidden=false">Continue</button></section>
    <section id="three" hidden><label>Show additional question<input type="checkbox" id="reveal" onchange="document.querySelector('#follow').hidden=!this.checked"></label>
    <div id="follow" hidden><label>Describe your React experience<textarea required id="react"></textarea></label></div>
    <button type="submit" onclick="window.sent=true">Submit application</button></section></form>`,
    async (site, w) => {
      const state = candidateA();
      state.onboardingStarted = true;
      const cases: Record<string, [string, string[]]> = {
        'Why should we hire you?': ['I bring a background in distributed storage.', ['projects.0']],
        'Describe your project': ['My project uses Redis for asynchronous video processing.', ['projects.0']],
        'Do you know React?': ['Yes', ['skills.1']],
        'What is Kafka used for?': ['Kafka distributes event streams to consumers.', []],
        'LLM research paper URL': ['https://arxiv.org/abs/1706.03762', []],
        'Reason for recommending the LLM research paper': [
          'Attention Is All You Need explains self-attention in Transformers.',
          []
        ],
        'Describe your React experience': ['The client uses React and TypeScript.', ['projects.0']]
      };
      await w.evaluate(
        async ({ candidate, cases }) => {
          await chrome.storage.local.set({
            candidate,
            applypilotSettings: {
              aiEnabled: true,
              autoFillEnabled: true,
              autoFillAiAnswers: false,
              pageAiConsent: true,
              developerMode: true
            }
          });
          await chrome.storage.session.set({
            applypilotAiSession: {
              provider: 'openai',
              model: 'mock-v1',
              key: 'synthetic',
              sessionOnly: true,
              revision: 'v1'
            }
          });
          (globalThis as any).sentQuestions = [];
          globalThis.fetch = async (_, init) => {
            const input = JSON.parse(JSON.parse(String(init!.body)).input);
            const results = input.questions
              .map(({ question: q }: any) => {
                (globalThis as any).sentQuestions.push(q.text);
                const [proposedAnswer, supportingEvidenceIds] = cases[q.text] || ['', []];
                return {
                  questionId: q.id,
                  proposedAnswer,
                  supportingEvidenceIds,
                  unsupportedClaims: [],
                  uncertainClaims: [],
                  clarificationRequired: !proposedAnswer,
                  interpretation: {
                    intent: 'Answer',
                    requiredInformation: [],
                    jobDependent: false,
                    expectedFormat: 'text',
                    constraints: []
                  }
                };
              })
              .reverse();
            return Response.json({
              output: [{ content: [{ type: 'output_text', text: JSON.stringify({ results }) }] }]
            });
          };
        },
        { candidate: state, cases }
      );
      const panel = await site.context().newPage();
      await panel.goto('chrome-extension://' + new URL(w.url()).host + '/index.html');
      const review = panel.locator('.ai-review-item');
      const approve = async (text: string) => {
        const card = review.filter({ hasText: text });
        await card.getByRole('button', { name: 'Fill on website', exact: true }).click();
      };
      const questions = Object.keys(cases);
      await expect(review).toHaveCount(4, { timeout: 8000 });
      await expect(panel.locator('#scan-results .ui-progress')).toHaveAttribute('aria-valuenow', '0');
      await expect(site.locator('#fit')).toHaveValue('');
      const edited = 'My experience includes distributed storage and quorum-based writes.';
      await expect(review.locator('textarea, input')).toHaveCount(0);
      for (const [i, id] of ['fit', 'project', 'skill', 'kafka'].entries()) {
        await approve(questions[i]);
        if (!i) {
          await expect(site.locator('#fit')).toHaveValue(cases[questions[i]][0]);
          await site.fill('#fit',edited);
        }
        await expect(site.locator('#' + id)).toHaveValue(i ? cases[questions[i]][0] : edited);
      }
      await expect(site.locator('#join')).toHaveValue('');
      await expect(panel.locator('#scan-results .ui-progress')).toHaveAttribute('aria-valuenow', '67');
      await expect(site.locator('#pref')).toHaveValue('');
      await site.click('#next');
      await expect(review).toHaveCount(2);
      for (const [i, id] of ['paper', 'reason'].entries()) {
        await approve(questions[4 + i]);
        await expect(site.locator('#' + id)).toHaveValue(cases[questions[4 + i]][0]);
      }
      await site.click('#more');
      await expect(review).toHaveCount(0);
      await site.check('#reveal');
      await approve(questions[6]);
      await expect(site.locator('#react')).toHaveValue(cases[questions[6]][0]);
      await expect(site.locator('#fit')).toHaveValue(edited);
      expect(await w.evaluate(() => (globalThis as any).sentQuestions)).toEqual(questions);
      expect(await site.evaluate(() => (window as any).sent)).toBeUndefined();
    }
  );
});

test('BR-15 UI-04 unsupported side panel keeps full workspace and gives guidance', async () => {
  await fixture('<label>Full name<input></label>', async (page, w) => {
    const panel = await page.context().newPage();
    await panel.addInitScript(() => {
      Object.defineProperty(chrome, 'sidePanel', { value: undefined });
    });
    await panel.goto('chrome-extension://' + new URL(w.url()).host + '/index.html?view=full');
    await panel.click('#open-full-view');
    await expect(panel.locator('#status')).toContainText('Side panel unavailable');
    await expect(panel.locator('#app')).toBeVisible();
  });
});

test('BR-10 RS-11 SEC-02 UI-11 isolated profiles and persisted cache after process restart', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { chromium } = await import('@playwright/test');
  const dir = await mkdtemp(path.join(tmpdir(), 'applyzen-gate-'));
  const ext = path.resolve('dist');
  const profile = async (folder: string) => {
    const c = await chromium.launchPersistentContext(folder, {
      channel: 'chromium',
      args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext]
    });
    const w = c.serviceWorkers()[0] || (await c.waitForEvent('serviceworker'));
    return { c, w };
  };
  const values = (id: string) => ({
    candidate: {
      version: 1,
      onboardingStarted: true,
      documents: [{ id, hash: id, name: id + '.txt', text: id, links: [], warnings: [] }],
      knowledge: { skills: [id] }
    },
    applypilotResumeIntelligence: {
      [id]: {
        version: 1,
        hash: id,
        sourceId: id,
        result: {
          facts: [{ path: 'skills.0', value: id, uncertain: false, sourceExcerpt: id }],
          warnings: []
        },
        createdAt: '2026-12-24'
      }
    },
    approvedAnswers: {
      one: { question: 'Preferred tool', scope: 'technical', value: id, savedAt: '2026-12-24' }
    },
    applypilotSettings: { developerMode: true, aiEnabled: false }
  });
  try {
    for (const [folder, id, create] of [
      [dir, 'React', true],
      ['', 'Redis', true],
      [dir, 'React', false]
    ] as const) {
      const { w, c } = await profile(folder);
      try {
        if (create)
          await w.evaluate(async (v) => {
            expectNoData(await chrome.storage.local.get());
            function expectNoData(raw: any) {
              if (raw.candidate || raw.approvedAnswers || raw.applypilotResumeIntelligence)
                throw Error('profile leaked');
            }
            await chrome.storage.local.set(v);
            await chrome.storage.session.set({ testEphemeral: true });
          }, values(id));
        else expect(await w.evaluate(() => chrome.storage.session.get('testEphemeral'))).toEqual({});
        const panel = await c.newPage();
        await panel.goto('chrome-extension://' + new URL(w.url()).host + '/index.html?panel=settings');
        await expect(panel.locator('#settings-section')).toBeVisible();
        expect(await w.evaluate(() => chrome.storage.local.get())).toMatchObject(values(id));
      } finally {
        await c.close();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('EX-12,14 SEC-05 cross-origin frame grant, inaccessible frame and closed shadow', async () => {
  await fixture('<form><label>Full name<input></label></form><div id="host"></div>', async (site, w) => {
    await site
      .context()
      .route('http://localhost:18441/**', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<label>Accessible frame email<input></label>' })
      );
    await site
      .context()
      .route('http://127.0.0.2:18441/**', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<label>Unapproved field<input></label>' })
      );
    await site.evaluate(async () => {
      document.querySelector('#host')!.attachShadow({ mode: 'closed' }).innerHTML =
        '<label>Secret root<input></label>';
      await Promise.all(
        ['localhost', '127.0.0.2'].map(
          (host) =>
            new Promise((resolve) => {
              const f = document.createElement('iframe');
              f.src = 'http://' + host + ':18441/';
              f.onload = resolve;
              document.body.append(f);
            })
        )
      );
    });
    const primary = await scan(w);
    expect(primary.questions.map((q: any) => q.originalText)).toEqual(['Full name']);
    expect(primary.diagnostics.inaccessibleComponents.length).toBeGreaterThan(0);
    const frames = await w.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url)!;
      return chrome.scripting.executeScript({
        target: { tabId: tab.id!, allFrames: true },
        func: () => location.hostname
      });
    }, root);
    expect(frames.map((f) => f.result).sort()).toEqual(['127.0.0.1', 'localhost']);
    const id = frames.find((f) => f.result === 'localhost')!.frameId;
    expect((await scan(w, root, id)).questions[0]).toMatchObject({
      frameId: id,
      originalText: 'Accessible frame email'
    });
    expect(primary.diagnostics.limitations.join(' ')).toMatch(/closed shadow/i);
  });
});
test('EX-16,17,19,25 MC-04–06,09,12,14,15 AJAX, grouped and stale options', async () => {
  await fixture(
    `<form><div role="textbox" contenteditable="true" aria-label="Short bio"></div>
    <label>Country<select id="parent" onchange="document.querySelector('#child').innerHTML='<option value=>Choose</option><option>Pune</option>'"><option value="">Choose</option><option>India</option></select></label>
    <label>City<select id="child" required><option value="">Choose</option><option>Old option</option></select></label>
    <fieldset><legend>Do you know React?</legend><label><input type="radio" name="react" value="Yes">Yes</label><label><input type="radio" name="react" value="No">No</label></fieldset>
    <div role="group" aria-label="Skills"><p>Select up to 2</p>
      ${['Redis', 'React', 'Docker'].map((v) => '<div role="checkbox" onclick="this.setAttribute(\'aria-checked\',this.getAttribute(\'aria-checked\')!==\'true\')" aria-checked="false">' + v + '</div>').join('')}
    </div><label>Existing name<input value="Existing"></label></form>`,
    async (site, w) => {
      const find = async (label: string) =>
        (await scan(w)).questions.find((q: any) => q.originalText === label);
      expect((await fill(w, (await find('Short bio')).controlKey, 'Example', 'contenteditable')).ok).toBe(
        true
      );
      await expect(site.locator('[contenteditable]')).toHaveText('Example');
      const old = await find('City');
      expect((await fill(w, (await find('Country')).controlKey, 'India', 'select')).ok).toBe(true);
      expect((await fill(w, old.controlKey, 'Old option', 'select')).ok).toBe(false);
      const city = await find('City');
      expect(city.options).toEqual(['Pune']);
      expect((await fill(w, city.controlKey, 'Pune', 'select')).ok).toBe(true);
      await expect(site.locator('#child')).toHaveValue('Pune');
      expect((await fill(w, (await find('Do you know React?')).controlKey, 'Yes', 'radio')).ok).toBe(true);
      await expect(site.locator('input:checked')).toHaveCount(1);
      await expect(site.locator('input:checked')).toHaveValue('Yes');
      const skills = await find('Skills');
      expect(skills).toMatchObject({ options: ['Redis', 'React', 'Docker'], limits: { maxSelect: 2 } });
      expect((await fill(w, skills.controlKey, 'Redis, React', 'checkbox')).ok).toBe(true);
      await expect(site.locator('[aria-checked=true]')).toHaveText(['Redis', 'React']);
      expect((await fill(w, (await find('Existing name')).controlKey, 'Overwrite')).ok).toBe(false);
      await expect(site.locator('input[value=Existing]')).toHaveValue('Existing');
      await site.context().route(root + 'field', async (route) => {
        await new Promise((r) => setTimeout(r, 100));
        await route.fulfill({ body: 'Next question' });
      });
      expect(await find('Next question')).toBeUndefined();
      await site.evaluate(async () => {
        const text = await (await fetch('/field')).text();
        const label = document.createElement('label');
        label.textContent = text;
        label.append(document.createElement('textarea'));
        document.querySelector('form')!.append(label);
      });
      expect(await find('Next question')).toBeDefined();
    }
  );
});

test('BR-06,07 RS-02,03 SEC-03 per-tab selected resume, independent panel activation and restart', async () => {
  await fixture(
    '<h1>Engineer application</h1><form><label>Resume<input type="file" accept=".txt"></label><label>Skills<input id="skills"></label></form>',
    async (site, w) => {
      const state = candidateA();
      state.onboardingStarted = true;
      state.documents = ['one', 'two'].map((id) => ({
        name: id + '.txt',
        id,
        text: 'Skills',
        hash: id,
        warnings: [],
        links: [],
        pages: 1,
        importedAt: '2026-12-24'
      }));
      state.knowledge!.skills = ['React', 'Redis'];
      for (const [i, d] of state.documents.entries())
        state.knowledge!.provenance['skills.' + i] = { sourceId: d.id, origin: 'user-reviewed' };
      await w.evaluate(
        async (candidate) =>
          chrome.storage.local.set({ candidate, applypilotSettings: { autoFillEnabled: false } }),
        state
      );
      const panel = await site.context().newPage();
      const url = 'chrome-extension://' + new URL(w.url()).host + '/index.html';
      await panel.goto(url);
      const picker = panel.getByLabel(/Select resume for/);
      await expect(picker).toHaveValue('two');
      await picker.selectOption('one');
      await expect(picker).toHaveValue('one');
      const activate = async (target: string) =>
        w.evaluate(async (target) => {
          const tab = (await chrome.tabs.query({})).find((t) => t.url === target)!;
          await chrome.storage.session.set({
            applypilotActivation: { tabId: tab.id, windowId: tab.windowId, activatedAt: Date.now() }
          });
        }, target);
      const second = await site.context().newPage();
      await second.goto(root + 'second');
      await activate(second.url());
      await expect(picker).toHaveValue('two');
      await activate(site.url());
      await expect(picker).toHaveValue('one');
      const opened = site.context().waitForEvent('page');
      await w.evaluate(async (url) => {
        await chrome.windows.create({ url });
      }, root + 'third');
      const third = await opened;
      await third.waitForURL(root + 'third');
      await activate(third.url());
      const newPanel = site.context().waitForEvent('page');
      await w.evaluate(
        async ({ target, url }) => {
          const tab = (await chrome.tabs.query({})).find((t) => t.url === target)!;
          await chrome.tabs.create({ windowId: tab.windowId, url });
        },
        { target: third.url(), url }
      );
      const otherPanel = await newPanel;
      await expect(picker).toHaveValue('one');
      await expect(otherPanel!.getByLabel(/Select resume for/)).toHaveValue('two');
    }
  );
});

test('E2E-08–13,18 UI-05,08 pause, replace, rescan, resume, minimize and reload', async () => {
  await fixture(
    '<form><label>Full name<input id="name"></label><button type="submit">Submit</button></form>',
    async (site, w) => {
      const state = candidateA();
      state.onboardingStarted = true;
      state.knowledge!.name = 'Alex Example';
      await w.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), state);
      await site.evaluate(() => {
        (window as any).writes = 0;
        document.addEventListener('input', () => {
          (window as any).writes++;
        });
      });
      const panel = await site.context().newPage();
      await panel.goto('chrome-extension://' + new URL(w.url()).host + '/index.html');
      const progress = panel.locator('#scan-results .ui-progress');
      await expect(progress).toHaveAttribute('aria-valuenow', '100');
      const id = () =>
        w.evaluate(
          async () =>
            ((await chrome.storage.session.get('applypilotSessionMeta')).applypilotSessionMeta as any)
              .sessionId
        );
      const session = await id();
      await panel.click('#stop-scan-btn');
      await site.locator('#name').evaluate((e) => e.replaceWith(e.cloneNode(false)));
      await site.locator('#name').evaluate((e: HTMLInputElement) => {
        e.value = '';
      });
      await expect(panel.locator('#start-scan-btn')).toBeVisible();
      await expect(site.locator('#name')).toHaveValue('');
      await panel.click('#start-scan-btn');
      await expect(site.locator('#name')).toHaveValue('Alex Example');
      await expect(progress).toHaveAttribute('aria-valuenow', '100');
      expect(await id()).toBe(session);
      await site.evaluate(() => {
        document.forms[0].insertAdjacentHTML(
          'beforeend',
          '<label id="added">Explain your last project<textarea required></textarea></label>'
        );
      });
      await expect(progress).toHaveAttribute('aria-valuenow', '50');
      await site.locator('#added').evaluate((e) => e.remove());
      await panel.click('#rescan-btn');
      await expect(progress).toHaveAttribute('aria-valuenow', '100');
      for (let i = 0; i < 2; i++) {
        await panel.click('#collapse-panel-btn');
        await site.bringToFront();
        await panel.bringToFront();
        await panel.click('#minimized-expand-btn');
        await expect(progress).toHaveAttribute('aria-valuenow', '100');
      }
      expect(await site.evaluate(() => (window as any).writes)).toBe(2);
      await site.reload();
      await expect(site.locator('#name')).toHaveValue('Alex Example');
      expect(await id()).toBe(session);
      await expect
        .poll(() =>
          w.evaluate(
            async () =>
              (
                (await chrome.storage.local.get('applypilotApplicationSessions'))
                  .applypilotApplicationSessions as any[]
              )?.length
          )
        )
        .toBe(1);
    }
  );
});

test('RS-10 UI-12 corrupted provenance blocks startup writes and supports retry', async () => {
  await fixture('<form><label>Full name<input></label></form>', async (site, w) => {
    const state = candidateA();
    state.onboardingStarted = true;
    await w.evaluate(
      async (candidate) =>
        chrome.storage.local.set({
          candidate: { ...candidate, knowledge: { name: 'Untrusted', provenance: { name: null } } }
        }),
      state
    );
    const panel = await site.context().newPage();
    await panel.goto('chrome-extension://' + new URL(w.url()).host + '/index.html');
    await expect(panel.getByRole('alert')).toContainText(/storage|profile/i);
    await expect(site.locator('input')).toHaveValue('');
    await w.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), state);
    await panel.getByRole('button', { name: 'Retry' }).click();
    await expect(panel.locator('#stop-scan-btn')).toBeVisible();
  });
});
test('UI-01,04,13 settings spacing, keyboard controls and expanded minimize handoff', async () => {
  await fixture('<form><label>Full name<input></label></form>', async (site, w) => {
    const state = candidateA();
    state.onboardingStarted = true;
    await w.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), state);
    const panel = await site.context().newPage();
    await panel.addInitScript(() => {
      (window as any).openPanel = 0;
      chrome.sidePanel.open = async () => {
        (window as any).openPanel++;
      };
      window.close = () => {
        (window as any).closedPanel = true;
      };
    });
    await panel.goto('chrome-extension://' + new URL(w.url()).host + '/index.html?view=full&panel=settings');
    await expect(panel.locator('#settings-section')).toBeVisible();
    await panel.locator('#ai-provider').focus();
    await expect(panel.locator('#ai-provider')).toBeFocused();
    await panel.keyboard.press('Tab');
    await expect(panel.locator('#ai-api-key')).toBeFocused();
    expect(await panel.locator('#ai-api-key').evaluate((e) => e.matches(':focus-visible'))).toBe(true);
    await panel.keyboard.press('Tab');
    await expect(panel.locator('#ai-validate')).toBeFocused();
    for (const width of [320, 1280]) {
      await panel.setViewportSize({ width, height: 830 });
      const maxGap = await panel.locator('.setting-group').evaluateAll((cards) => {
        const boxes = cards.map((e) => e.getBoundingClientRect());
        return Math.max(
          ...boxes.map((rect) => {
            const prev = boxes.filter((b) => b.x === rect.x && b.bottom <= rect.top);
            return prev.length ? rect.top - Math.max(...prev.map((b) => b.bottom)) : 0;
          })
        );
      });
      expect.soft(maxGap).toBeLessThanOrEqual(20);
    }
    await panel.click('#collapse-panel-btn');
    await expect(panel.locator('#minimized-bar')).toBeVisible();
    await panel.click('#minimized-expand-btn');
    await expect(panel.locator('#settings-section')).toBeVisible();
  });
});

test('a reused DOM node never receives the previous question’s queued answer', async () => {
  await fixture('<form><label>Full name<input id="reused"></label></form>', async (site, w) => {
    const first = (await scan(w)).questions[0];
    await site.evaluate(() => {
      const input = document.querySelector('input')!;
      input.parentElement!.firstChild!.textContent = 'Email address';
      input.type = 'email';
      input.oninput = () => { input.dataset.observed = input.value; };
    });
    expect.soft((await fill(w,first.controlKey,'Alex Example')).ok).toBe(false);
    await expect.soft(site.locator('#reused')).toHaveValue('',{timeout:300});
    expect.soft(await site.locator('#reused').getAttribute('data-observed')).toBeNull();
    const second = (await scan(w)).questions[0];
    expect(second.controlKey).not.toBe(first.controlKey);
    expect((await fill(w,second.controlKey,'alex@example.test','email')).ok).toBe(true);
    await expect(site.locator('#reused')).toHaveValue('alex@example.test');
  });
});

test('an open shadow dialog replaces a step and selects only its own accessible menu option', async () => {
  await fixture(`<label>Background email<input type=email></label><div id="host"></div>
    <script>const shadow = document.querySelector('#host').attachShadow({mode:'open'});
    shadow.innerHTML = '<dialog open><form><label>Full name<input></label></form></dialog>';</script>`,
    async (site, worker) => {
      const first = await scan(worker);
      expect(first.questions.map((q:any) => q.originalText)).toEqual(['Full name']);
      await site.locator('dialog form').evaluate(form => {
        form.innerHTML = `<div><h3>Country of residence</h3></div>
        <button type="button" aria-label="Country of residence" role="combobox" aria-controls="places">Select</button>
        <ul role="listbox" id="places" hidden><li role="option">Norway</li><li role="option">Chile</li></ul>
        <input type="hidden" id="chosen">`;
        const menu = form.querySelector('ul')!, trigger = form.querySelector('button')!;
        trigger.onclick = () => { menu.hidden = false; };
        menu.onclick = event => {
          const option = event.target as HTMLElement;
          trigger.textContent = option.textContent;
          form.querySelector('input')!.value = option.textContent || '';
          option.setAttribute('aria-selected', 'true');
          menu.hidden = true;
        };
      });
      const second = await scan(worker);
      expect(second.questions).toHaveLength(1);
      const [country] = second.questions;
      expect(country.options).toEqual(['Norway','Chile']);
      expect(country.originalText).toBe('Country of residence');
      const result = await fill(worker, country.controlKey, 'Chile', 'select'); expect(result.ok, result.reason).toBe(true);
      await expect(site.locator('dialog button')).toHaveText('Chile');
      await expect(site.locator('#chosen')).toHaveValue('Chile');
      await expect(site.locator('input[type=email]')).toHaveValue('');
    });
});
