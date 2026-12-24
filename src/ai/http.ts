export class ProviderError extends Error {
  constructor(
    public readonly code: 'credentials' | 'rate-limit' | 'network' | 'provider' | 'response' | 'model',
    message: string
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
export async function providerJson(
  url: string,
  key: string,
  headers: Record<string, string>,
  body?: unknown
): Promise<unknown> {
  if (!key || /[\r\n]/.test(key)) throw new ProviderError('credentials', 'Enter a valid API key.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      let response: Response;
      try {
        response = await fetch(url, {
          method: body === undefined ? 'GET' : 'POST',
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          redirect: 'error',
          signal: controller.signal
        });
      } catch {
        throw new ProviderError('network', 'Could not reach the selected AI provider.');
      }
      if (response.status === 401 || response.status === 403)
        throw new ProviderError('credentials', 'The selected provider rejected the API key.');
      if (response.status === 429) {
        if (body === undefined && attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        throw new ProviderError('rate-limit', 'The selected provider rate limit was reached.');
      }
      if (response.status >= 500 && body === undefined && attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      if (!response.ok)
        throw new ProviderError(
          response.status === 400 ? 'model' : 'provider',
          `The selected provider rejected the request (${response.status}).`
        );
      try {
        return await response.json();
      } catch {
        throw new ProviderError('response', 'The selected provider returned an invalid response.');
      }
    }
    throw new ProviderError('provider', 'The selected provider is unavailable.');
  } finally {
    clearTimeout(timer);
  }
}
export function jsonValue(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new ProviderError('response', 'The selected provider returned malformed JSON.');
  }
}
export function nonnegative(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}
