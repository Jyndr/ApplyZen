import { test, expect, type Page, type Worker } from '@playwright/test';
import { launchTestExtension } from './ext-helper';

const jobUrl = 'http://127.0.0.1:18421/';
const job2Url = 'http://127.0.0.1:18422/';

async function withRoute(
  url: string,
  html: string,
  run: (site: Page, worker: Worker, extUrl: string) => Promise<void>,
  diagnostics = false
) {
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true, diagnostics });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const site = await context.newPage();
    const errors: string[] = [];
    site.on('pageerror', (e) => errors.push(e.message));
    await context.route(url + '**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><main>' + html + '</main>'
      })
    );
    await site.goto(url);
    const extUrl = 'chrome-extension://' + new URL(worker.url()).host + '/index.html';
    await run(site, worker, extUrl);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    cleanup();
  }
}

function sampleState() {
  return {
    version: 1,
    onboardingStarted: true,
    updatedAt: '2026-12-20T00:00:00Z',
    documents: [],
    projects: [],
    knowledge: {
      name: 'Samira Example',
      email: 'samira@example.test',
      phone: '+91 9876543210',
      location: {
        country: 'India',
        state: 'Madhya Pradesh',
        city: 'Jabalpur',
        postalCode: '',
        street: ''
      },
      education: [
        {
          institution: 'Central Engineering Institute',
          degree: 'B.Tech',
          specialization: 'Computer Science and Engineering',
          startYear: '2022',
          graduationYear: '2026',
          grade: '8.8'
        }
      ],
      experience: [
        {
          company: 'DataWave',
          role: 'Backend Intern',
          employmentType: 'Internship',
          startDate: '2025-05',
          endDate: '2025-08',
          responsibilities: 'Built Node.js REST API services with PostgreSQL and Redis caching.'
        }
      ],
      projects: [
        {
          name: 'StreamCache',
          description: 'Distributed Redis caching and quorum replication engine.',
          technologies: 'Go, Redis, Kafka, PostgreSQL',
          personalContributions: 'I built the Redis caching layer and Kafka background queue.'
        }
      ],
      skills: ['TypeScript', 'Node.js', 'PostgreSQL', 'Redis', 'Kafka'],
      links: [{ type: 'GitHub', url: 'https://github.com/samira-example' }],
      achievements: [],
      preferences: { workMode: ['Remote'], noticePeriod: 'Immediate' },
      provenance: {
        name: { origin: 'user-provided' },
        email: { origin: 'user-provided' },
        phone: { origin: 'user-provided' },
        location: { origin: 'user-provided' },
        'education.0': { origin: 'user-reviewed' },
        'experience.0': { origin: 'user-reviewed' },
        'projects.0': { origin: 'user-reviewed' },
        skills: { origin: 'user-provided' },
        preferences: { origin: 'user-provided' }
      },
      legacy: {}
    }
  };
}

test('simplified AI settings show honest status, keep auto-AI toggle on by default, disclose provider sharing, and require a key', async () => {
  await withRoute(jobUrl, '<h1>Engineer</h1><form><label>Why hire you?<textarea></textarea></label></form>', async (site, worker, extUrl) => {
    await worker.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), sampleState());
    const panel = await site.context().newPage();
    await panel.goto(extUrl);
    // Missing API key MUST show the honest setup card in the assistant!
    await expect(panel.locator('#ai-setup-required')).toBeVisible({ timeout: 8000 });
    await expect(panel.locator('#ai-setup-required')).toContainText('API key required');
    await panel.locator('#open-ai-setup-btn').click();

    // No redundant optional core-AI toggles remain in Settings; auto-AI toggle defaults ON.
    await expect(panel.locator('#setting-ai')).toHaveCount(0);
    await expect(panel.locator('#setting-page-ai')).toHaveCount(0);
    await expect(panel.locator('#setting-autofill')).toHaveCount(0);
    await expect(panel.locator('#setting-auto-ai')).toBeChecked();

    await expect(panel.locator('#ai-connection-status')).toContainText('Add your own API key');
    await expect(panel.locator('#ai-provider-disclosure')).toContainText('does not include a built-in AI service');
    await expect(panel.locator('#knowledge-index-status')).toContainText('Indexed locally');
    await expect(panel.locator('#advanced-diagnostics-wrap')).toHaveCount(0);
    // Ordinary settings view does not expose internal RAG/embedding/crypto jargon.
    await expect(panel.locator('#ai-configuration')).not.toContainText('embedding');
    await expect(panel.locator('#ai-configuration')).not.toContainText('ranking weights');
    await expect(panel.locator('#settings-section')).not.toContainText('PBKDF2');

    await panel.locator('#ai-provider').selectOption('gemini');
    await expect(panel.locator('#key-link')).toHaveAttribute('href', 'https://aistudio.google.com/apikey');
    await expect(panel.locator('#key-link')).toHaveAttribute('target', '_blank');
    await expect(panel.locator('#ai-provider-disclosure')).toContainText('Google Gemini');
    await expect(panel.locator('#ai-configuration')).toContainText('Provider');
    await expect(panel.locator('#storage-hint')).toContainText('Your API key is saved on this browser. You only need to enter it once.');
    await expect(panel.locator('#secret-field')).toBeHidden();
    await expect(panel.locator('#ai-storage')).toHaveCount(0);
  });
});

