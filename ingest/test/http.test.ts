import { describe, expect, it } from 'vitest';
import { Http, SourceBlockedError } from '../src/http.ts';

const respond = (status: number, body = '') => (async () => new Response(body, { status })) as typeof fetch;

describe('Http', () => {
  it('treats 403 as a blocked source, without the query string', async () => {
    const http = new Http({ fetch: respond(403, '<H1>Access Denied</H1>'), minIntervalMs: 0 });
    const err = (await http.json('https://example.test/v1/x?key=secret').catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(SourceBlockedError);
    expect(err.message).toBe('HTTP 403 for https://example.test/v1/x');
  });

  it('keeps other client errors as ordinary failures', async () => {
    const http = new Http({ fetch: respond(400, 'bad'), minIntervalMs: 0 });
    const err = (await http.json('https://example.test/v1/x').catch((e: unknown) => e)) as Error;
    expect(err).not.toBeInstanceOf(SourceBlockedError);
    expect(err.message).toContain('HTTP 400');
  });

  it('never puts the query string (which can hold a token) in any error', async () => {
    for (const status of [400, 403, 429, 500]) {
      const http = new Http({ fetch: respond(status, 'bad'), minIntervalMs: 0, retries: 0 });
      const err = (await http.json('https://example.test/v1/x?token=secret').catch((e: unknown) => e)) as Error;
      expect(err.message).toContain(`HTTP ${status}`);
      expect(err.message).not.toContain('secret');
    }
  });
});
