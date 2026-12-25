import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type BrowserContext } from '@playwright/test';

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

  const executablePath =
    opts?.brave && fs.existsSync('/Applications/Brave Browser.app/Contents/MacOS/Brave Browser')
      ? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
      : undefined;

  const context = await chromium.launchPersistentContext('', {
    ...(executablePath ? { executablePath } : { channel: 'chromium' }),
    headless: true,
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`]
  });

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