test('one profile review preserves evidence and keeps uncertain AI claims pending', async () => {
  await withRoute(jobUrl, '<h1>Engineer</h1><form><label>Why hire you?<textarea></textarea></label></form>', async (site, worker, extUrl) => {
    const state = sampleState();
    state.knowledge!.provenance = {
      ...state.knowledge!.provenance,
      'education.0': { origin: 'resume-extracted', sourceId: 'doc-1', excerpt: 'B.Tech CSE, Central Engineering Institute' },
      'projects.0': { origin: 'ai-generated', sourceId: 'doc-1', uncertain: true, excerpt: 'StreamCache distributed cache' }
    } as any;
    await worker.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), state);
    const panel = await site.context().newPage();
    await panel.goto(extUrl + '?panel=profile');
    await panel.locator('#learn-profile').click();

    const dialog = panel.locator('dialog.import-review');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('#review-title')).toHaveText('Have you reviewed your profile?');
    await expect(dialog.locator('input')).toHaveCount(0);
    await expect(dialog).not.toContainText('StreamCache distributed cache');
    await expect(panel.locator('#profile')).toContainText('Education');
    await expect(panel.locator('#profile')).toContainText('Projects');
    await expect(dialog.getByRole('button', { name: 'Review again' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Yes, learn my profile' }).click();

    await expect(dialog).toBeHidden();
    const saved = await worker.evaluate(
      async () => ((await chrome.storage.local.get('candidate')).candidate as any).knowledge.provenance
    );
    // Uncertain claims survive the entire save and reload.
    expect(saved['education.0'].origin).toBe('user-reviewed');
    expect(saved['projects.0']).toMatchObject({origin:'ai-generated', uncertain:true, excerpt:'StreamCache distributed cache'});

    await panel.locator('#open-profile-btn').click();
    // Detailed source excerpt remains accessible in profile management.
    await panel.locator('[data-section="projects"] > summary').click();
    await expect(panel.locator('[data-section="projects"]')).toContainText('StreamCache');
  });
});

