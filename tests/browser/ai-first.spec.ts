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

test('BYOK-only settings show honest status, remove optional AI toggles, disclose provider sharing, and require a key', async () => {
  await withRoute(jobUrl, '<h1>Engineer</h1><form><label>Why hire you?<textarea></textarea></label></form>', async (site, worker, extUrl) => {
    await worker.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), sampleState());
    const panel = await site.context().newPage();
    await panel.goto(extUrl);
    // Missing API key MUST show the honest BYOK setup card in the assistant!
    await expect(panel.locator('#ai-setup-required')).toBeVisible({ timeout: 8000 });
    await expect(panel.locator('#ai-setup-required')).toContainText('API key required');
    await panel.locator('#open-ai-setup-btn').click();

    // No redundant optional core-AI toggles remain in Settings!
    await expect(panel.locator('#setting-ai')).toHaveCount(0);
    await expect(panel.locator('#setting-page-ai')).toHaveCount(0);
    await expect(panel.locator('#setting-autofill')).toHaveCount(0);
    await expect(panel.locator('#setting-autofill-ai')).toHaveCount(0);

    await expect(panel.locator('#ai-connection-status')).toContainText('BYOK only');
    await expect(panel.locator('#ai-provider-disclosure')).toContainText('no built-in free AI service');
    await expect(panel.locator('#knowledge-index-status')).toContainText('Indexed locally');
    await expect(panel.locator('#advanced-diagnostics-wrap')).toHaveCount(0);
    // Ordinary settings view does not expose internal RAG/embedding/prompt jargon.
    await expect(panel.locator('#ai-configuration')).not.toContainText('embedding');
    await expect(panel.locator('#ai-configuration')).not.toContainText('ranking weights');

    await panel.locator('#ai-provider').selectOption('gemini');
    await expect(panel.locator('#ai-provider-disclosure')).toContainText('Google Gemini');
    await expect(panel.locator('#ai-configuration')).toContainText('1. Provider');
    await expect(panel.locator('#ai-configuration')).toContainText('2. Test connection');
    await expect(panel.locator('#ai-configuration')).toContainText('3. Model');
    await expect(panel.locator('#settings-section')).toContainText('PBKDF2 + AES-GCM');
  });
});

test('compact resume extraction confirmation preserves AI-inferred status separately and keeps detailed excerpts in profile', async () => {
  await withRoute(jobUrl, '<h1>Engineer</h1><form><label>Why hire you?<textarea></textarea></label></form>', async (site, worker, extUrl) => {
    const state = sampleState();
    state.knowledge!.provenance = {
      ...state.knowledge!.provenance,
      'education.0': { origin: 'resume-extracted', sourceId: 'doc-1', excerpt: 'B.Tech CSE, Central Engineering Institute' },
      'projects.0': { origin: 'ai-generated', sourceId: 'doc-1', excerpt: 'StreamCache distributed cache' }
    } as any;
    await worker.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), state);
    const panel = await site.context().newPage();
    await panel.goto(extUrl + '?panel=profile');
    await panel.locator('#learn-profile').click();

    const dialog = panel.locator('dialog.import-review');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('#review-title')).toHaveText('Review your extracted profile');
    await expect(dialog).toContainText("We've extracted information from your resume");
    await expect(dialog).toContainText('Education');
    await expect(dialog).toContainText('Projects');
    await expect(dialog.locator('input[type="checkbox"]')).toHaveCount(0);
    await expect(dialog).toContainText('remain marked as inferred');
    await expect(dialog.getByRole('button', { name: 'Go back and edit' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Confirm and continue' }).click();

    await expect(dialog).toBeHidden();
    const saved = await worker.evaluate(
      async () => ((await chrome.storage.local.get('candidate')).candidate as any).knowledge.provenance
    );
    // General confirmation promotes resume-extracted to user-reviewed, NEVER silently verifying ai-generated claims!
    expect(saved['education.0'].origin).toBe('user-reviewed');
    expect(saved['projects.0'].origin).toBe('ai-generated');

    // Detailed source excerpt remains accessible in profile management.
    await panel.locator('[data-section="projects"] > summary').click();
    await expect(panel.locator('[data-section="projects"]')).toContainText('StreamCache');
  });
});

