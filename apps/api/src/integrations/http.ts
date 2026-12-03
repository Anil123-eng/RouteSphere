import { env } from '../config/env';
import { logger } from '../lib/logger';

export class IntegrationError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly retryable: boolean,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'IntegrationError';
  }
}

interface FetchOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  idempotencyKey?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Safe provider call: bounded timeout, bounded retries, exponential backoff and
 * only retries idempotent/transient failures. Callers must handle IntegrationError.
 */
export async function fetchJson<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const {
    timeoutMs = env.integrationTimeoutMs,
    maxRetries = env.integrationMaxRetries,
    idempotencyKey,
    headers,
    ...init
  } = options;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...init,
        headers: {
          'content-type': 'application/json',
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
          ...(headers as Record<string, string>),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status === 429 || response.status >= 500) {
        lastError = new IntegrationError(
          `Provider responded with ${response.status}`,
          'PROVIDER_UNAVAILABLE',
          true,
          response.status,
        );
      } else if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new IntegrationError(
          `Provider rejected request (${response.status}): ${body.slice(0, 200)}`,
          'PROVIDER_REJECTED',
          false,
          response.status,
        );
      } else {
        return (await response.json()) as T;
      }
    } catch (error) {
      if (error instanceof IntegrationError && !error.retryable) throw error;
      lastError =
        error instanceof Error && error.name === 'TimeoutError'
          ? new IntegrationError('Provider request timed out', 'PROVIDER_TIMEOUT', true)
          : error;
    }

    if (attempt < maxRetries) {
      await sleep(100 * 2 ** attempt);
      logger.warn({ url, attempt: attempt + 1 }, 'retrying provider call');
    }
  }

  if (lastError instanceof IntegrationError) throw lastError;
  throw new IntegrationError('Provider request failed', 'PROVIDER_ERROR', false);
}