test('AI sends unresolved descriptive and dropdown questions, respects disabled autofill, flags unknown postal code, and detects website rejection', async () => {
  await withRoute(
    jobUrl,
    `<h1>Software Engineer at StackCart</h1>
     <form onsubmit="window.sent=true;return false">
       <label for="pos">Which position are you applying for?</label>
       <select id="pos"><option value="">Choose</option><option>Software Engineer</option><option>Designer</option></select>
       <label for="deg">Highest degree</label>
       <select id="deg"><option value="">Choose</option><option>Bachelor's Degree</option><option>Master's Degree</option><option>PhD</option></select>
       <label for="level">Education level category</label>
       <select id="level"><option value="">Choose</option><option>Undergraduate</option><option>Postgraduate</option></select>
       <label for="mode">Preferred work mode</label>
       <select id="mode"><option value="">Choose</option><option>Work from home</option><option>Hybrid</option></select>
       <label for="postal">Postal code</label>
       <input id="postal" type="text">
       <label for="fit">Why should we hire you?</label>
       <textarea id="fit"></textarea>
       <label for="email">Email</label>
       <input id="email" type="email">
       <button type="submit">Submit application</button>
     </form>`,
    async (site, worker, extUrl) => {
      await worker.evaluate(async (candidate) => {
        await chrome.storage.local.set({
          candidate,
          applypilotSettings: {
            autoFillEnabled: true,
            autoFillAiAnswers: false,
            developerMode: true,
            aiEnabled: true,
            aiFirst: true,
            pageAiConsent: true
          }
        });
        await chrome.storage.session.set({
          applypilotAiSession: {
            provider: 'openai',
            model: 'gpt-test',
            key: 'sk-proj-synthetic1234567890',
            sessionOnly: true,
            revision: 'v-aifirst'
          }
        });
        (globalThis as any).__sentBatch = [];
        globalThis.fetch = async (_input, init) => {
          const payload = JSON.parse(JSON.parse(String(init!.body)).input);
          (globalThis as any).__sentBatch.push(payload);
          const results = payload.questions.map((entry: any) => {
            const q = entry.question;
            const evIds = [
              ...(entry.evidenceIds || []),
              ...(entry.evidence || []).map((e: any) => e.id)
            ];
            if (q.text.includes('position')) {
              return {
                questionId: q.id,
                interpretation: { intent: 'Select position', requiredInformation: ['role'], jobDependent: true, expectedFormat: 'option', constraints: [] },
                proposedAnswer: 'Software Engineer',
                answerType: 'option-mapping',
                supportingEvidenceIds: ['application:context'].filter((id) => evIds.includes(id)).length
                  ? ['application:context']
                  : evIds.slice(0, 1),
                provenance: 'evidence-backed',
                confidence: 'high',
                inferenceExplanation: '',
                unresolvedReason: '',
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: false
              };
            }
            if (q.text.includes('Education level')) {
              return {
                questionId: q.id,
                interpretation: { intent: 'Map degree', requiredInformation: ['education'], jobDependent: false, expectedFormat: 'option', constraints: [] },
                proposedAnswer: 'Undergraduate',
                answerType: 'reasonable-inference',
                supportingEvidenceIds: ['education.0'],
                provenance: 'reasonable-inference',
                confidence: 'medium',
                inferenceExplanation: 'B.Tech is an undergraduate bachelor degree.',
                unresolvedReason: '',
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: false
              };
            }
            if (q.text.includes('work mode')) {
              return {
                questionId: q.id,
                interpretation: { intent: 'Select work mode', requiredInformation: ['preferences'], jobDependent: false, expectedFormat: 'option', constraints: [] },
                proposedAnswer: 'Work from home',
                answerType: 'reasonable-inference',
                supportingEvidenceIds: ['preferences.workMode'],
                provenance: 'reasonable-inference',
                confidence: 'high',
                inferenceExplanation: 'Mapped Remote preference to Work from home.',
                unresolvedReason: '',
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: false
              };
            }
            return {
              questionId: q.id,
              interpretation: { intent: 'Explain fit', requiredInformation: ['projects'], jobDependent: true, expectedFormat: 'paragraph', constraints: [] },
              proposedAnswer: 'I bring backend experience building Node.js and PostgreSQL services alongside Redis caching in StreamCache.',
              answerType: 'contextual-narrative',
              supportingEvidenceIds: ['projects.0', 'experience.0'].filter((id) => evIds.includes(id)).length
                ? ['projects.0', 'experience.0'].filter((id) => evIds.includes(id))
                : evIds.slice(0, 1),
              provenance: 'evidence-backed',
              confidence: 'high',
              inferenceExplanation: '',
              unresolvedReason: '',
              unsupportedClaims: [],
              uncertainClaims: [],
              clarificationRequired: false
            };
          });
          return Response.json({
            status: 'completed',
            output: [{ content: [{ type: 'output_text', text: JSON.stringify({ results }) }] }],
            usage: { input_tokens: 180, output_tokens: 95 }
          });
        };
      }, sampleState());

      const panel = await site.context().newPage();
      await panel.goto(extUrl);

      // Local facts fill before review of the two generated answers.
      const cards = panel.locator('.ai-review-item');
      await expect(cards).toHaveCount(2, { timeout: 9000 });
      await expect(site.locator('#pos')).toHaveValue('Software Engineer');
      await expect(site.locator('#deg')).toHaveValue("Bachelor's Degree");
      await expect(site.locator('#level')).toHaveValue('');
      await expect(site.locator('#mode')).toHaveValue('Work from home');
      await expect(site.locator('#fit')).toHaveValue('');

      // Direct PII email stays local (handled deterministically) and raw email never sent to AI!
      await expect(site.locator('#email')).toHaveValue('samira@example.test');
      const sent = await worker.evaluate(() => (globalThis as any).__sentBatch);
      expect(sent).toHaveLength(1);
      expect(sent[0].questions.map((entry:any) => entry.question.text)).toEqual(['Education level category','Why should we hire you?']);
      expect(JSON.stringify(sent)).not.toContain('samira@example.test');
      expect(JSON.stringify(sent)).not.toContain('9876543210');

      // Check provenance badges & honest unknown postal code explanation
      await expect(panel.locator('#ai-review-section')).toContainText('Reasonable inference');
      await expect(panel.locator('#ai-review-section')).toContainText("B.Tech is an undergraduate bachelor degree");
      await expect(panel.locator('#ai-review-section')).toContainText('Evidence-backed');
      await expect(panel.locator('#scan-results')).toContainText('Jabalpur');
      await expect(site.locator('#postal')).toHaveValue('');

      // Hybrid RAG counts appear in Developer diagnostics with zero leaked secrets
      const diag = panel.locator('#diagnostics-panel');
      await expect(diag).toContainText('Hybrid RAG');
      await expect(diag).not.toContainText('sk-proj-synthetic1234567890');
      await expect(diag).not.toContainText('samira@example.test');

      // With automatic AI disabled, use a suggestion and edit it on the site.
      const fitCard = cards.filter({ hasText: 'Why should we hire you?' });
      const editedFit = 'I built Node.js APIs and a Redis caching layer in StreamCache.';
      await expect(fitCard.locator('textarea, input')).toHaveCount(0);
      await fitCard.getByRole('button', { name: 'Fill on website' }).click();
      await expect(site.locator('#fit')).not.toHaveValue('');
      await site.fill('#fit', editedFit);
      await cards.filter({hasText: 'Education level category'}).getByRole('button', { name: 'Fill on website' }).click();

      await expect(site.locator('#pos')).toHaveValue('Software Engineer');
      await expect(site.locator('#deg')).toHaveValue("Bachelor's Degree");
      await expect(site.locator('#mode')).toHaveValue('Work from home');
      await expect(site.locator('#level')).toHaveValue('Undergraduate');
      await expect(site.locator('#fit')).toHaveValue(editedFit);
      expect(await site.evaluate(() => (window as any).sent)).toBeUndefined();
    },
    true
  );
});

