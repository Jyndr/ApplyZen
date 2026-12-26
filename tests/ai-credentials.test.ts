import { expect, it, vi } from 'vitest';
import { sealKey, openKey } from '../src/ai/credential-manager';
import {
  saveAiConfig,
  unlockAi,
  aiStatus,
  removeAiConfig,
  changeAiModel,
  generateAi
} from '../src/ai/provider-manager';
import { providerFor } from '../src/ai/provider-registry';

vi.mock('../src/ai/provider-registry', () => ({ providerFor: vi.fn() }));
it('encrypts a key with a user secret and rejects incorrect unlocks', async () => {
  const encrypted = await sealKey('private-test-key', 'long-unlock-secret');
  expect(JSON.stringify(encrypted)).not.toContain('private-test-key');
  expect(await openKey(encrypted, 'long-unlock-secret')).toBe('private-test-key');
  await expect(openKey(encrypted, 'wrong-password-123')).rejects.toThrow(/incorrect/);
  await expect(sealKey('key', 'short')).rejects.toThrow(/12 characters/);
});
it('stores one persistent provider key without a password, migrates legacy encrypted keys once, supports model changes/removal, and blocks disabled use', async () => {
  const data: Record<string, unknown> = { applypilotSettings: { aiEnabled: true } };
  const local = {
    setAccessLevel: vi.fn(),
    get: vi.fn(async (key: string) => ({ [key]: data[key] })),
    set: vi.fn(async (values: Record<string, unknown>) => {
      Object.assign(data, values);
    }),
    remove: vi.fn(async (key: string) => {
      delete data[key];
    })
  };
  const memory: Record<string, unknown> = {};
  const session = {
    setAccessLevel: vi.fn(),
    set: async (v: Record<string, unknown>) => Object.assign(memory, v),
    get: async () => memory,
    remove: async (k: string) => delete memory[k]
  };
  const originalChrome = globalThis.chrome;
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: { storage: { local, session } } });
  const provider = {
    id: 'gemini',
    listModels: vi.fn(async () => [
      { id: 'gemini-test', name: 'Gemini Test' },
      { id: 'gemini-next', name: 'Gemini Next' }
    ]),
    generate: vi.fn(async () => ({
      value: { ok: true },
      usage: { inputTokens: 3, outputTokens: 1, latencyMs: 2 }
    }))
  };
  vi.mocked(providerFor).mockReturnValue(provider as never);
  try {
    await removeAiConfig();
    expect(await saveAiConfig('gemini', 'gemini-test', 'private-test-key')).toMatchObject({
      configured: true,
      provider: 'gemini',
      model: 'gemini-test',
      unlocked: true,
      hasVault: false,
      sessionOnly: false
    });
    expect(local.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
    expect(session.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
    // Clearing session storage simulates a browser restart — key remains ready immediately.
    await session.remove('applypilotAiSession');
    expect(await aiStatus()).toMatchObject({
      configured: true,
      unlocked: true,
      model: 'gemini-test',
      hasVault: false,
      sessionOnly: false
    });
    expect(
      await generateAi(
        { instructions: 'test', input: {}, schema: {}, schemaName: 'test', maxOutputTokens: 10 },
        'application'
      )
    ).toMatchObject({ provider: 'gemini', model: 'gemini-test' });
    for (let i = 0; i < 5; i++)
      await generateAi(
        { instructions: 'test', input: {}, schema: {}, schemaName: 'test', maxOutputTokens: 10 },
        'application'
      );
    await expect(
      generateAi(
        { instructions: 'test', input: {}, schema: {}, schemaName: 'test', maxOutputTokens: 10 },
        'application'
      )
    ).rejects.toThrow(/quota/);
    expect(await changeAiModel('gemini-next')).toMatchObject({ model: 'gemini-next', unlocked: true, hasVault: false });

    // Legacy encrypted key requires one final unlock, then migrates to persistent storage.
    const encryptedKey = await sealKey('legacy-migrated-key', 'long-unlock-secret');
    data.applypilotAiVault = { provider: 'gemini', model: 'gemini-next', revision: 'legacy-r1', encryptedKey };
    expect(await aiStatus()).toMatchObject({ configured: true, unlocked: false, hasVault: true, model: 'gemini-next' });
    await expect(unlockAi('wrong-password-123')).rejects.toThrow(/incorrect/);
    expect(await aiStatus()).toMatchObject({ configured: true, unlocked: false, hasVault: true });
    expect(await unlockAi('long-unlock-secret')).toMatchObject({
      configured: true,
      unlocked: true,
      hasVault: false,
      model: 'gemini-next'
    });
    expect((data.applypilotAiVault as { apiKey?: string; encryptedKey?: unknown }).apiKey).toBe('legacy-migrated-key');
    expect((data.applypilotAiVault as { encryptedKey?: unknown }).encryptedKey).toBeUndefined();
    await session.remove('applypilotAiSession');
    expect(await aiStatus()).toMatchObject({ configured: true, unlocked: true, hasVault: false });

    data.applypilotSettings = { aiEnabled: false };
    await expect(
      generateAi(
        { instructions: 'test', input: {}, schema: {}, schemaName: 'test', maxOutputTokens: 10 },
        'application'
      )
    ).rejects.toThrow(/disabled/);
    await removeAiConfig();
    expect(await aiStatus()).toEqual({ configured: false, unlocked: false });
    expect(data.applypilotAiVault).toBeUndefined();
  } finally {
    Object.defineProperty(globalThis, 'chrome', { configurable: true, value: originalChrome });
  }
});
