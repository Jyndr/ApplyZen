import { it, expect, vi, afterEach } from 'vitest';
import { ProviderError, providerJson } from '../src/ai/http';
import { geminiProvider } from '../src/ai/providers/gemini';
import { openaiProvider } from '../src/ai/providers/openai';
import { batchSchema } from '../src/ai/contract';
const url = 'https://api.openai.com/v1/responses';
const secret = 'synthetic-secret-DO-NOT-ECHO';
async function call() {
  try {
    await providerJson(url, secret, {}, {});
  } catch (error) {
    if (error instanceof ProviderError) return error;
    throw error;
  }
  throw Error('Expected provider failure');
}
const generation = {
  schema: batchSchema,
  instructions: 'test',
  input: {},
  schemaName: 'test',
  maxOutputTokens: 100
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  [400, 1, /parameter/],
  [401, 1, /key/],
  [403, 1, /permission/],
  [404, 1, /model/],
  [429, 3, /rate limit/],
  [500, 1, /internal/],
  [502, 3, /unavailable/],
  [503, 3, /unavailable/],
  [504, 3, /timed out/]
] as const)('PR-02–10,20 sanitized HTTP %i', async (status, count, message) => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async () => Response.json({ error: { message: secret } }, { status }));
  vi.stubGlobal('fetch', fetcher);
  const p = call();
  await vi.runAllTimersAsync();
  const error = await p;
  expect(error.status).toBe(status);
  expect(error.message).toMatch(message);
  expect(error.message).not.toContain(secret);
  expect(fetcher).toHaveBeenCalledTimes(count);
});
it('PR-06 respects Retry-After, PR-17 stops on exhausted free quota', async () => {
  vi.useFakeTimers();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '4' } }))
    .mockImplementation(async () =>
      Response.json({ error: { message: 'Free tier quota exhausted for the day' } }, { status: 429 })
    );
  vi.stubGlobal('fetch', fetcher);
  const p = call();
  await vi.advanceTimersByTimeAsync(3999);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.runAllTimersAsync();
  expect((await p).message).toMatch(/quota/);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it.each(['headers', 'success body', 'error body'])('PR-11 aborts stalled %s', async (stage) => {
  vi.useFakeTimers();
  let signal: AbortSignal;
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    signal = init.signal!;
    const stalled = () =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    return stage === 'headers' ? stalled() : { ok: stage === 'success body', status: 400, json: stalled };
  });
  const result = call();
  await vi.advanceTimersByTimeAsync(30001);
  expect(signal!.aborted).toBe(true);
  expect((await result).message).toMatch(/timed out/);
});
it('PR-12–16 rejects disconnection, invalid JSON, no answer, and disabled model', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockRejectedValueOnce(Error(secret))
      .mockResolvedValueOnce(new Response('bad'))
      .mockResolvedValueOnce(Response.json({ output: [] }))
      .mockResolvedValueOnce(Response.json({ error: { message: 'model disabled' } }, { status: 400 }))
  );
  expect((await call()).message).toBe('Could not reach OpenAI.');
  expect((await call()).message).toMatch(/invalid JSON/);
  await expect(openaiProvider.generate(secret, 'mock', generation)).rejects.toThrow(/no structured/);
  expect((await call()).message).toMatch(/model/);
});
it('PR-20 SEC-01 never forwards arbitrary finish reasons', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ candidates: [{ finishReason: secret }] }));
  const e = await geminiProvider.generate(secret, 'mock', generation).catch((e) => e);
  expect(e.message).toMatch(/structured/);
  expect(e.message).not.toContain(secret);
});