test('confirmed submission saves edited AI learned answer and Hybrid RAG retrieves it on a future application', async () => {
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const extUrl = 'chrome-extension://' + new URL(worker.url()).host + '/index.html';
    const html1 = `<h1>Backend Engineer at Alpha</h1>
      <form id="f1">
        <label for="fault">How do you handle distributed node failures?</label>
        <textarea id="fault"></textarea>
        <button id="submitBtn" type="button">Submit application</button>
      </form>
      <script>
        submitBtn.onclick = () => {
          document.querySelector('main').innerHTML = '<h2>Thank you! Your application has been submitted.</h2>';
        };
      </script>`;
    const html2 = `<h1>Platform Engineer at Beta</h1>
      <form id="f2">
        <label for="recovery">Explain your approach to fault tolerance and recovery</label>
        <textarea id="recovery"></textarea>
      </form>`;

    await context.route(jobUrl + '**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><main>' + html1 + '</main>' })
    );
    await context.route(job2Url + '**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><main>' + html2 + '</main>' })
    );

    await worker.evaluate(async (candidate) => {
      await chrome.storage.local.set({
        candidate,
        applypilotSettings: {
          autoFillEnabled: true,
          autoFillAiAnswers: true,
          developerMode: true,
          aiEnabled: true,
          aiFirst: true,
          pageAiConsent: true
        }
      });
      await chrome.storage.session.set({
        applypilotAiSession: {
          provider: 'openai',
          model: 'gpt-test',
          key: 'sk-proj-synthetic-learn-1234',
          sessionOnly: true,
          revision: 'v-learn'
        }
      });
      (globalThis as any).__learnRequests = [];
      globalThis.fetch = async (_input, init) => {
        const payload = JSON.parse(JSON.parse(String(init!.body)).input);
        (globalThis as any).__learnRequests.push(payload);
        const q = payload.questions[0].question;
        return Response.json({
          status: 'completed',
          output: [{
            content: [{
              type: 'output_text',
              text: JSON.stringify({
                results: [{
                  questionId: q.id,
                  interpretation: { intent: 'Describe fault tolerance', requiredInformation: ['projects'], jobDependent: false, expectedFormat: 'paragraph', constraints: [] },
                  proposedAnswer: 'StreamCache uses quorum replication.',
                  answerType: 'contextual-narrative',
                  supportingEvidenceIds: ['projects.0'],
                  provenance: 'evidence-backed',
                  confidence: 'high',
                  inferenceExplanation: '',
                  unresolvedReason: '',
                  unsupportedClaims: [],
                  uncertainClaims: [],
                  clarificationRequired: false
                }]
              })
            }]
          }],
          usage: { input_tokens: 90, output_tokens: 40 }
        });
      };
    }, sampleState());

    const site = await context.newPage();
    await site.goto(jobUrl);
    const panel = await context.newPage();
    await panel.goto(extUrl);

    await expect(site.locator('#fault')).toHaveValue('StreamCache uses quorum replication.', { timeout: 9000 });
    const edited = 'I use quorum replication and Redis queues in StreamCache to recover from failures.';
    await site.fill('#fault', edited);
    await expect(site.locator('#fault')).toHaveValue(edited);
    await expect(panel.locator('#completed-section')).toContainText('1', { timeout: 5000 });

    // Merely filling MUST NOT trigger learning review!
    await expect(panel.locator('#submitted-card')).toHaveCount(0);

    // Confirm submission via the website button
    await site.click('#submitBtn');
    await expect(panel.locator('#submitted-card')).toBeVisible({ timeout: 8000 });
    await expect(panel.locator('#submitted-card')).toContainText('Edited AI answer');
    await expect(panel.locator('#submitted-card')).toContainText('Original AI draft preserved separately');

    // Change scope to "technical" so the learned answer is reusable across companies
    await panel.locator('#submitted-card select').selectOption('technical');
    await panel.getByRole('button', { name: 'Yes, remember' }).click();
    await expect(panel.locator('#submitted-card')).toHaveCount(0);
    await expect(panel.locator('#start-scan-btn')).toBeVisible();
    await expect(panel.locator('#status')).toContainText('Answers saved successfully.');

    // Open second application at BetaCorp — Hybrid RAG must retrieve the edited learned answer semantically!
    await site.goto(job2Url);
    await panel.goto(extUrl);
    await expect(site.locator('#recovery')).toHaveValue('StreamCache uses quorum replication.', { timeout: 9000 });
    const requests = await worker.evaluate(() => (globalThis as any).__learnRequests);
    expect(requests.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(requests.at(-1))).toContain('approved-answer:');
    expect(JSON.stringify(requests.at(-1))).toContain('quorum replication and Redis queues');
  } finally {
    await context.close();
    cleanup();
  }
});

