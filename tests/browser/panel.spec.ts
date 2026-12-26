import { test, expect } from '@playwright/test';
import { launchTestExtension } from './ext-helper';
import { candidateA } from '../candidate-a';

test('ApplyZen name and icon load in the extension and workspace', async () => {
  const { context, cleanup } = await launchTestExtension();
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const panel = await context.newPage();
    await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
    await expect(panel).toHaveTitle('ApplyZen');
    await expect(panel.locator('.brand-name')).toHaveText('ApplyZen');
    const installed = await panel.evaluate(async () => {
      const manifest = chrome.runtime.getManifest();
      if (manifest.manifest_version !== 3) throw Error('Expected Manifest V3');
      const toolbarIcons = manifest.action?.default_icon;
      if (!toolbarIcons || typeof toolbarIcons === 'string') throw Error('Expected sized toolbar icons');
      for (const [size, path] of [...Object.entries(manifest.icons || {}), ...Object.entries(toolbarIcons)]) {
        const image = new Image();
        image.src = chrome.runtime.getURL(path);
        await image.decode();
        if (image.naturalWidth !== Number(size) || image.naturalHeight !== Number(size))
          throw Error('Icon dimensions do not match the manifest for ' + path);
      }
      const logo = document.querySelector<HTMLImageElement>('.brand-mark')!;
      await logo.decode();
      return {
        name: manifest.name,
        actionTitle: await chrome.action.getTitle({}),
        toolbarSizes: Object.keys(toolbarIcons),
        logoWidth: logo.naturalWidth,
        favicon: document.querySelector('link[rel="icon"]')?.getAttribute('href')
      };
    });
    expect(installed).toEqual({
      name: 'ApplyZen',
      actionTitle: 'Open ApplyZen',
      toolbarSizes: ['16', '24', '32'],
      logoWidth: 64,
      favicon: '/icons/applyzen-32.png'
    });
  } finally {
    await context.close();
    cleanup();
  }
});

test('UI-04,14 actual panel handoff and close, palette contrast', async () => {
  const { context, cleanup } = await launchTestExtension();
  try {
    const w = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const site = context.pages()[0];
    await context.route('http://127.0.0.1:18478/**', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<label>Name<input></label>' })
    );
    await site.goto('http://127.0.0.1:18478/');
    await w.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), {
      ...candidateA(),
      onboardingStarted: true
    });
    const p = await context.newPage();
    const url = 'chrome-extension://' + new URL(w.url()).host + '/index.html';
    await p.goto(url + '?view=full&panel=settings');
    await expect(p.locator('#settings-section')).toBeVisible();
    for (const colorScheme of ['light', 'dark'] as const) {
      await p.emulateMedia({ colorScheme });
      const contrast = await p.evaluate(() => {
        const style = getComputedStyle(document.documentElement);
        const luminance = (key: string) => {
          const parts = style
            .getPropertyValue('--' + key)
            .trim()
            .slice(1)
            .match(/../g)!;
          const [r, g, b] = parts
            .map((hex) => parseInt(hex, 16) / 255)
            .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (fg: string, bg: string) => (luminance(bg) + 0.05) / (luminance(fg) + 0.05);
        return [
          ratio('text', 'bg'),
          ratio('text-secondary', 'surface'),
          ratio('warn-text', 'warn-bg'),
          ratio('danger', 'bg'),
          ratio('border-strong', 'bg')
        ];
      });
      for (const [i, ratio] of contrast.entries())
        expect.soft(ratio, colorScheme + ' pair ' + i).toBeGreaterThanOrEqual(i === 4 ? 3 : 4.5);
    }
    const count = () =>
      w.evaluate(
        async () =>
          (await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.SIDE_PANEL] })).length
      );
    await p.getByRole('button', { name: 'Minimize workspace' }).click();
    await expect(p.locator('#minimized-bar')).toBeVisible();
    await p.locator('#open-full-view').click();
    await expect.poll(() => p.isClosed()).toBe(true);
    await expect.poll(count).toBe(1);
    // Chromium exposes the browser-owned panel as a separate DevTools target outside context.pages().
    const session = await context.newCDPSession(site);
    const target = (await session.send('Target.getTargets')).targetInfos.find((t) => t.url === url);
    expect(target).toBeDefined();
    const { sessionId } = await session.send('Target.attachToTarget', { targetId: target!.targetId });
    await session.send('Target.sendMessageToTarget', {
      sessionId,
      message: JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {
          expression: `(async()=>{
      for(let i=0;i<100;i++){
        const control=document.querySelector('#app[data-screen] #collapse-panel-btn');
        if(control && control.getClientRects().length){control.click();await new Promise(r=>setTimeout(r,100));if(!document.querySelector('#app.is-minimized'))throw Error('Missing compact summary');control.click();return;}
        await new Promise(r=>setTimeout(r,25));
      }
      throw Error('Panel control unavailable');
    })()`,
          userGesture: true,
          awaitPromise: true
        }
      })
    });
    await expect.poll(count).toBe(0);
    const restore = await context.newPage();
    await restore.goto(url);
    await restore.evaluate(async () => {
      const { id } = await chrome.windows.getCurrent();
      if (id === undefined) throw Error('Missing browser window');
      await chrome.sidePanel.open({ windowId: id });
    });
    await expect.poll(count).toBe(1);
  } finally {
    await context.close();
    cleanup();
  }
});

test('BR-13,14 native browser zoom across workspace widths', async () => {
  const { context, cleanup } = await launchTestExtension();
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    await worker.evaluate(async (candidate) => chrome.storage.local.set({ candidate }), {
      ...candidateA(),
      onboardingStarted: true
    });
    const panel = await context.newPage();
    await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html?panel=settings');
    await expect(panel.locator('#settings-section')).toBeVisible();
    for (const width of [320, 420, 850, 1280]) {
      await panel.setViewportSize({ width, height: 780 });
      for (const zoom of [0.8, 1, 1.25, 1.5, 2]) {
        const actual = await panel.evaluate(async (z) => {
          const id = (await chrome.tabs.getCurrent())?.id;
          if (id === undefined) throw Error('No workspace tab');
          await chrome.tabs.setZoom(id, z);
          return chrome.tabs.getZoom(id);
        }, zoom);
        expect(actual).toBeCloseTo(zoom);
        await expect
          .poll(() => panel.evaluate(() => window.innerWidth))
          .toBeCloseTo(Math.round(width / zoom), -1);
        const dimensions = await panel.evaluate(() => {
          const buttons = Array.from(document.querySelectorAll('.header-actions button'))
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.width);
          return {
            overflow: document.documentElement.scrollWidth - innerWidth,
            clipped: Array.from(document.querySelectorAll('input,button,select,textarea,summary')).some(
              (el) => {
                const b = el.getBoundingClientRect();
                return b.width > 0 && (b.left < -1 || b.right > innerWidth + 1);
              }
            ),
            overlap: buttons.some((b, i) =>
              buttons
                .slice(i + 1)
                .some((a) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
            )
          };
        });
        expect.soft(dimensions.overflow, width + ' @ ' + zoom).toBeLessThanOrEqual(1);
        expect.soft(dimensions.clipped || dimensions.overlap, width + ' @ ' + zoom).toBe(false);
      }
    }
  } finally {
    await context.close();
    cleanup();
  }
});
