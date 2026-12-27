import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type BrowserContext } from '@playwright/test';
import type { State } from '../../src/features/profile/candidate-model';
import type { Knowledge } from '../../src/features/profile/candidate-knowledge';
import type { StoredAnswer } from '../../src/core/answers/answer-memory';
import type { ApplicationHistoryEntry } from '../../src/core/questions/question-model';
import type { ApplicationSessionRecord } from '../../src/features/application/application-session';
import type { ResumeIntelligenceRecord } from '../../src/ai/resume-interpretation';
import type { ProviderUsage } from '../../src/storage/provider-usage';
import type { ApplyZenSettings } from '../../src/storage/settings-repository';

/** Shape of the records asserted after a fixture has initialized the corresponding storage keys. */
export interface FixtureStorage {
  candidate: State & { knowledge: Knowledge };
  approvedAnswers: Record<string, StoredAnswer>;
  applypilotHistory: ApplicationHistoryEntry[];
  applypilotApplicationSessions: ApplicationSessionRecord[];
  applypilotSettings: ApplyZenSettings;
  applypilotAiVault: { provider: string; model: string; apiKey?: string };
  applypilotAiMetrics: Record<string, { calls: number; inputTokens: number; provider: string }>;
  applypilotResumeIntelligence: Record<string, ResumeIntelligenceRecord>;
  applyzenProviderUsage: Record<string, ProviderUsage>;
}

/**
 * Copies built dist/ to a temp directory and grants http://127.0.0.1/* host permission
 * ONLY inside that isolated test harness copy, simulating the browser granting activeTab
 * after a toolbar icon click without weakening public/manifest.json.
 */
export async function launchTestExtension(opts?: {
  brave?: boolean;
  grantLocalhost?: boolean;
  grantAiProviders?: boolean;
  diagnostics?: boolean;
}): Promise<{ context: BrowserContext; cleanup: () => void; extDir: string }> {
  const srcDist = path.resolve(opts?.diagnostics ? 'dist-diagnostics' : 'dist');
  let extDir = srcDist;
  let tempDir: string | undefined;

  if (opts?.grantLocalhost || opts?.grantAiProviders) {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'applyzen-e2e-'));
    fs.cpSync(srcDist, tempDir, { recursive: true });
    const manifestPath = path.join(tempDir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.host_permissions = [...(opts.grantLocalhost?['http://127.0.0.1/*', 'http://localhost/*']:[]),...(opts.grantAiProviders?['https://generativelanguage.googleapis.com/*','https://api.openai.com/*','https://openrouter.ai/*']:[])];
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    extDir = tempDir;
  }

  const brave = opts?.brave || process.env.APPLYZEN_BROWSER === 'brave';
  const browserName = brave ? 'brave' : process.env.APPLYZEN_BROWSER;
  const useCdp = browserName === 'chrome' || browserName === 'edge';
  const executablePath = brave ? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
    : browserName === 'edge' ? process.env.APPLYZEN_EDGE_EXECUTABLE : undefined;
  const channel = browserName === 'edge' ? 'msedge' : browserName === 'chrome' ? 'chrome' : 'chromium';
  const context = await chromium.launchPersistentContext('', {
    ...(executablePath ? { executablePath } : { channel }),
    headless: true,
    ...(useCdp ? { ignoreDefaultArgs: ['--disable-extensions'] } : {}),
    args: useCdp ? ['--enable-unsafe-extension-debugging']
      : ['--disable-extensions-except=' + extDir, '--load-extension=' + extDir]
  });
  if (useCdp) {
    // Load the unpacked test copy in an isolated temporary profile via the browser CDP session.
    const session = await context.browser()!.newBrowserCDPSession();
    try {
      await session.send('Extensions.loadUnpacked', { path: extDir });
    } catch (error) {
      await context.close();
      if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
      throw error;
    }
  }

  const cleanup = () => {
    if (tempDir) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Ignore temp cleanup failure.
      }
    }
  };

  return { context, cleanup, extDir };
}

/** Resume parser fixtures use an already validated session and an empty AI interpretation. */
export async function seedResumeProvider(worker: import('@playwright/test').Worker) {
  await worker.evaluate(async () => {
    await chrome.storage.session.set({ applypilotAiSession: {
      provider: 'openai', model: 'fixture', key: 'synthetic-session', revision: 'fixture-v1', sessionOnly: true
    } });
    await chrome.storage.local.set({ applypilotSettings: { aiEnabled: true, pageAiConsent: false } });
    globalThis.fetch = async () => Response.json({
      status: 'completed', output: [{ content: [{ type: 'output_text', text: '{"facts":[],"warnings":[]}' }] }],
      usage: { input_tokens: 20, output_tokens: 8 }
    });
  });
}