test('website choice unlocks a fit draft for review and native edits survive reopening', async () => {
  await withRoute(
    jobUrl,
    `<h1>Software Engineering Intern at StackCart</h1>
     <form onsubmit="window.sent=true;return false">
       <label for="pos">Which position are you applying for?</label>
       <select id="pos">
         <option value="">Choose</option>
         <option>Software Developer</option>
         <option>Mobile Application Developer</option>
         <option>Cybersecurity</option>
         <option>IT Support &amp; Operations</option>
         <option>Design &amp; User Experience</option>
         <option>AI Engineer</option>
         <option>Other</option>
       </select>
       <label for="deg">Highest degree</label>
       <select id="deg"><option value="">Choose</option><option>Bachelor's Degree (B.Tech / B.E.)</option><option>Master's Degree</option></select>
       <label for="fit">What makes you a good fit for this role?</label>
       <textarea id="fit"></textarea>
       <label for="postal">Postal code</label>
       <input id="postal" type="text">
       <label><input id="agree" type="checkbox"> I agree to the privacy policy</label>
       <button type="submit">Submit application</button>
     </form>`,
    async (site, worker, extUrl) => {
      await worker.evaluate(async (candidate) => {
        await chrome.storage.local.set({
          candidate,
          applypilotSettings: {
            autoFillEnabled: true,
            autoFillAiAnswers: false,
            developerMode: true,
            aiEnabled: true,
            aiFirst: true,
            pageAiConsent: true
          }
        });
        await chrome.storage.session.set({
          applypilotAiSession: {
            provider: 'openai',
            model: 'gpt-test',
            key: 'sk-proj-synthetic-fillfirst-1234',
            sessionOnly: true,
            revision: 'v-ff'
          }
        });
        (globalThis as any).__sentQuestions = [];
        globalThis.fetch = async (_input, init) => {
          const payload = JSON.parse(JSON.parse(String(init!.body)).input);
          (globalThis as any).__sentQuestions.push(payload.questions.map((entry: any) => entry.question.text));
          const results = payload.questions.map((entry: any) => {
            const q = entry.question;
            const evIds = [...(entry.evidenceIds || []), ...(entry.evidence || []).map((e: any) => e.id)];
            if (q.text.includes('position')) {
              return {
                questionId: q.id,
                interpretation: { intent: 'Select role', requiredInformation: ['role'], jobDependent: true, expectedFormat: 'option', constraints: [] },
                // Intentionally emit "Software Engineer" to test semantic option mapping to "Software Developer"!
                proposedAnswer: 'Software Engineer',
                answerType: 'option-mapping',
                supportingEvidenceIds: ['application:context'].filter((id) => evIds.includes(id)).length ? ['application:context'] : evIds.slice(0, 1),
                provenance: 'reasonable-inference',
                confidence: 'medium',
                inferenceExplanation: 'Closest option for Software Engineering Intern.',
                unresolvedReason: '',
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: false
              };
            }
            if (q.text.includes('degree')) {
              return {
                questionId: q.id,
                interpretation: { intent: 'Map degree', requiredInformation: ['education'], jobDependent: false, expectedFormat: 'option', constraints: [] },
                proposedAnswer: "Bachelor's Degree",
                answerType: 'reasonable-inference',
                supportingEvidenceIds: ['education.0'],
                provenance: 'reasonable-inference',
                confidence: 'medium',
                inferenceExplanation: 'B.Tech is an undergraduate bachelor degree.',
                unresolvedReason: '',
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: false
              };
            }
            return {
              questionId: q.id,
              interpretation: { intent: 'Explain fit', requiredInformation: ['projects'], jobDependent: true, expectedFormat: 'paragraph', constraints: [] },
              proposedAnswer: 'I built the Redis caching layer and Kafka background queue. StreamCache uses PostgreSQL.',
              answerType: 'contextual-narrative',
              supportingEvidenceIds: ['projects.0'].filter((id) => evIds.includes(id)).length ? ['projects.0'] : evIds.slice(0, 1),
              provenance: 'evidence-backed',
              confidence: 'high',
              inferenceExplanation: '',
              unresolvedReason: '',
              unsupportedClaims: [],
              uncertainClaims: [],
              clarificationRequired: false
            };
          });
          return Response.json({
            status: 'completed',
            output: [{ content: [{ type: 'output_text', text: JSON.stringify({ results }) }] }],
            usage: { input_tokens: 140, output_tokens: 75 }
          });
        };
      }, sampleState());

      const panel = await site.context().newPage();
      await panel.goto(extUrl);

      // Only the candidate can choose between positions when the heading is ambiguous.
      await expect(panel.getByRole('button', { name: 'Which position are you applying for?' })).toBeVisible();
      await expect(site.locator('#pos')).toHaveValue('');
      await expect(site.locator('#fit')).toHaveValue('');
      await panel.getByRole('button', { name: 'Which position are you applying for?' }).click();
      await expect(site.locator('#pos')).toBeFocused();
      await site.locator('#pos').selectOption('Software Developer');
      const fitDraft = panel.locator('.ai-review-item').filter({ hasText: 'good fit' });
      await expect(fitDraft).toBeVisible({ timeout: 9000 });
      await expect(site.locator('#fit')).toHaveValue('');
      const batches = () => worker.evaluate(() => (globalThis as any).__sentQuestions as string[][]);
      const before = (await batches()).length;
      await fitDraft.getByRole('button', { name: 'Reject' }).click();
      await expect(fitDraft).toHaveCount(0);
      await site.locator('#pos').selectOption('AI Engineer');
      await expect(fitDraft).toBeVisible({ timeout: 9000 });
      expect((await batches()).slice(before)).toEqual([['What makes you a good fit for this role?']]);
      await expect(site.locator('#fit')).toHaveValue('');
      await fitDraft.getByRole('button', { name: 'Fill on website' }).click();
      await expect(fitDraft).toHaveCount(0);
      await panel.getByRole('button', { name: 'Fill on website' }).click();
      await expect(site.locator('#fit')).toHaveValue(/StreamCache/);
      await expect(site.locator('#deg')).toHaveValue("Bachelor's Degree (B.Tech / B.E.)");
      await expect(site.locator('#postal')).toHaveValue('');
      await expect(site.locator('#agree')).not.toBeChecked();
      const updated = 'I built StreamCache in Go, Redis, and Kafka.';
      await site.locator('#fit').fill(updated);
      await panel.reload();
      await expect(panel.locator('#completed-section')).toContainText(updated);
      await expect(panel.locator('#completed-section textarea')).toHaveCount(0);
      await site.locator('#fit').fill('');
      await expect(panel.locator('#completed-section')).not.toContainText(updated);
      // Never auto-submits!
      expect(await site.evaluate(() => (window as any).sent)).toBeUndefined();
    }
  );
});

