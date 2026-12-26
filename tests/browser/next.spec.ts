import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchTestExtension } from './ext-helper';

test('Next.js server-rendered form hydrates and retains native candidate edits', async () => {
  test.setTimeout(90000);
  const fixture = await mkdtemp(path.join(os.tmpdir(), 'applyzen-next-'));
  const { context, cleanup } = await launchTestExtension({ grantLocalhost: true });
  let server: ReturnType<typeof spawn> | undefined;
  try {
    await symlink(path.resolve('node_modules'), path.join(fixture, 'node_modules'));
    await mkdir(path.join(fixture, 'pages'));
    await writeFile(path.join(fixture, 'package.json'), JSON.stringify({ name: 'application-fixture', private: true }));
    await writeFile(path.join(fixture, 'pages/index.jsx'), `
      import { useState } from 'react';
      export function getServerSideProps() { return { props: { role: 'Engineer' } }; }
      export default function Application({role}) {
        const [value, setValue] = useState('');
        return <main><h1>{role} application</h1><form><label>Full name<input id="name"/></label>
          <label>Describe a challenge<textarea required value={value} onChange={event => setValue(event.target.value)}/></label>
          {value && <label>What did you learn?<input /></label>}</form></main>;
      }`);
    server = spawn(process.execPath, [path.resolve('node_modules/next/dist/bin/next'), 'dev', '--webpack',
      '--hostname', '127.0.0.1', '--port', '0', fixture], {
      cwd: fixture, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe']
    });
    let log = '';
    server.stdout!.on('data', data => { log += data.toString(); });
    server.stderr!.on('data', data => { log += data.toString(); });
    await expect.poll(() => server?.exitCode === null ? log : 'Server exited: ' + log,
      { timeout: 25000 }).toMatch(/Ready in/i);
    const url = log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    expect(url).toBeTruthy();
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => chrome.storage.local.set({ candidate: {
      version: 1, onboardingStarted: true, documents: [], projects: [], knowledge: { name: 'Fixture Candidate' }
    } }));
    const site = await context.newPage();
    await site.goto(url!);
    const panel = await context.newPage();
    await panel.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
    await expect(site.locator('#name')).toHaveValue('Fixture Candidate');
    await panel.getByRole('button', { name: 'Describe a challenge' }).click();
    const field = site.getByLabel('Describe a challenge');
    await expect(field).toBeFocused();
    await field.fill('I tested the renderer.');
    await expect(site.getByLabel('What did you learn?')).toBeVisible();
    await expect(panel.locator('#completed-section')).toContainText('I tested the renderer.');
    await expect(panel.locator('#scan-results')).toContainText('What did you learn?');
  } finally {
    if (server && server.exitCode === null && !server.signalCode) {
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      await exited;
    }
    await context.close();
    cleanup();
    await rm(fixture, { recursive: true, force: true });
  }
});
