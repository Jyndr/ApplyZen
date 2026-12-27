import { redactSecrets } from './security';

export class ProviderError extends Error {
  constructor(
    public readonly code: 'credentials' | 'rate-limit' | 'network' | 'provider' | 'response' | 'model',
    message: string,
    public readonly status?: number
  ) {
    super(redactSecrets(message));
    this.name = 'ProviderError';
  }
}

function providerLabel(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes('generativelanguage.googleapis.com')) return 'Gemini';
    if (host.includes('api.openai.com')) return 'OpenAI';
    if (host.includes('openrouter.ai')) return 'OpenRouter';
  } catch {
    // Fallback below
  }
  return 'The selected provider';
}

function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const ms = Math.round(Number(trimmed) * 1000);
    return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  return undefined;
}

async function readErrorHints(response: Response): Promise<{ code: string; hint: string }> {
  try {
    const raw = (await response.json()) as {
      error?: { status?: unknown; code?: unknown; type?: unknown; message?: unknown };
    };
    const err = raw?.error;
    const code = [err?.status, err?.code, err?.type]
      .filter((v): v is string | number => typeof v === 'string' || typeof v === 'number')
      .map(String)
      .join(' ')
      .toLowerCase();
    const message = typeof err?.message === 'string' ? err.message.toLowerCase() : '';
    return { code, hint: `${code} ${message}` };
  } catch {
    return { code: '', hint: '' };
  }
}

function formatHttpError(url: string, status: number, hints: { code: string; hint: string }): ProviderError {
  const name = providerLabel(url);
  if (status === 401 || status === 403)
    return new ProviderError(
      'credentials',
      `${name} rejected the API key or permissions (${status}). Check your key in Settings.`,
      status
    );
  if (status === 404)
    return new ProviderError(
      'model',
      `${name} could not find the selected model or endpoint (404). Refresh the model list in Settings.`,
      status
    );
  if (status === 429) {
    if (
      /(?:insufficient_quota|quota|billing|exceeded your current quota|resource_exhausted)/.test(hints.hint)
    )
      return new ProviderError(
        'rate-limit',
        `${name} quota or billing limit was reached (429). Check your account quota or switch models.`,
        status
      );
    return new ProviderError(
      'rate-limit',
      `${name} rate limit was reached (429). Wait briefly and retry.`,
      status
    );
  }
  if (status === 503) {
    if (/(?:overload|high demand|capacity|unavailable)/.test(hints.hint))
      return new ProviderError(
        'provider',
        `${name} is temporarily overloaded or unavailable (503). Retry in a moment or switch models in Settings.`,
        status
      );
    return new ProviderError(
      'provider',
      `${name} returned service unavailable (503). Retry in a moment or switch models in Settings.`,
      status
    );
  }
  if (status === 502 || status === 504)
    return new ProviderError(
      'provider',
      `${name} timed out or was temporarily unavailable (${status}). Retry in a moment.`,
      status
    );
  if (status >= 500)
    return new ProviderError(
      'provider',
      `${name} encountered an internal server error (${status}). Retry later or switch models in Settings.`,
      status
    );
  if (status === 400 || status === 422) {
    if (/(?:schema|response_format|responsejsonschema|json_schema|structured)/.test(hints.hint))
      return new ProviderError(
        'model',
        `${name} rejected the structured output schema (${status}). Try a different model in Settings.`,
        status
      );
    if (/(?:model|not supported|deprecated|unknown model|invalid model)/.test(hints.hint))
      return new ProviderError(
        'model',
        `${name} rejected the selected model (${status}). Choose another model in Settings.`,
        status
      );
    return new ProviderError('model', `${name} rejected the request parameters (${status}).`, status);
  }
  return new ProviderError('provider', `${name} rejected the request (${status}).`, status);
}

const MAX_TRANSIENT_ATTEMPTS = 3;
const MAX_RETRY_DELAY_MS = 8000;
const BASE_BACKOFF_MS = 600;
const GET_TIMEOUT_MS = 15000;
const POST_TIMEOUT_MS = 30000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function providerJson(
  url: string,
  key: string,
  headers: Record<string, string>,
  body?: unknown,
  beforePost?: () => Promise<void>,
  signal?: AbortSignal
): Promise<unknown> {
  if (!key || /[\r\n]/.test(key)) throw new ProviderError('credentials', 'Enter a valid API key.');
  const isGet = body === undefined;
  const maxAttempts = isGet ? 2 : MAX_TRANSIENT_ATTEMPTS;
  const timeoutMs = isGet ? GET_TIMEOUT_MS : POST_TIMEOUT_MS;
  const name = providerLabel(url);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    signal?.throwIfAborted();
    if (!isGet) await beforePost?.();
    signal?.throwIfAborted();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    let hints: Awaited<ReturnType<typeof readErrorHints>>;
    try {
      response = await fetch(url, {
        method: isGet ? 'GET' : 'POST',
        headers,
        body: isGet ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal
      });
      // The stream can stall even after fetch resolves with headers.
      if (response.ok) {
        try {
          return await response.json();
        } catch {
          throw new ProviderError('response', name + ' returned an invalid JSON response.');
        }
      }
      hints = await readErrorHints(response);
      if (controller.signal.aborted) throw controller.signal.reason;
    } catch (error) {
      signal?.throwIfAborted();
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError'))
        throw new ProviderError(
          'network',
          `${name} request timed out after ${Math.round(timeoutMs / 1000)}s.`
        );
      if (error instanceof ProviderError) throw error;
      throw new ProviderError('network', `Could not reach ${name}.`);
    } finally {
      clearTimeout(timer);
    }

    const status = response.status;
    // Retry only temporary overload / gateway / rate-limit errors.
    // Permanent 4xx errors and POST 500 internal errors fail immediately to avoid wasted retries.
    const quotaExhausted =
      status === 429 &&
      /(?:insufficient_quota|exceeded your current quota|billing|quota (?:is )?exhausted|daily (?:limit|quota)|free tier quota exceeded)/.test(
        hints.hint
      );
    const retryable =
      !quotaExhausted &&
      (status === 503 || status === 502 || status === 504 || status === 429 || (isGet && status >= 500));

    if (retryable && attempt + 1 < maxAttempts) {
      const retryAfterMs = parseRetryAfterMs(response.headers?.get?.('retry-after') ?? null);
      if (retryAfterMs !== undefined && retryAfterMs > MAX_RETRY_DELAY_MS) {
        throw formatHttpError(url, status, hints);
      }
      const backoff = BASE_BACKOFF_MS * 2 ** attempt + Math.floor(Math.random() * 200);
      await sleep(
        retryAfterMs !== undefined ? Math.max(250, retryAfterMs) : Math.min(MAX_RETRY_DELAY_MS, backoff)
      );
      continue;
    }

    throw formatHttpError(url, status, hints);
  }
  throw new ProviderError('provider', `${name} is temporarily unavailable.`);
}
export function jsonValue(value: string): unknown {
  const trimmed = value.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  try {
    return JSON.parse(fenced ? fenced[1] : trimmed);
  } catch {
    throw new ProviderError('response', 'The selected provider returned malformed JSON.');
  }
}
export function nonnegative(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}