test('auto-fill AI answers writes verified grounded and general answers by default, supports undo & regenerate, and does not auto-learn', async () => {
  await withRoute(
    jobUrl,
    `<h1>Backend Systems Engineer at StackCart</h1>
     <form onsubmit="window.sent=true;return false">
       <label for="fit">Why should we hire you?</label>
       <textarea id="fit"></textarea>
       <label for="kafka">What is Kafka used for?</label>
       <textarea id="kafka"></textarea>
       <label for="paper">Share one research paper on LLMs with a link and reason.</label>
       <textarea id="paper"></textarea>
       <label>Why do you want to join this company?<textarea id="motivation"></textarea></label>
       <fieldset><legend>Which database did you use in the StreamCache project?</legend>
         <label><input id="db" type="radio" name="db" value="pg">PostgreSQL</label>
         <label><input type="radio" name="db" value="other">MongoDB</label>
       </fieldset>
       <label>How does Kafka work?<textarea id="rejected" oninput="this.dataset.attempted='true';setTimeout(()=>this.value='',25)"></textarea></label>
       <label for="legal">I certify these statements are true and authorize a background check.</label>
       <textarea id="legal"></textarea>
       <button type="submit">Submit application</button>
     </form>`,
    async (site, worker, extUrl) => {
      await worker.evaluate(async (candidate) => {
        await chrome.storage.local.set({
          candidate,
          applypilotSettings: {
            autoFillEnabled: true,
            aiEnabled: true,
            aiFirst: true,
            pageAiConsent: true
          }
        });
        await chrome.storage.session.set({
          applypilotAiSession: {
            provider: 'openai',
            model: 'gpt-test',
            key: 'sk-proj-synthetic-autofill-1234',
            sessionOnly: true,
            revision: 'v-auto'
          }
        });
        (globalThis as any).__autoCount = 0;
        globalThis.fetch = async (_input, init) => {
          const payload = JSON.parse(JSON.parse(String(init!.body)).input);
          const count = ++(globalThis as any).__autoCount;
          const results = payload.questions.map((entry: any) => {
            const q = entry.question;
            if (q.text.includes('Kafka')) {
              return {
                questionId: q.id,
                interpretation: { intent: 'Explain Kafka', requiredInformation: ['general'], jobDependent: false, expectedFormat: 'paragraph', constraints: [] },
                proposedAnswer: 'Kafka stores and distributes event streams to consumers.',
                answerType: 'general-knowledge',
                supportingEvidenceIds: [],
                provenance: 'general-knowledge',
                confidence: 'high',
                inferenceExplanation: '',
                unresolvedReason: '',
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: false
              };
            }
            if (q.text.includes('Which database')) {
              return {
                questionId: q.id,
                interpretation: { intent: 'Project database', requiredInformation: ['projects'], jobDependent: false, expectedFormat: 'option', constraints: [] },
                proposedAnswer: 'PostgreSQL',
                answerType: 'option-mapping',
                supportingEvidenceIds: ['projects.0'],
                provenance: 'evidence-backed',
                confidence: 'high',
                inferenceExplanation: '',
                unresolvedReason: '',
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: false
              };
            }
            if (q.text.includes('paper')) {
              return {
                questionId: q.id,
                interpretation: { intent: 'Recommend paper', requiredInformation: ['reference'], jobDependent: false, expectedFormat: 'paragraph', constraints: [] },
                proposedAnswer: 'Attention Is All You Need explains self-attention in Transformers. https://arxiv.org/abs/1706.03762',
                answerType: 'general-knowledge',
                supportingEvidenceIds: [],
                provenance: 'general-knowledge',
                confidence: 'high',
                inferenceExplanation: '',
                unresolvedReason: '',
                unsupportedClaims: [],
                uncertainClaims: [],
                clarificationRequired: false
              };
            }
            return {
              questionId: q.id,
              interpretation: { intent: 'Explain fit', requiredInformation: ['projects'], jobDependent: true, expectedFormat: 'paragraph', constraints: [] },
              proposedAnswer:
                count > 1
                  ? 'My StreamCache project combines Redis caching and Kafka queues for backend workloads.'
                  : q.text.includes('join')
                    ? 'I would bring my StreamCache experience with Redis caching to the backend engineering role.'
                    : 'I built the Redis caching layer and Kafka background queue. StreamCache uses PostgreSQL.',
              answerType: 'contextual-narrative',
              supportingEvidenceIds: ['projects.0'],
              provenance: 'evidence-backed',
              confidence: 'high',
              inferenceExplanation: '',
              unresolvedReason: '',
              unsupportedClaims: [],
              uncertainClaims: [],
              clarificationRequired: false
            };
          });
          return Response.json({
            status: 'completed',
            output: [{ content: [{ type: 'output_text', text: JSON.stringify({ results }) }] }],
            usage: { input_tokens: 150, output_tokens: 80 }
          });
        };
      }, sampleState());

      const panel = await site.context().newPage();
      await panel.goto(extUrl);

      // Evidence-backed fit answer and general technical answer auto-fill directly.
      await expect(site.locator('#fit')).toHaveValue(/StreamCache/, { timeout: 9000 });
      await expect(site.locator('#kafka')).toHaveValue(/event streams/);
      // The verified paper reference fills while legal certification stays empty.
      await expect(site.locator('#paper')).toHaveValue(/1706.03762/);
      await expect(site.locator('#legal')).toHaveValue('');
      await expect(panel.locator('.ai-review-item')).toHaveCount(0);

      const completed = panel.locator('#completed-section');
      await expect(site.locator('#motivation')).toHaveValue(/StreamCache.*backend engineering role/);
      await expect(site.locator('#db')).toBeChecked();
      await expect(site.locator('#rejected')).toHaveAttribute('data-attempted', 'true');
      await expect(site.locator('#rejected')).toHaveValue('');
      await expect(completed).not.toContainText('How does Kafka work?');
      await expect(completed).toContainText('Completed fields (5)');
      await expect(completed).toContainText('Generated and filled by AI');

      await site.locator('#kafka').fill('Kafka distributes event streams to consumers.');
      await expect(completed).toContainText('Edited on website');
      await panel.locator('#rescan-btn').click();
      await expect(completed).toContainText('Kafka distributes event streams to consumers.');
      await expect(site.locator('#kafka')).toHaveValue('Kafka distributes event streams to consumers.');
      expect(await worker.evaluate(() => (globalThis as any).__autoCount)).toBe(1);

      // Expand the fit completed row to inspect collapsed evidence, undo & regenerate.
      const fitRow = completed.locator('.ui-done-row').filter({ hasText: 'Why should we hire you?' });
      await fitRow.locator('> summary').click();
      await expect(fitRow).toContainText('Supporting evidence');
      await fitRow.getByRole('button', {name:'View or edit on website'}).click();
      await expect(site.locator('#fit')).toBeFocused();
      await fitRow.getByRole('button', { name: 'Regenerate' }).click();
      await expect(site.locator('#fit')).toHaveValue(/combines Redis caching/, { timeout: 9000 });

      // Undo removes the generated answer cleanly.
      const fitRowAfter = completed.locator('.ui-done-row').filter({ hasText: 'Why should we hire you?' });
      await fitRowAfter.locator('> summary').click();
      await fitRowAfter.getByRole('button', { name: 'Undo autofill' }).click();
      await expect(site.locator('#fit')).toHaveValue('');

      // Merely auto-filling MUST NOT persist AI answers as verified candidate memory.
      const learned = await worker.evaluate(async () => (await chrome.storage.local.get('approvedAnswers')).approvedAnswers);
      expect(learned || {}).toEqual({});
      expect(await site.evaluate(() => (window as any).sent)).toBeUndefined();
    }
  );
});

