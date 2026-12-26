export type Fetch = typeof fetch;

export interface HttpOptions {
  fetch?: Fetch;
  /** Minimum milliseconds between requests to the same source. */
  minIntervalMs?: number;
  retries?: number;
  userAgent?: string;
}

export class Http {
  private last = 0;
  private readonly f: Fetch;
  private readonly minIntervalMs: number;
  private readonly retries: number;
  private readonly userAgent: string;

  constructor(opts: HttpOptions = {}) {
    this.f = opts.fetch ?? fetch;
    this.minIntervalMs = opts.minIntervalMs ?? 150;
    this.retries = opts.retries ?? 3;
    this.userAgent = opts.userAgent ?? 'VoteReal ingest (+https://github.com/samlevy3/VoteReal)';
  }

  async json<T>(url: string, init: RequestInit = {}): Promise<T> {
    // Error messages end up in public logs, and a query string can carry an API token.
    const where = url.split('?')[0];
    let attempt = 0;
    for (;;) {
      const wait = this.last + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.last = Date.now();
      try {
        const res = await this.f(url, {
          ...init,
          headers: { Accept: 'application/json', 'User-Agent': this.userAgent, ...(init.headers ?? {}) },
        });
        if (res.status === 404) return null as T;
        if (res.status >= 500 || res.status === 429) throw new RetryableError(`HTTP ${res.status} for ${where}`);
        if (res.status === 401 || res.status === 403) {
          throw new SourceBlockedError(`HTTP ${res.status} for ${where}`);
        }
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${where}: ${(await res.text()).slice(0, 200)}`);
        return (await res.json()) as T;
      } catch (err) {
        const retryable = err instanceof RetryableError || (err as Error).name === 'TypeError';
        if (!retryable || attempt >= this.retries) throw err;
        attempt++;
        await sleep(500 * 2 ** attempt);
      }
    }
  }
}

class RetryableError extends Error {}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The source refused us (401/403): an access problem to raise with the publisher, not a bug in our code. */
export class SourceBlockedError extends Error {
  override name = 'SourceBlockedError';
}