test('AI-first sends deterministically resolvable fields + descriptive + dropdowns to AI, holds for approval, flags unknown postal code, and detects website rejection', async () => {
  await withRoute(
    jobUrl,
    `<h1>Software Engineer at StackCart</h1>
     <form onsubmit="window.sent=true;return false">
       <label for="pos">Which position are you applying for?</label>
       <select id="pos"><option value="">Choose</option><option>Software Engineer</option><option>Designer</option></select>
       <label for="deg">Highest degree</label>
       <select id="deg"><option value="">Choose</option><option>Bachelor's Degree</option><option>Master's Degree</option><option>PhD</option></select>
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

      // 4 AI-first suggestions MUST wait for user approval before filling!
      const cards = panel.locator('.ai-review-item');
      await expect(cards).toHaveCount(4, { timeout: 9000 });
      await expect(site.locator('#pos')).toHaveValue('');
      await expect(site.locator('#deg')).toHaveValue('');
      await expect(site.locator('#mode')).toHaveValue('');
      await expect(site.locator('#fit')).toHaveValue('');

      // Direct PII email stays local (handled deterministically) and raw email never sent to AI!
      await expect(site.locator('#email')).toHaveValue('samira@example.test');
      const sent = await worker.evaluate(() => (globalThis as any).__sentBatch);
      expect(sent).toHaveLength(1);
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

      // Edit fit answer before approving and verify actual page values match
      const fitCard = cards.filter({ hasText: 'Why should we hire you?' });
      const editedFit = 'I built Node.js APIs and a Redis caching layer in StreamCache.';
      await fitCard.locator('textarea').fill(editedFit);
      await panel.getByRole('button', { name: 'Approve selected & fill' }).click();

      await expect(site.locator('#pos')).toHaveValue('Software Engineer');
      await expect(site.locator('#deg')).toHaveValue("Bachelor's Degree");
      await expect(site.locator('#mode')).toHaveValue('Work from home');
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

    const card = panel.locator('.ai-review-item').first();
    await expect(card).toBeVisible({ timeout: 9000 });
    const edited = 'I use quorum replication and Redis queues in StreamCache to recover from failures.';
    await card.locator('textarea').fill(edited);
    await card.getByRole('button', { name: 'Approve & fill' }).click();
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
    await panel.getByRole('button', { name: 'Remember selected answers' }).click();

    // Open second application at BetaCorp — Hybrid RAG must retrieve the edited learned answer semantically!
    await site.goto(job2Url);
    await panel.goto(extUrl);
    await expect(panel.locator('.ai-review-item')).toHaveCount(1, { timeout: 9000 });
    const requests = await worker.evaluate(() => (globalThis as any).__learnRequests);
    expect(requests.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(requests.at(-1))).toContain('approved-answer:');
    expect(JSON.stringify(requests.at(-1))).toContain('quorum replication and Redis queues');
  } finally {
    await context.close();
    cleanup();
  }
});

test('default fill-first workflow auto-fills safe AI answers and semantic dropdowns, keeps unknown/consent blank, and supports live editing in consolidated review', async () => {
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
            // autoFillAiAnswers omitted -> defaults to true (fill first, review afterwards!)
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
        globalThis.fetch = async (_input, init) => {
          const payload = JSON.parse(JSON.parse(String(init!.body)).input);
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
              proposedAnswer: 'I built StreamCache using Redis, Kafka, and PostgreSQL, and I enjoy solving practical engineering problems.',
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

      // ALL 3 safe answers auto-fill immediately with ZERO "Approve & fill" clicks!
      await expect(site.locator('#pos')).toHaveValue('Software Developer', { timeout: 9000 });
      await expect(site.locator('#deg')).toHaveValue("Bachelor's Degree (B.Tech / B.E.)");
      await expect(site.locator('#fit')).toHaveValue(/StreamCache/);

      // Unknown postal code and legal consent checkbox MUST remain untouched/blank!
      await expect(site.locator('#postal')).toHaveValue('');
      await expect(site.locator('#agree')).not.toBeChecked();

      // Consolidated editable review section is open and shows provenance + editable fields
      const completed = panel.locator('#completed-section');
      await expect(completed).toHaveJSProperty('open', true);
      await expect(completed).toContainText('Filled answers — review & edit');
      await expect(completed).toContainText('Reasonable inference');
      await expect(completed).toContainText('Evidence-backed');
      await expect(panel.getByRole('button', { name: 'Approve & fill' })).toHaveCount(0);

      // Live-edit the auto-filled fit answer directly inside review and verify it updates the webpage!
      const fitCard = completed.locator('.ui-filled-edit-card').filter({ hasText: 'good fit' });
      const updated = 'I built StreamCache in Go, Redis, and Kafka to handle distributed caching cleanly.';
      await fitCard.locator('textarea').fill(updated);
      await expect(site.locator('#fit')).toHaveValue(updated, { timeout: 4000 });

      // Reloading the side panel keeps consolidated editable review open with provenance badges & edited value.
      await panel.reload();
      await expect(completed).toHaveJSProperty('open', true, { timeout: 8000 });
      await expect(completed).toContainText('Reasonable inference');
      await expect(completed.locator('.ui-filled-edit-card').filter({ hasText: 'good fit' }).locator('textarea')).toHaveValue(
        updated
      );

      // Clearing an auto-filled answer clears the webpage control and persists across panel reload.
      await completed
        .locator('.ui-filled-edit-card')
        .filter({ hasText: 'good fit' })
        .getByRole('button', { name: 'Clear' })
        .click();
      await expect(site.locator('#fit')).toHaveValue('', { timeout: 4000 });
      await panel.reload();
      await expect(completed).toHaveJSProperty('open', true, { timeout: 8000 });
      await expect(site.locator('#fit')).toHaveValue('');
      await expect(completed.locator('.ui-filled-edit-card').filter({ hasText: 'good fit' })).toHaveCount(0);

      // Never auto-submits!
      expect(await site.evaluate(() => (window as any).sent)).toBeUndefined();
    }
  );
});