test('page rules prohibiting AI prevent automatic AI requests and generation', async () => {
  await withRoute(
    jobUrl,
    `<h1>Engineer</h1><p>Do not use AI-generated answers on this application.</p>
     <form><label for="fit">Why should we hire you?</label><textarea id="fit"></textarea></form>`,
    async (site, worker, extUrl) => {
      await worker.evaluate(async (candidate) => {
        await chrome.storage.local.set({
          candidate,
          applypilotSettings: { autoFillEnabled: true, aiEnabled: true, aiFirst: true, pageAiConsent: true }
        });
        await chrome.storage.session.set({
          applypilotAiSession: {
            provider: 'openai',
            model: 'gpt-test',
            key: 'sk-proj-synthetic-noai-1234',
            sessionOnly: true,
            revision: 'v-noai'
          }
        });
        (globalThis as any).__noAiCalls = 0;
        globalThis.fetch = async () => {
          (globalThis as any).__noAiCalls++;
          throw Error('Must not call AI when prohibited by page');
        };
      }, sampleState());
      const panel = await site.context().newPage();
      await panel.goto(extUrl);
      await expect(panel.locator('#ai-page-status')).toContainText('No eligible answerable questions', { timeout: 6000 });
      await panel.waitForTimeout(600);
      expect(await worker.evaluate(() => (globalThis as any).__noAiCalls)).toBe(0);
      await expect(site.locator('#fit')).toHaveValue('');
    }
  );
});

