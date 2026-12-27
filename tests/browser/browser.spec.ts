import { type FixtureStorage, launchTestExtension, seedResumeProvider } from './ext-helper';
import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import http from 'node:http';

test.describe('extension', () => {
  test('installed extension: review, persistence, duplicate detection, malformed import, deletion', async () => {
    const extension = path.resolve('dist');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    try {
      let worker = context.serviceWorkers()[0];
      if (!worker) worker = await context.waitForEvent('serviceworker');
      await seedResumeProvider(worker);
      const id = new URL(worker.url()).host;
      const page = await context.newPage();
      await page.goto(`chrome-extension://${id}/index.html`);
      await page.getByText('Continue without resume', { exact: true }).click();
      await page.locator('[name=name]').fill('Test Candidate');
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await page.reload();
      await page.locator('#open-profile-btn').click();
      await expect(page.locator('[name=name]')).toHaveValue('Test Candidate');
      const file = {
        name: 'resume.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'Candidate email: test@example.com\nVerified education and project information. '.repeat(3)
        )
      };
      await page.locator('#upload-step').evaluate((el: HTMLElement) => el.click());
      await page.getByLabel('Import document').setInputFiles(file);
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await expect(page.locator('[name=email]')).toHaveValue('test@example.com');
      await page.locator('#upload-step').evaluate((el: HTMLElement) => el.click());
      await page.getByLabel('Import document').setInputFiles(file);
      await expect(page.getByRole('status')).toContainText('Duplicate');
      await page.locator('#knowledge-step').evaluate((el: HTMLElement) => el.click());
      await page.getByLabel('Project report JSON').fill('{}');
      await page.getByText('Validate and approve project', { exact: true }).click();
      await expect(page.getByRole('status')).toContainText('Invalid');
      await page.locator('#nav-settings').click();
      await page.getByText('Data & privacy', { exact: true }).click();
      page.on('dialog', (d) => d.accept());
      await page.getByText('Delete all data', { exact: true }).click();
      await expect(page.locator('#status')).toContainText('All local candidate data deleted');
      await expect(page.locator('#settings-section')).toBeVisible();
      await page.reload();
      await expect(page.locator('#settings-section')).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('structured review includes closed sections and requires explicit confirmation', async () => {
    const { context, cleanup } = await launchTestExtension();
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedResumeProvider(worker);
      const page = await context.newPage();
      await page.setViewportSize({ width: 380, height: 780 });
      await page.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
      await page
        .getByLabel('Import document')
        .setInputFiles({
          name: 'candidate.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from(
            'Alex Example\nalex@example.test\nSKILLS\nReact.js, Python\nPROJECTS\nCloud storage | Python\nBuilt a storage service\nhttps://github.com/example/storage'
          )
        });
      await expect(page.locator('#learn-profile')).toBeVisible();
      await expect(page.locator('.extraction-debug')).toBeHidden();
      await page.screenshot({ path: '/tmp/applyzen-import.png', fullPage: true });
      await page.locator('#learn-profile').click();
      const review = page.getByRole('dialog');
      await expect(review).toContainText('Have you reviewed your profile?');
      await expect(review).toContainText('ApplyZen will use this information to personalize future applications. You can edit it anytime.');
      await expect(review.locator('input, .fact-row')).toHaveCount(0);
      await expect(review).not.toContainText('Cloud storage');
      await expect(page.locator('#profile')).toContainText('Cloud storage');
      for (const section of ['skills','projects','links']) await expect(page.locator('[data-section="' + section + '"]')).toHaveCount(1);
      expect(
        await worker.evaluate(async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate)
      ).toMatchObject({ documents: [expect.objectContaining({ pendingReview: true })], knowledge: { name: '' } });
      await review.getByRole('button', { name: 'Review again' }).click();
      await page.getByLabel('Full name', { exact: true }).fill('Alex Lee');
      await page.locator('#learn-profile').click();
      await expect(review).toContainText('Have you reviewed your profile?');
      await review.getByRole('button', { name: 'Yes, learn my profile' }).click();
      await expect(page.locator('#status')).toContainText('saved locally');
      const profile = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.knowledge
      );
      expect(profile.name).toBe('Alex Lee');
      expect(profile.provenance.email.origin).toBe('user-reviewed');
      expect(profile.provenance['projects.0'].origin).toBe('user-reviewed');
      expect(profile.provenance['projects.0'].sourceId).toBeTruthy();
    } finally {
      await context.close();
      cleanup();
    }
  });

  test('PDF and DOCX extraction, links, scanned and corrupt inputs', async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const { Document, Packer, Paragraph, TextRun, ExternalHyperlink } = await import('docx');
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    pdf.addPage().drawText('Candidate test@example.com https://example.com Portfolio', { font, size: 12 });
    const scanned = await PDFDocument.create();
    scanned.addPage();
    const docx = await Packer.toBuffer(
      new Document({
        sections: [
          {
            children: [
              new Paragraph({
                children: [
                  new TextRun('Candidate education and experience '),
                  new ExternalHyperlink({
                    link: 'https://example.com/project',
                    children: [new TextRun('Project')]
                  })
                ]
              })
            ]
          }
        ]
      })
    );
    const extension = path.resolve('dist');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    try {
      let worker = context.serviceWorkers()[0];
      if (!worker) worker = await context.waitForEvent('serviceworker');
      await seedResumeProvider(worker);
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      for (const [name, buffer, expected, link] of [
        ['resume.pdf', Buffer.from(await pdf.save()), 'test@example.com', 'https://example.com/'],
        ['resume.docx', docx, 'Candidate education', 'https://example.com/project']
      ] as const) {
        await page.locator('#upload-step').evaluate((el: HTMLElement) => el.click());
        await page
          .getByLabel('Import document')
          .setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
        await expect(page.locator('#extracted')).toHaveCount(0);
        await page.locator('#save-profile-btn').click();
        await expect(page.getByRole('status')).toContainText('saved locally');
        const saved = await worker.evaluate(async (filename) => {
          const { candidate } = await chrome.storage.local.get<FixtureStorage>('candidate');
          return candidate.documents.find(document => document.name === filename);
        }, name);
        expect(saved?.normalizedText).toContain(expected);
        expect(saved?.links).toContain(link);
      }
      await page.locator('#upload-step').evaluate((el: HTMLElement) => el.click());
      await page
        .getByLabel('Import document')
        .setInputFiles({
          name: 'scan.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from(await scanned.save())
        });
      await expect(page.locator('#review')).toContainText('OCR');
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await page.locator('#upload-step').evaluate((el: HTMLElement) => el.click());
      await page
        .getByLabel('Import document')
        .setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('broken') });
      await expect(page.getByRole('status')).toContainText('Import failed');
    } finally {
      await context.close();
    }
  });

  test('structured onboarding, local geography, chips, preferences and restart persistence', async () => {
    const extension = path.resolve('dist');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    try {
      let worker = context.serviceWorkers()[0];
      if (!worker) worker = await context.waitForEvent('serviceworker');
      await seedResumeProvider(worker);
      const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
      let page = await context.newPage();
      await page.goto(url);
      await page.getByText('Continue without resume', { exact: true }).click();
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await page.locator('#open-profile-btn').click();
      await page.locator('[data-section="skills"]').locator('> summary').click();
      await page.getByLabel('Search Skills', { exact: true }).fill('Rea');
      await page.getByRole('button', { name: 'React', exact: true }).click();
      await page.getByLabel('Search Skills', { exact: true }).fill('Custom Tool');
      await page.getByLabel('Search Skills', { exact: true }).press('Enter');
      await page.locator('[data-section="location"]').locator('> summary').click();
      await page.getByLabel('City', { exact: true }).fill('Jaba');
      await page.getByRole('button', { name: 'Jabalpur, Madhya Pradesh, India', exact: true }).click();
      await expect(page.getByLabel('Country', { exact: true })).toHaveValue('India');
      await page.locator('[data-section="education"]').locator('> summary').click();
      await page.getByRole('button', { name: 'Add education', exact: true }).click();
      await page.getByLabel('Institution', { exact: true }).fill('Synthetic University');
      await page.locator('#preferences-step').evaluate((el: HTMLElement) => el.click());
      await page.getByLabel('Search Employment types', { exact: true }).fill('Intern');
      await page.getByRole('button', { name: 'Internship', exact: true }).click();
      await page.getByText('Save preferences', { exact: true }).click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await page.close();
      page = await context.newPage();
      await page.goto(url);
      await page.locator('#open-profile-btn').click();
      await page.locator('[data-section="skills"]').locator('> summary').click();
      await expect(page.getByRole('button', { name: 'Remove React', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Remove Custom Tool', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Remove React', exact: true }).click();
      await page.locator('#preferences-step').evaluate((el: HTMLElement) => el.click());
      await expect(page.getByText('Save job preferences', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Remove Internship', exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('candidate survives a complete browser restart and legacy profile migrates', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const dir = await mkdtemp(path.join(tmpdir(), 'applyzen-test-'));
    const extension = path.resolve('dist');
    const options = {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    };
    let context = await chromium.launchPersistentContext(dir, options);
    try {
      let worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: {
            version: 1,
            profile: {
              name: 'Legacy Candidate',
              email: 'legacy@example.test',
              phone: '',
              skills: 'React, React.js',
              education: 'Legacy education notes',
              experience: '',
              location: 'Old location',
              preferences: ''
            },
            evidence: {},
            documents: [],
            projects: []
          }
        });
      });
      const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
      let page = await context.newPage();
      await page.goto(url);
      await page.locator('#open-profile-btn').click();
      await expect(page.locator('[name=name]')).toHaveValue('Legacy Candidate');
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await context.close();
      context = await chromium.launchPersistentContext(dir, options);
      page = await context.newPage();
      await page.goto(url);
      await page.locator('#open-profile-btn').click();
      await expect(page.locator('[name=name]')).toHaveValue('Legacy Candidate');
      await expect(page.getByLabel('education', { exact: true })).toHaveValue('Legacy education notes');
    } finally {
      await context.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('resume-first single review, original download, conflicts, optional steps and editing', async () => {
    const extension = path.resolve('dist');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedResumeProvider(worker);
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(page.getByRole('heading', { name: 'Start with your resume' })).toBeVisible();
      await expect(page.locator('#profile')).toBeHidden();
      const buffer = Buffer.from(
        'Alex Example\nalex@example.test\nTECHNICAL SKILLS\nC++, Python\nPROJECTS\nDemo | Python\nA demo project\nhttps://github.com/example/demo'
      );
      await page
        .getByLabel('Import document')
        .setInputFiles({ name: 'original.txt', mimeType: 'text/plain', buffer });
      await expect(page.locator('#profile')).toBeVisible();
      await expect(page.locator('[name=name]')).toHaveCount(1);
      await expect(page.locator('[name=name]')).toHaveValue('Alex Example');
      await expect(page.locator('#extracted')).toBeHidden();
      await expect(page.locator('#profile')).toContainText('2 skills');
      await page.locator('[name=name]').fill('Corrected Name');
      await page.locator('#save-profile-btn').click();
      await page.locator('#open-profile-btn').click();
      await expect(page.getByRole('heading', { name: 'Your profile', exact: true })).toBeVisible();
      await page.locator('#knowledge-step').evaluate((el: HTMLElement) => el.click());
      await expect(page.getByLabel('Repository URL', { exact: true })).toHaveValue(
        'https://github.com/example/demo'
      );
      await page.locator('#upload-step').evaluate((el: HTMLElement) => el.click());
      await page.getByText('original.txt', { exact: true }).click();
      const downloaded = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download original resume', exact: true }).click();
      const file = await downloaded;
      const { readFile } = await import('node:fs/promises');
      expect(await readFile((await file.path())!)).toEqual(buffer);
      await page
        .getByLabel('Import document')
        .setInputFiles({
          name: 'second.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('Different Name\nother@example.test\nSKILLS\nReact')
        });
      await expect(page.locator('[name=name]')).toHaveValue('Corrected Name');
      await expect(page.locator('[name=email]')).toHaveValue('alex@example.test');
      await expect(page.locator('#review')).toContainText('Conflicting saved values preserved: name, email');
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await page.reload();
      await page.locator('#open-profile-btn').click();
      await expect(page.locator('[name=name]')).toHaveValue('Corrected Name');
      await page.locator('[name=phone]').fill('+1 555 123 4567');
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await page.reload();
      await page.locator('#open-profile-btn').click();
      await expect(page.locator('[name=phone]')).toHaveValue('+1 555 123 4567');
      await page.locator('#nav-settings').click();
      await page.getByText('Data & privacy', { exact: true }).click();
      page.on('dialog', (d) => d.accept());
      await page.getByRole('button', { name: 'Delete all data', exact: true }).click();
      await expect(page.getByRole('status')).toContainText('All local candidate data deleted');
      expect(
        await page.evaluate(async () => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const r = indexedDB.open('applypilot-files', 1);
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
          });
          try {
            return await new Promise<number>((resolve, reject) => {
              const r = db.transaction('resumes').objectStore('resumes').count();
              r.onsuccess = () => resolve(r.result);
              r.onerror = () => reject(r.error);
            });
          } finally {
            db.close();
          }
        })
      ).toBe(0);
    } finally {
      await context.close();
    }
  });

  test('actual PDF pipeline: repeated hyperlink labels, explicit technologies and unreviewed claims', async () => {
    const { PDFDocument, StandardFonts, PDFName, PDFString } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    const pagePdf = pdf.addPage([600, 800]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const lines = [
      ['Alex Example', 760],
      ['alex@example.test', 740],
      ['EDUCATION', 710],
      ['Example University, Jabalpur', 690],
      ['B.Tech in Computer Science | 2020 - 2024', 670],
      ['TECHNICAL SKILLS', 640],
      ['Languages: C++, Zig', 620],
      ['Tools: Drizzle ORM, Bun', 600],
      ['PROJECTS', 570],
      ['Alpha | Zig', 550],
      ['A local application.', 530],
      ['GitHub', 510],
      ['Live demo', 490],
      ['Beta | C++', 460],
      ['Another application.', 440],
      ['GitHub', 420],
      ['Live demo', 400],
      ['AWARDS AND ACHIEVEMENTS', 370],
      ['- Hackathon winner', 350],
      ['- Contest finalist', 330]
    ] as const;
    for (const [text, y] of lines) pagePdf.drawText(text, { x: 40, y, size: 12, font });
    const annotations = [];
    for (const [y, url] of [
      [510, 'https://github.com/example/alpha'],
      [490, 'https://alpha.example.test'],
      [420, 'https://github.com/example/beta'],
      [400, 'https://beta.example.test']
    ] as const)
      annotations.push(
        pdf.context.register(
          pdf.context.obj({
            Type: 'Annot',
            Subtype: 'Link',
            Rect: [39, y - 2, 110, y + 14],
            Border: [0, 0, 0],
            A: { Type: 'Action', S: PDFName.of('URI'), URI: PDFString.of(url) }
          })
        )
      );
    pagePdf.node.set(PDFName.of('Annots'), pdf.context.obj(annotations));
    const extension = path.resolve('dist');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedResumeProvider(worker);
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      const start = Date.now();
      await page
        .getByLabel('Import document')
        .setInputFiles({
          name: 'layout-regression.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from(await pdf.save())
        });
      await expect(page.locator('#save-profile-btn')).toBeVisible();
      await page.locator('[data-section="education"]').locator('> summary').click();
      await page
        .locator('[data-section="education"]')
        .getByRole('button', { name: 'Edit', exact: true })
        .first()
        .click();
      await expect(page.getByLabel('Institution', { exact: true })).toBeVisible();
      await page.locator('#save-profile-btn').click();
      await page.locator('#open-profile-btn').click();
      await expect(page.getByRole('heading', { name: 'Your profile', exact: true })).toBeVisible();
      const k = await worker.evaluate(
        async () => ((await chrome.storage.local.get<FixtureStorage>('candidate')).candidate as any).knowledge
      );
      const checks = [
        k.education[0].institution === 'Example University',
        k.education[0].degree === 'B.Tech',
        k.education[0].specialization === 'Computer Science',
        k.skills.includes('Drizzle ORM'),
        !k.skills.includes('C'),
        k.achievements.length === 2,
        k.projects[0].repository === 'https://github.com/example/alpha',
        k.projects[1].repository === 'https://github.com/example/beta',
        k.projects[0].liveDemo === 'https://alpha.example.test/',
        k.projects[1].liveDemo === 'https://beta.example.test/',
        !k.projects[0].technologies.includes('GitHub')
      ];
      console.log(
        JSON.stringify({
          fixture: 'generated-pdf-hyperlinks',
          correct: checks.filter(Boolean).length,
          incorrect: checks.filter((v) => !v).length,
          expected: checks.length,
          elapsedMs: Date.now() - start
        })
      );
      expect(checks.every(Boolean)).toBe(true);
      expect(k.provenance['projects.0'].origin).toBe('resume-extracted');
      expect(k.provenance.name.origin).toBe('resume-extracted');
      await expect(page.locator('#save-profile-btn')).toHaveClass(/btn-save-clean/);
    } finally {
      await context.close();
    }
  });

  test('PDF extraction keeps compound achievements out of skills and separates adjacent dates from links', async () => {
    const { PDFDocument, StandardFonts, PDFName, PDFString } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    const p = pdf.addPage([600, 800]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const draw = (text: string, x: number, y: number) => p.drawText(text, { x, y, size: 11, font });
    draw('Jordan Sample', 40, 760);
    draw('jordan@example.test', 40, 742);
    draw('TECHNICAL SKILLS', 40, 710);
    draw('Core CS: Data Structures & Algorithms, DBMS', 40, 692);
    draw('Languages: TypeScript, C++', 40, 674);
    draw('PROBLEM SOLVING & ACHIEVEMENTS', 40, 642);
    draw('- LeetCode Knight - Sample Contest 2026', 40, 624);
    draw('- Winner - Sample Hackathon 2025', 40, 606);
    draw('PROJECTS', 40, 574);
    draw('Video App | Live', 40, 556);
    const liveWidth = font.widthOfTextAtSize('Video App | Live', 11);
    draw('Nov 2025', 40 + liveWidth + 1, 556);
    const annots = [
      pdf.context.register(
        pdf.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [40 + font.widthOfTextAtSize('Video App | ', 11), 554, 40 + liveWidth, 568],
          Border: [0, 0, 0],
          A: { Type: 'Action', S: PDFName.of('URI'), URI: PDFString.of('https://video-sample.vercel.app/') }
        })
      ),
      pdf.context.register(
        pdf.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [40, 622, 180, 636],
          Border: [0, 0, 0],
          A: {
            Type: 'Action',
            S: PDFName.of('URI'),
            URI: PDFString.of('https://certificate.example.test/c/hack-1')
          }
        })
      )
    ];
    p.node.set(PDFName.of('Annots'), pdf.context.obj(annots));
    const extension = path.resolve('dist');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedResumeProvider(worker);
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await page
        .getByLabel('Import document')
        .setInputFiles({
          name: 'compound-resume.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from(await pdf.save())
        });
      await expect(page.locator('#save-profile-btn')).toBeVisible();
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      await page.locator('#open-profile-btn').click();
      const k = await worker.evaluate(
        async () => ((await chrome.storage.local.get<FixtureStorage>('candidate')).candidate as any).knowledge
      );
      expect(k.skills).toEqual(
        expect.arrayContaining(['Data Structures & Algorithms', 'DBMS', 'TypeScript', 'C++'])
      );
      expect(k.skills.some((s: string) => /Core CS:|PROBLEM SOLVING|Regionalist|Winner|Hackathon/i.test(s))).toBe(
        false
      );
      expect(k.achievements).toHaveLength(2);
      expect(k.achievements[0].supportingLink).toBe('');
      expect(k.links.map((l: { url: string }) => l.url)).toEqual([
        'https://video-sample.vercel.app/',
        'https://certificate.example.test/c/hack-1'
      ]);
      expect(k.links[0].type).toBe('Live demo');
      expect(k.links[1].type).toBe('Certificate');
      await page.locator('[data-section="achievements"]').locator('> summary').click();
      await page
        .locator('[data-section="achievements"]')
        .getByRole('button', { name: 'Edit', exact: true })
        .first()
        .click();
      await expect(page.getByLabel('Move achievements 1 to section')).toBeVisible();
      await expect(page.getByLabel('Type', { exact: true }).first()).toHaveValue('Competitive Programming');
      await page.getByLabel('Type', { exact: true }).first().selectOption('Award');
      await expect(page.locator('#save-profile-btn')).toHaveClass(/btn-save-dirty/);
      await page.locator('#save-profile-btn').click();
      await expect(page.getByRole('status')).toContainText('saved locally');
      const updated = await worker.evaluate(
        async () => ((await chrome.storage.local.get<FixtureStorage>('candidate')).candidate as any).knowledge
      );
      expect(updated.achievements[0].type).toBe('Award');
      expect(updated.provenance['achievements.0.type'].origin).toBe('user-reviewed');
      expect(updated.provenance['achievements.0.title'].origin).toBe('resume-extracted');
      expect(updated.provenance['achievements.0'].origin).toBe('resume-extracted');
      await expect(page.locator('#profile')).toContainText('1 unassigned link');
      await page.locator('#learn-profile').click();
      await expect(page.locator('dialog input')).toHaveCount(0);
      await page.getByRole('button', { name: 'Yes, learn my profile' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
      const reviewed = await worker.evaluate(
        async () => (await chrome.storage.local.get<FixtureStorage>('candidate')).candidate.knowledge
      );
      expect(reviewed.achievements[0].type).toBe('Award');
      expect(reviewed.provenance['achievements.0'].origin).toBe('user-reviewed');
      await page.locator('#nav-settings').click();
      await page.getByText('Data & privacy', { exact: true }).click();
      await expect(page.locator('#storage-info')).toContainText('Local storage used:');
    } finally {
      await context.close();
    }
  });

  test('Phase 2: detects mock application fields, ignores passwords, tracks dynamic and multi-step changes', async () => {
    const http = await import('node:http');
    const { readFile } = await import('node:fs/promises');
    const html = await readFile(path.resolve('mock/index.html'), 'utf8');
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    const mockUrl = `http://127.0.0.1:${port}/`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedResumeProvider(worker);
      const mockPage = await context.newPage();
      await mockPage.goto(mockUrl);
      // Zero auto-injection or popup on load.
      await mockPage.waitForTimeout(200);
      await expect(mockPage.locator('[data-applypilot-indicator]')).toHaveCount(0);
      const scanTab = () =>
        worker.evaluate(async (url) => {
          const tabs = await chrome.tabs.query({ url });
          await chrome.scripting.executeScript({
            target: { tabId: tabs[0].id!, frameIds: [0] },
            files: ['content.js']
          });
          return await chrome.tabs.sendMessage(tabs[0].id!, {
            type: 'applypilot:start-scan',
            sessionId: 'test-session',
            frameId: 0
          });
        }, mockUrl);
      const initial = await scanTab();
      expect(initial.ok).toBe(true);
      const result = initial.result;
      expect(JSON.stringify(result)).not.toContain('never-read-this');
      const byLabel = (label: string) => result.detectedFields.find((f: any) => f.label === label);
      const qByText = (label: string) => result.questions.find((q: any) => q.originalText === label);
      const checks = [
        byLabel('Full name')?.canonical === 'fullName',
        byLabel('E-mail')?.canonical === 'email',
        qByText('Phone number')?.answerState === 'has-value',
        byLabel('Location')?.canonical === 'location' && byLabel('Location')?.options?.length === 2,
        byLabel('Willing to relocate')?.canonical === 'relocation',
        byLabel('availability')?.canonical === 'availability' && byLabel('availability')?.options?.length === 2,
        byLabel('Resume')?.canonical === 'resume',
        byLabel('Tell us more')?.canonical === 'openQuestion',
        !qByText('Account password'),
        !!qByText('Custom unsupported selector'),
        !!qByText('Ambiguous: code'),
        !qByText('Portfolio')
      ];
      console.log(
        JSON.stringify({
          fixture: 'mock-application-phase2',
          correct: checks.filter(Boolean).length,
          incorrect: checks.filter((v) => !v).length,
          expected: checks.length,
          latencyMs: result.diagnostics.durationMs
        })
      );
      expect(checks.every(Boolean)).toBe(true);
      // Existing value must remain untouched (read-only extraction).
      await expect(mockPage.getByLabel('Phone number')).toHaveValue('Existing user value');
      // Multi-step reveal and dynamic field insertion (retained regardless of autofill support).
      await mockPage.getByRole('button', { name: 'Next step' }).click();
      await mockPage.getByRole('button', { name: 'Add dynamic field' }).click();
      const after = await worker.evaluate(async (url) => {
        const tabs = await chrome.tabs.query({ url });
        return await chrome.tabs.sendMessage(tabs[0].id!, {
          type: 'applypilot:rescan',
          sessionId: 'test-session'
        });
      }, mockUrl);
      expect(after.result.questions.some((q: any) => q.originalText === 'Portfolio')).toBe(true);
      expect(after.result.questions.some((q: any) => q.originalText === 'Dynamic question')).toBe(true);
      // Save a candidate profile with a resume file, then explicitly Start Scan and autofill.
      const extPage = await context.newPage();
      await extPage.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await extPage.getByLabel('Import document').setInputFiles({
        name: 'jordan-resume.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Jordan Sample\njordan@example.test\nhttps://jordan.example.test')
      });
      await expect(extPage.locator('#save-profile-btn')).toBeVisible();
      // Explicit candidate edits approve only these facts; a generic save leaves all
      // other resume-extracted values unreviewed.
      await extPage.getByLabel('Full name', { exact: true }).fill('Jordan Sample');
      await extPage.getByLabel('Email', { exact: true }).fill('jordan@example.test');
      await extPage.locator('[data-section="links"]').locator('> summary').click();
      await extPage
        .locator('[data-section="links"]')
        .getByRole('button', { name: 'Edit', exact: true })
        .first()
        .click();
      await extPage.getByLabel('Profile URL', { exact: true }).fill('https://jordan.example.test/');
      await extPage.locator('#save-profile-btn').click();
      await expect(extPage.getByRole('status')).toContainText('saved locally');
      await extPage.locator('#preferences-step').evaluate((el: HTMLElement) => el.click());
      await extPage.getByLabel('relocation', { exact: true }).fill('Yes');
      await extPage.getByLabel('notice period', { exact: true }).fill('Immediate');
      await extPage.getByLabel('Search Work modes', { exact: true }).fill('Remote');
      await extPage.getByRole('button', { name: 'Remote', exact: true }).click();
      await extPage.getByRole('button', { name: 'Save preferences', exact: true }).click();
      await expect(extPage.getByRole('status')).toContainText('saved locally');
      await extPage.locator('#back-to-app-btn').click();
      await extPage.locator('#start-scan-btn').click();
      await expect(extPage.getByRole('button', { name: 'Preferences', exact: true })).toBeHidden();
      await expect(
        extPage.locator('#profile-subnav').getByRole('button', { name: 'Resumes', exact: true })
      ).toBeHidden();
      await expect(extPage.getByRole('button', { name: 'Knowledge', exact: true })).toBeHidden();
      await expect(extPage.locator('#scan-results')).not.toContainText('never-read-this');
      await expect(extPage.locator('#scan-results')).toContainText('Ambiguous: code');
      await expect(extPage.locator('#scan-results')).toContainText('Custom unsupported selector');
      await expect(mockPage.locator('[data-applypilot-indicator]')).toHaveCount(0);
      // Automatic safe autofill fills verified fields while Phone number preserves its existing value.
      await expect(mockPage.getByLabel('Full name')).toHaveValue('Jordan Sample', { timeout: 5000 });
      await expect(mockPage.getByLabel('E-mail')).toHaveValue('jordan@example.test');
      await expect(mockPage.getByLabel('Phone number')).toHaveValue('Existing user value');
      await expect(mockPage.getByLabel('Location')).toHaveValue('Remote');
      await expect(mockPage.getByLabel('Willing to relocate')).toBeChecked();
      await expect(mockPage.getByLabel('Portfolio')).toHaveValue('https://jordan.example.test/');
      const uploadedCount = await mockPage
        .getByLabel('Resume')
        .evaluate((el) => (el as HTMLInputElement).files?.length || 0);
      expect(uploadedCount).toBe(1);
      await expect(mockPage.getByLabel('Account password')).toHaveValue('never-read-this');
      await expect(extPage.locator('#completed-section')).not.toHaveAttribute('open', '');
      await extPage.locator('#completed-section > summary').click();
      await expect(extPage.locator('#completed-section')).toContainText('Jordan Sample');
      await expect(extPage.locator('#completed-section')).not.toContainText('Save & Autofill');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('Phase 2: detects late-rendering SPA forms dynamically after explicit Start Scan', async () => {
    const http = await import('node:http');
    const spaHtml = `<!doctype html><html lang="en"><title>SPA job board</title><main id="root">Loading…</main><script>setTimeout(()=>{document.getElementById('root').innerHTML='<form><label>Full name<input autocomplete="name"></label><label>Email<input type="email"></label><label>Resume<input type="file"></label></form>';},500);</script></html>`;
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(spaHtml);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    const url = `http://127.0.0.1:${port}/`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: { version: 1, onboardingStarted: true, documents: [], projects: [] }
        });
      });
      const page = await context.newPage();
      await page.goto(url);
      await expect(page.locator('[data-applypilot-indicator]')).toHaveCount(0);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).toContainText('Full name', { timeout: 5000 });
      await expect(panel.locator('#scan-results')).toContainText('Resume');
      const badge = await worker.evaluate(async (u) => {
        const tabs = await chrome.tabs.query({ url: u });
        return await chrome.action.getBadgeText({ tabId: tabs[0].id! });
      }, url);
      expect(badge).toBe('3');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('autofill reliability: stable targets, delayed rejection, selected values and live profile updates', async () => {
    const http = await import('node:http');
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        `<form><label>Mobile number<input id="phone" type="tel"></label><label>Current city<select id="city"><option value="">Choose</option><option>Jabalpur</option></select></label><label>State<select id="state"><option>Madhya Pradesh</option><option>Other</option></select></label><label>Full name<input id="name"></label><label>Email<input id="email" type="email"></label><label>Willing to relocate<input id="relocate" type="checkbox" checked></label></form><script>document.querySelector('#email').addEventListener('input',e=>setTimeout(()=>e.target.value='',40));</script>`
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as any).port}/`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(url);
      const send = (msg: any) =>
        worker.evaluate(
          async ({ url, msg }) => {
            const [tab] = await chrome.tabs.query({ url });
            return chrome.tabs.sendMessage(tab.id!, msg, { frameId: 0 });
          },
          { url, msg }
        );
      await worker.evaluate(async (u) => {
        const [tab] = await chrome.tabs.query({ url: u });
        await chrome.scripting.executeScript({ target: { tabId: tab.id!, frameIds: [0] }, files: ['content.js'] });
      }, url);
      const scan = await send({ type: 'applypilot:start-scan', sessionId: 'rel-session', frameId: 0 });
      const field = (label: string) => scan.result.detectedFields.find((f: any) => f.label === label);
      await page.evaluate(() => {
        const label = document.createElement('label');
        label.textContent = 'Unrelated';
        label.append(document.createElement('input'));
        document.querySelector('form')!.prepend(label);
      });
      await page.waitForTimeout(500);
      const result = await send({
        type: 'applypilot:fill',
        sessionId: 'rel-session',
        items: [
          { key: field('Mobile number').key, type: 'tel', value: '+91 9876543210' },
          { key: field('Email').key, type: 'email', value: 'test@example.test' },
          { key: field('State').key, type: 'select', value: 'Other' },
          { key: field('Willing to relocate').key, type: 'checkbox', value: 'false' }
        ]
      });
      await expect(page.locator('#phone')).toHaveValue('+91 9876543210');
      await expect(page.locator('#email')).toHaveValue('');
      await expect(page.locator('#state')).toHaveValue('Madhya Pradesh');
      await expect(page.locator('#relocate')).toBeChecked();
      expect(result.results.find((r: any) => r.key === field('Email').key).ok).toBe(false);
      const ext = await context.newPage();
      await ext.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          applypilotSettings: { autoFillEnabled: false, developerMode: false },
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              name: 'Saved Person',
              email: 'saved@example.test',
              phone: '+91 1111111111',
              location: { city: 'Jabalpur', state: 'Madhya Pradesh', country: 'India' },
              skills: [],
              education: [],
              experience: [],
              links: [],
              projects: [],
              achievements: [],
              preferences: {},
              provenance: {},
              legacy: {}
            },
            documents: [],
            projects: []
          }
        });
      });
      await ext.reload();
      await expect(ext.locator('#scan-results')).toContainText('Full name', { timeout: 5000 });
      await worker.evaluate(async () => {
        const { candidate } = (await chrome.storage.local.get<FixtureStorage>('candidate')) as any;
        candidate.knowledge.name = 'Updated Person';
        await chrome.storage.local.set({ candidate });
      });
      await ext.locator('#rescan-btn').click();
      await expect(page.locator('#name')).toHaveValue('');
      await worker.evaluate(async () => {
        await chrome.storage.local.set({ applypilotSettings: { autoFillEnabled: true, developerMode: false } });
      });
      await ext.locator('#rescan-btn').click();
      await expect(page.locator('#name')).toHaveValue('Updated Person', { timeout: 5000 });
      await expect(page.locator('#city')).toHaveValue('Jabalpur');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('autofill targets the scanned iframe without filling the parent page', async () => {
    const http = await import('node:http');
    const server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        req.url === '/frame'
          ? '<form><label>Full name<input></label><label>Email<input type="email"></label><label>Mobile number<input type="tel"></label><label>Resume<input type="file"></label></form>'
          : '<label>Email<input type="email" id="parent-email"></label><iframe src="/frame" style="width:600px;height:400px"></iframe>'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as any).port}/`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(url);
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: { name: 'Frame Person', email: 'frame@example.test', phone: '+1 555 123 4567' },
            documents: [],
            projects: []
          }
        });
      });
      const ext = await context.newPage();
      await ext.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(page.frameLocator('iframe').getByLabel('Mobile number')).toHaveValue('+1 555 123 4567', {
        timeout: 5000
      });
      await expect(page.frameLocator('iframe').getByLabel('Email', { exact: true })).toHaveValue(
        'frame@example.test'
      );
      await expect(page.locator('#parent-email')).toHaveValue('');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('two-way workspace: manual website values are never silently saved, panel fill works and password stays hidden', async () => {
    const http = await import('node:http');
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<form><label>Full name<input></label><label>Email<input type="email"></label><label>Phone<input type="tel"></label><label>Current location<input id="location"></label><label>Willing to relocate<input type="checkbox" id="relocate"></label><label>Why this company?<textarea id="why"></textarea></label></form><input type="password" aria-label="Password" value="never-capture-me">'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as any).port}/`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: { name: 'Test Person', phone: '+91 9876543210' },
            documents: [],
            projects: []
          }
        });
      });
      const page = await context.newPage();
      await page.goto(url);
      const ext = await context.newPage();
      await ext.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(page.getByLabel('Phone')).toHaveValue('+91 9876543210', { timeout: 5000 });
      await page.locator('#location').fill('Jabalpur');
      await ext.locator('#completed-section > summary').click();
      await expect(ext.locator('#completed-section')).toContainText('Jabalpur');
      const before = await worker.evaluate(
        async () => ((await chrome.storage.local.get<FixtureStorage>('candidate')).candidate as any).knowledge
      );
      expect(before.legacy?.location).toBeUndefined();
      await ext.getByRole('button', { name: 'Willing to relocate', exact: true }).click();
      await expect(page.locator('#relocate')).toBeFocused();
      await page.locator('#relocate').check();
      await expect(page.locator('#relocate')).toBeChecked({ timeout: 5000 });
      await ext.getByRole('button', { name: 'Why this company?', exact: true }).click();
      await page.locator('#why').fill('The role matches my goals.');
      await expect(page.locator('#why')).toHaveValue('The role matches my goals.', { timeout: 5000 });
      await page.reload();
      await expect(ext.locator('#rescan-btn')).toBeVisible();
      await expect(ext.locator('#scan-results')).not.toContainText('never-capture-me');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('Northstar automatic safe fill works after Start Scan and stops when disabled in Settings', async () => {
    const http = await import('node:http');
    const { readFile } = await import('node:fs/promises');
    const html = await readFile(path.resolve('mock/index.html'), 'utf8');
    const server = http.createServer((_q, r) => {
      r.setHeader('content-type', 'text/html; charset=utf-8');
      r.end(html);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as any).port}/`;
    const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await worker.evaluate(async () =>
        chrome.storage.local.set({
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              name: 'Northstar Candidate',
              email: 'candidate@example.test',
              phone: '+91 9876543210',
              location: { city: 'Jabalpur' },
              links: [
                { type: 'Portfolio', url: 'https://portfolio.example.test' },
                { type: 'Certificate', url: 'https://certificate.example.test' }
              ],
              preferences: { noticePeriod: 'Immediate', relocation: 'Yes' },
              provenance: { 'links.0': { origin: 'user-reviewed' }, 'links.1': { origin: 'resume-extracted' } }
            },
            documents: [],
            projects: []
          }
        })
      );
      const site = await context.newPage();
      await site.goto(url);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await expect(panel.locator('#scan-results')).not.toContainText(
        'Autofill new fields during this application'
      );
      await expect(site.getByLabel('Full name', { exact: true })).toHaveValue('Northstar Candidate', {
        timeout: 5000
      });
      await expect(site.getByLabel('E-mail', { exact: true })).toHaveValue('candidate@example.test');
      await expect(site.getByLabel('Immediately', { exact: true })).toBeChecked();
      await expect(site.getByLabel('Willing to relocate', { exact: true })).toBeChecked();
      await site.getByRole('button', { name: 'Next step', exact: true }).click();
      await expect(site.getByLabel('Portfolio', { exact: true })).toHaveValue('https://portfolio.example.test', {
        timeout: 5000
      });
      await expect(panel.locator('#action-primary-btn')).toBeVisible();
      await expect(panel.locator('#action-primary-btn')).toContainText('Preview completion');
      await expect(site.locator('#result')).toHaveText('');
      await worker.evaluate(async () => {
        const cur = ((await chrome.storage.local.get('applypilotSettings')).applypilotSettings || {}) as Record<string, unknown>;
        await chrome.storage.local.set({ applypilotSettings: { ...cur, autoFillEnabled: false } });
      });
      await site.evaluate(() => {
        const l = document.createElement('label');
        l.textContent = 'City';
        l.append(document.createElement('input'));
        document.querySelector('#application')!.append(l);
      });
      await expect(panel.locator('#scan-results')).toContainText('City');
      await site.waitForTimeout(600);
      await expect(site.getByLabel('City', { exact: true })).toHaveValue('');
      await panel.getByRole('button', { name: 'Tell us more' }).click();
      await site.getByLabel('Tell us more', { exact: true }).fill('One-off answer');
      await expect(site.getByLabel('Tell us more', { exact: true })).toHaveValue('One-off answer', {
        timeout: 5000
      });
      await site.reload();
      await expect(panel.locator('#rescan-btn')).toBeVisible();
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

test.describe('Responsive light interface', () => {
  test('Brave visual review of the compact light interface', async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<main><h1>Engineer at Example</h1><form id="apply"><label>Full name<input id="name"></label><label>Your resume URL<input id="resume" type="url"></label><button type="submit">Submit application</button></form></main><script>document.querySelector("#apply").onsubmit=e=>{e.preventDefault();document.body.innerHTML="<main><h1>Application submitted</h1><p>Thank you for applying</p></main>"}</script>'
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { context, cleanup } = await launchTestExtension({ brave: true, grantLocalhost: true });
    try {
      const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      await seedResumeProvider(worker);
      const panel = await context.newPage();
      await panel.setViewportSize({ width: 420, height: 760 });
      await panel.emulateMedia({ colorScheme: 'dark' });
      const extensionUrl = `chrome-extension://${new URL(worker.url()).host}/index.html`;
      await panel.goto(extensionUrl);
      await expect(panel.locator('#upload-section')).toBeVisible();
      await expect(panel).toHaveTitle('ApplyZen');
      await expect(panel.locator('.brand-name')).toHaveText('ApplyZen');
      await expect
        .poll(() => panel.locator('img.brand-mark').evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBe(64);
      await panel.screenshot({ path: '/tmp/applyzen-light-onboarding.png' });
      await panel.locator('#skip-resume').click();
      await expect(panel.locator('#profile-section')).toBeVisible();
      await panel.screenshot({ path: '/tmp/applyzen-light-quick-profile.png', fullPage: true });

      await worker.evaluate(async () =>
        chrome.storage.local.set({
          applypilotSettings: { theme: 'dark', autoFillEnabled: true, developerMode: false },
          candidate: {
            version: 1,
            onboardingStarted: true,
            knowledge: {
              name: 'Test User',
              firstName: 'Test',
              lastName: 'User',
              email: 'test@example.test',
              location: { city: '', state: '', country: '' },
              links: [],
              education: [],
              experience: [],
              skills: [],
              projects: [],
              achievements: [],
              preferences: {},
              provenance: { name: { origin: 'user-provided' } },
              legacy: {}
            },
            documents: [],
            projects: []
          }
        })
      );
      const site = await context.newPage();
      await site.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
      await panel.reload();
      await expect(panel.locator('#detect-section')).toBeVisible();
      await expect(panel.locator('#scan-results')).toContainText('Your resume URL');
      await panel.screenshot({ path: '/tmp/applyzen-light-application.png' });

      await panel.locator('#open-profile-btn').click();
      await expect(panel.locator('#profile-section')).toBeVisible();
      await panel.screenshot({ path: '/tmp/applyzen-light-profile.png', fullPage: true });
      await panel.locator('#nav-settings').click();
      await panel.screenshot({ path: '/tmp/applyzen-light-settings.png', fullPage: true });
      await expect(panel.locator('#setting-theme')).toHaveCount(0);
      await panel.locator('#upload-step').evaluate((el: HTMLElement) => el.click());
      await expect(panel.locator('#upload-section')).toBeVisible();
      await panel.screenshot({ path: '/tmp/applyzen-light-resumes.png', fullPage: true });
      await panel.locator('#back-to-app-btn').click();

      await site.locator('#resume').fill('https://example.test/resume');
      await site.getByRole('button', { name: 'Submit application' }).click();
      await expect(panel.locator('#submitted-card')).toContainText('Would you like ApplyZen to remember', {
        timeout: 8000
      });
      await panel.screenshot({ path: '/tmp/applyzen-light-learning.png', fullPage: true });
      const colors = await panel.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        return {
          scheme: css.colorScheme,
          bg: css.getPropertyValue('--bg').trim(),
          surface: css.getPropertyValue('--surface').trim(),
          text: css.getPropertyValue('--text').trim(),
          border: css.getPropertyValue('--border').trim(),
          primary: css.getPropertyValue('--primary').trim(),
          onPrimary: css.getPropertyValue('--on-primary').trim()
        };
      });
      expect(colors).toEqual({
        scheme: 'light',
        bg: '#F5F1E8',
        surface: '#FCFAF5',
        text: '#171717',
        border: '#DED9CE',
        primary: '#171717',
        onPrimary: '#FCFAF5'
      });
      await expect(panel.getByRole('button', {name:'Yes, remember'})).toBeInViewport();
      const rendered = await panel.evaluate(() => {
        const style = (selector: string) => {
          const c = getComputedStyle(document.querySelector(selector)!);
          return { background: c.backgroundColor, color: c.color, border: c.borderTopColor };
        };
        return {
          body: style('body'),
          card: style('#submitted-card'),
          input: style('#submitted-card .memory-row input[type="text"]'),
          primary: style('#submitted-card .learning-actions > button:not(.btn-ghost):not(.btn-secondary)'),
          secondary: style('#submitted-card .btn-secondary')
        };
      });
      expect(rendered.body.background).toBe('rgb(245, 241, 232)');
      expect(rendered.card.background).toBe('rgb(252, 250, 245)');
      expect(rendered.input.background).toBe('rgb(252, 250, 245)');
      expect(rendered.input.border).toBe('rgb(222, 217, 206)');
      expect(rendered.primary.background).toBe('rgb(23, 23, 23)');
      expect(rendered.primary.color).toBe('rgb(252, 250, 245)');
      expect(rendered.secondary.background).toBe('rgb(252, 250, 245)');
    } finally {
      await context.close();
      cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

test.describe('lifecycle', () => {
  test('repeated activation disconnects observers and leaves unrelated tabs dormant', async () => {
    const server = http.createServer((_req, res) =>
      res.end('<h1>Apply</h1><label>Email<input type="email"></label>')
    );
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const harness = await launchTestExtension({ grantLocalhost: true });
    try {
      const worker = harness.context.serviceWorkers()[0] || (await harness.context.waitForEvent('serviceworker'));
      const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
      const site = await harness.context.newPage();
      await site.goto(url + 'active');
      const inactive = await harness.context.newPage();
      await inactive.goto(url + 'inactive');
      const results = await worker.evaluate(async (url) => {
        const tabs = await chrome.tabs.query({});
        const target = tabs.find((t) => t.url === url + 'active')!;
        await chrome.scripting.executeScript({
          target: { tabId: target.id! },
          func: () => {
            const state = { active: 0, callbacks: 0 };
            (globalThis as any).__observerProbe = state;
            const Native = MutationObserver;
            globalThis.MutationObserver = class extends Native {
              private running = false;
              constructor(callback: MutationCallback) {
                super((...args) => {
                  state.callbacks++;
                  callback(...args);
                });
              }
              observe(target: Node, options?: MutationObserverInit) {
                super.observe(target, options);
                if (!this.running) {
                  this.running = true;
                  state.active++;
                }
              }
              disconnect() {
                super.disconnect();
                if (this.running) {
                  state.active--;
                  this.running = false;
                }
              }
            };
          }
        });
        await chrome.scripting.executeScript({ target: { tabId: target.id! }, files: ['content.js'] });
        const cycles = [];
        for (let i = 0; i < 20; i++) {
          const start = await chrome.tabs.sendMessage(target.id!, {
            type: 'applypilot:start-scan',
            sessionId: `cycle-${i}`
          });
          const active = await chrome.scripting.executeScript({
            target: { tabId: target.id! },
            func: () => ({ ...(globalThis as any).__observerProbe })
          });
          await chrome.tabs.sendMessage(target.id!, { type: 'applypilot:stop-scan' });
          const stopped = await chrome.scripting.executeScript({
            target: { tabId: target.id! },
            func: () => ({ ...(globalThis as any).__observerProbe })
          });
          cycles.push({ ok: start.ok, active: active[0].result.active, stopped: stopped[0].result.active });
        }
        const other = tabs.find((t) => t.url === url + 'inactive')!;
        const dormant = await chrome.scripting.executeScript({
          target: { tabId: other.id! },
          func: () => Boolean((globalThis as any).__applypilotUniversalInstalled)
        });
        return { cycles, dormant: dormant[0].result };
      }, url);
      expect(results.dormant).toBe(false);
      expect(results.cycles).toHaveLength(20);
      for (const cycle of results.cycles) {
        expect(cycle.ok).toBe(true);
        expect(cycle.active).toBe(1);
        expect(cycle.stopped).toBe(0);
      }
    } finally {
      await harness.context.close();
      harness.cleanup();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
