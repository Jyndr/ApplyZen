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
it('stores one encrypted provider, supports model changes and removal, and blocks disabled use', async () => {
  const data: Record<string, unknown> = { applypilotSettings: { aiEnabled: true } };
  const local = {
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
    expect(await saveAiConfig('gemini', 'gemini-test', 'private-test-key', 'long-unlock-secret')).toMatchObject({
      configured: true,
      provider: 'gemini',
      model: 'gemini-test',
      unlocked: true
    });
    expect(JSON.stringify(data.applypilotAiVault)).not.toContain('private-test-key');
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
    expect(await changeAiModel('gemini-next')).toMatchObject({ model: 'gemini-next' });
    expect(await unlockAi('long-unlock-secret')).toMatchObject({ unlocked: true });
    const originalVault = structuredClone(data.applypilotAiVault);
    await saveAiConfig('gemini', 'gemini-test', 'temporary-test-key', '', true);
    expect(await aiStatus()).toMatchObject({ unlocked: true, sessionOnly: true, hasVault: true });
    expect(data.applypilotAiVault).toEqual(originalVault);
    expect(JSON.stringify(data)).not.toContain('temporary-test-key');
    expect(session.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
    await session.remove('applypilotAiSession');
    expect(await aiStatus()).toMatchObject({ unlocked: false, model: 'gemini-next' });
    await expect(unlockAi('wrong-password-123')).rejects.toThrow(/incorrect/);
    expect(await aiStatus()).toMatchObject({ configured: true, unlocked: false });
    await unlockAi('long-unlock-secret');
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