test('one long modal prompt survives wrappers, retries only the incomplete draft and verifies the editable answer', async () => {
  const context = 'Delivery can be delayed during a traffic spike. '.repeat(94).trim();
  const answer = 'I would design a queue for the API because workers can drain a backlog safely. I would test recovery by interrupting workers. The trade-off is higher latency during bursts.';
  await withRoute(jobUrl, `<h1>Messaging Engineer</h1><dialog open><form onsubmit="window.sent=true;return false">
    <section><h3>How would you design a resilient delivery API?</h3><p>${context}</p>
    <ul><li>Explain testing.</li><li>Discuss trade-offs.</li></ul>
    <div><div><textarea id="design" aria-label="Your answer" aria-describedby="limit"></textarea></div></div>
    <small id="limit">Maximum 90 words</small></section>
    <label>Email<input id="email" type="email"></label>
    <label>Other notes<textarea id="notes">Keep my own answer</textarea></label>
    <button type="submit">Submit application</button></form></dialog>`, async (site, worker, extUrl) => {
    await worker.evaluate(async ({candidate, answer}) => {
      await chrome.storage.local.set({candidate,applypilotSettings:{
        autoFillEnabled:true,aiEnabled:true,aiFirst:true,pageAiConsent:true
      }});
      await chrome.storage.session.set({applypilotAiSession:{
        provider:'openai',model:'gpt-test',key:'synthetic-only',sessionOnly:true,revision:'v-long'
      }});
      const calls: any[] = (globalThis as any).__long = [];
      globalThis.fetch = async (_input, init) => {
        const payload = JSON.parse(JSON.parse(String(init!.body)).input);
        calls.push(payload.questions);
        const results = payload.questions.map(({question:q}:any) => ({
          questionId:q.id, interpretation:{intent:'Design',requiredInformation:['testing','trade-offs'],
            jobDependent:false,expectedFormat:'paragraph',constraints:[]},
          proposedAnswer:calls.length === 1 ? 'I would use a queue because it can absorb sudden traffic spikes without blocking the API.' : answer,
          supportingEvidenceIds:[],answerType:'general-knowledge',provenance:'general-knowledge',confidence:'high',
          inferenceExplanation:'', unresolvedReason:'', unsupportedClaims:[],uncertainClaims:[],clarificationRequired:false
        }));
        return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}],
          usage:{input_tokens:100,output_tokens:40}});
      };
    }, {candidate:sampleState(), answer});
    const panel = await site.context().newPage();
    await panel.goto(extUrl);
    await expect(site.locator('#design')).toHaveValue(answer, {timeout:9000});
    await expect(site.locator('#email')).toHaveValue('samira@example.test');
    await expect(site.locator('#notes')).toHaveValue('Keep my own answer');
    await expect(panel.getByText(/Review AI drafts on the website/)).toBeVisible();
    await site.locator('#design').fill('My own revised design.');
    await panel.locator('#rescan-btn').click();
    await expect(panel.locator('#completed-section')).toContainText('My own revised design.');
    await expect(site.locator('#design')).toHaveValue('My own revised design.');
    const calls = await worker.evaluate(() => (globalThis as any).__long);
    expect(calls.map((c:any[])=>c.length)).toEqual([1,1]);
    for (const [{question}] of calls) {
      expect(question.text).toContain(context);
      expect(question.text).toContain('• Explain testing. • Discuss trade-offs.');
      expect(question.description).toContain('Maximum 90 words');
      expect(question.limits.wordLimit).toBe(90);
    }
    expect(JSON.stringify(calls)).not.toContain('samira@example.test');
    expect(await site.evaluate(() => (window as any).sent)).toBeFalsy();
  });
});
